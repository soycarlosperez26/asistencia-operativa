import type {
  AttendanceRecordWithRelations,
  LegalParameters,
  PayrollCorrection,
  Project,
  ProjectSchedule,
  ShiftCategorySchedule,
  Worker,
  WorkerIncapacidad,
  WorkerShiftCategory,
} from "@/lib/types";
import {
  buildWorkedHoursReport,
  deadTimeMinutesBetween,
  nightMinutesBetween,
  type DeadTimeWindow,
} from "@/lib/reports";
import { isFestivo, paidRestDaysInRange } from "@/lib/colombianHolidays";
import { arlPercentForLevel } from "@/lib/legalParameters";
import { resolveWorkerDaySchedule } from "@/lib/shiftCategories";

/**
 * Motor de cálculo de nómina — replica las fórmulas reales de las 4
 * plantillas "PLANTILLA DE NOMINA 2026 GENERAL" (hoja HORAS EXTRAS y
 * NOMINA), pero deriva las horas por categoría de las marcaciones QR reales
 * en vez de que alguien las tipee día por día.
 *
 * Asunciones documentadas (no confirmadas aún por el cliente — ver
 * specs_002.md sección 5 y specs_003.md sección 4, pendientes):
 * - Franja nocturna: 19:00–06:00 (Ley 2101 de 2021, vigente desde jul-2025).
 * - Jornada ordinaria: por defecto 8 horas por sesión, o el horario oficial
 *   de la categoría de turno del trabajador si tiene una asignada (ver
 *   lib/shiftCategories.ts, vigente desde 2026-07-15); el resto es hora extra.
 *   Si el proyecto donde marcó tiene horario propio (`options.projectSchedules`),
 *   ese horario gana siempre sobre la categoría de turno y sobre el horario
 *   global (confirmado con el cliente 2026-07-25).
 * - Festivo = domingo o festivo colombiano (lib/colombianHolidays.ts),
 *   tomando la fecha de la marcación de ENTRADA como referencia del día.
 * - "RN dominical" (columna T de HORAS EXTRAS, factor holiday_night_surcharge_factor)
 *   no se calcula automáticamente todavía: en las 4 plantillas siempre se
 *   ve en 0, es un campo manual raramente usado. Queda como ajuste manual futuro.
 * - Primas, prestaciones sociales y finiquitos NO se calculan acá (pregunta
 *   abierta en logic.spec.md sección 9). Incapacidades sí, a partir de
 *   `options.incapacidades` (días reales reportados, ver más abajo) — ya no
 *   es el `incapacidad_percent` global aplicado a todo el período.
 * - Compensación de horas (2026-07-25, confirmado con el cliente): un día con
 *   menos horas que la jornada ordinaria se compensa con el excedente de otro
 *   día del MISMO período liquidado (no por semana calendario) antes de pagar
 *   HED/HEN — ver `computeHoursCompensation`. Solo aplica a jornadas no
 *   festivas; un festivo con más o menos horas no entra a esta bolsa.
 */

const MONTH_HOURS_BASE = 240;
const TRANSPORT_ALLOWANCE_SALARY_CAP_MULTIPLIER = 2;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Fechas (yyyy-mm-dd) entre `start` y `end` (inclusive), recortadas al rango `[clipFrom, clipTo]` si viene. */
function datesInRange(start: string, end: string, clipFrom?: string, clipTo?: string): string[] {
  const from = clipFrom && clipFrom > start ? clipFrom : start;
  const to = clipTo && clipTo < end ? clipTo : end;
  if (from > to) return [];

  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const cursor = new Date(Date.UTC(fy, fm - 1, fd));
  const last = new Date(Date.UTC(ty, tm - 1, td));

  const result: string[] = [];
  while (cursor <= last) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

interface HourBuckets {
  hed: number;
  hen: number;
  rn: number;
  hfd: number;
  hfn: number;
  hefd: number;
  hefn: number;
}

function emptyBuckets(): HourBuckets {
  return { hed: 0, hen: 0, rn: 0, hfd: 0, hfn: 0, hefd: 0, hefn: 0 };
}

/**
 * Avanza desde `start` hasta acumular `netMinutesTarget` minutos NETOS (fuera
 * de `deadTimeWindows`, ej. almuerzo), sin pasar de `hardEnd`. Se resuelve
 * por punto fijo porque el tiempo muerto que cae antes del límite corre el
 * límite hacia adelante, lo que puede incluir aún más tiempo muerto (ej. si
 * el objetivo neto cae justo antes del almuerzo, el límite real cae
 * después de él, no en medio).
 */
function advanceByNetMinutes(
  start: Date,
  netMinutesTarget: number,
  deadTimeWindows: DeadTimeWindow[],
  hardEnd: Date
): Date {
  if (netMinutesTarget <= 0) return start;

  let candidateMs = start.getTime() + netMinutesTarget * 60_000;
  for (let i = 0; i < 5; i++) {
    if (candidateMs >= hardEnd.getTime()) return hardEnd;
    const deadMinutes = deadTimeMinutesBetween(start, new Date(candidateMs), deadTimeWindows);
    const nextMs = start.getTime() + netMinutesTarget * 60_000 + deadMinutes * 60_000;
    if (Math.abs(nextMs - candidateMs) < 1_000) {
      candidateMs = nextMs;
      break;
    }
    candidateMs = nextMs;
  }
  return new Date(Math.min(candidateMs, hardEnd.getTime()));
}

/** Resultado de clasificar una sesión, antes de sumarlo a ningún bucket — ver `classifySession`. */
interface SessionClassification {
  festivo: boolean;
  ordinaryDayHours: number;
  ordinaryNightHours: number;
  extraDayHours: number;
  extraNightHours: number;
  /** Horas netas totales de la sesión (ordinarias + extra), después de descontar tiempo muerto — usado para la compensación de horas del período (ver computeHoursCompensation). */
  netHours: number;
}

/**
 * Clasifica una sesión (entrada→salida) en las 7 categorías
 * auto-calculables, sin mutar nada — quien la llama decide qué hacer con el
 * resultado (sumarlo a un `HourBuckets` con `addClassificationToBuckets`,
 * y/o usarlo para la bolsa de compensación de horas del período).
 * `ordinaryHours` ya viene NETO de tiempo muerto (ver computeOrdinaryHours
 * en lib/shiftCategories.ts), así que acá también hay que descontar
 * `deadTimeWindows` (el almuerzo) del tramo antes de comparar — si no, el
 * almuerzo se contaría como hora extra.
 */
function classifySession(
  entradaAt: string,
  salidaAt: string,
  ordinaryHours: number,
  deadTimeWindows: DeadTimeWindow[],
  festivoOverride?: boolean
): SessionClassification | null {
  const entrada = new Date(entradaAt);
  const salida = new Date(salidaAt);
  if (salida <= entrada) return null;

  const ordinaryEnd = advanceByNetMinutes(entrada, ordinaryHours * 60, deadTimeWindows, salida);
  const ordinaryDeadMinutes = deadTimeMinutesBetween(entrada, ordinaryEnd, deadTimeWindows);
  const ordinaryMinutesTotal = (ordinaryEnd.getTime() - entrada.getTime()) / 60_000 - ordinaryDeadMinutes;
  const ordinaryNightHours = nightMinutesBetween(entrada, ordinaryEnd) / 60;
  const ordinaryDayHours = ordinaryMinutesTotal / 60 - ordinaryNightHours;

  const extraDeadMinutes = deadTimeMinutesBetween(ordinaryEnd, salida, deadTimeWindows);
  const extraMinutesTotal = Math.max(
    0,
    (salida.getTime() - ordinaryEnd.getTime()) / 60_000 - extraDeadMinutes
  );
  const extraNightHours =
    extraMinutesTotal > 0 ? nightMinutesBetween(ordinaryEnd, salida) / 60 : 0;
  const extraDayHours = extraMinutesTotal / 60 - extraNightHours;

  const festivo = festivoOverride ?? isFestivo(entrada);

  return {
    festivo,
    ordinaryDayHours,
    ordinaryNightHours,
    extraDayHours,
    extraNightHours,
    netHours: ordinaryMinutesTotal / 60 + extraMinutesTotal / 60,
  };
}

function addClassificationToBuckets(buckets: HourBuckets, c: SessionClassification) {
  if (c.festivo) {
    buckets.hfd += c.ordinaryDayHours;
    buckets.hfn += c.ordinaryNightHours;
    buckets.hefd += c.extraDayHours;
    buckets.hefn += c.extraNightHours;
  } else {
    buckets.rn += c.ordinaryNightHours;
    buckets.hed += c.extraDayHours;
    buckets.hen += c.extraNightHours;
  }
}

export interface HoursCompensationSummary {
  /** Horas faltantes del período (jornadas no festivas, no excluidas, con menos horas que la ordinaria del día). */
  deficitHours: number;
  /** HED + HEN acumulados de jornadas no festivas ni excluidas, antes de compensar. */
  extraHoursBeforeCompensation: number;
  /** Horas efectivamente compensadas — min(déficit, excedente), nunca más de lo que hay de cada lado. */
  compensatedHours: number;
  /** HED + HEN que realmente se pagan después de compensar. */
  extraHoursAfterCompensation: number;
}

/**
 * Compensa horas faltantes de unos días con el excedente de otros dentro de
 * TODO el período liquidado (confirmado con el cliente 2026-07-25: no es por
 * semana calendario). Ej.: lunes trabajó 9h de 8 ordinarias (+1h) y martes
 * trabajó 7h de 8 (-1h) → esa 1h extra del lunes compensa la faltante del
 * martes, así que no se paga como hora extra. Se compensa primero el
 * excedente diurno, luego el nocturno — el déficit no distingue entre día y
 * noche, solo el total de horas. Solo participan de esta bolsa las jornadas
 * no festivas y sin `exclude_from_compensation` (ver lib/payroll.ts,
 * buildPayrollReport) — un recargo festivo no depende del total semanal, y un
 * día excluido a mano no debe ni compensar ni ser compensado.
 */
export function computeHoursCompensation(
  deficitHours: number,
  compensableExtraDayHours: number,
  compensableExtraNightHours: number
): HoursCompensationSummary & { dayReduction: number; nightReduction: number } {
  const extraHoursBeforeCompensation = round2(
    Math.max(0, compensableExtraDayHours) + Math.max(0, compensableExtraNightHours)
  );
  const compensatedHours = round2(
    Math.min(Math.max(0, deficitHours), extraHoursBeforeCompensation)
  );

  const dayReduction = round2(Math.min(Math.max(0, compensableExtraDayHours), compensatedHours));
  const nightReduction = round2(
    Math.min(Math.max(0, compensableExtraNightHours), round2(compensatedHours - dayReduction))
  );

  return {
    deficitHours: round2(deficitHours),
    extraHoursBeforeCompensation,
    compensatedHours,
    extraHoursAfterCompensation: round2(extraHoursBeforeCompensation - compensatedHours),
    dayReduction,
    nightReduction,
  };
}

export interface PayrollCategory {
  key: keyof HourBuckets;
  /** Sigla usada en la plantilla Excel (HED, HEN, RN, HFD, HFN, HEFD, HEFN). */
  code: string;
  label: string;
  hours: number;
  factor: number;
  value: number;
}

/**
 * Costo de aportes y prestaciones a cargo del empleador — no afecta el neto
 * a pagar del trabajador, es informativo para el costo total de nómina por
 * proyecto (agregado en la corrección de specs del 2026-07-13).
 */
export interface EmployerCost {
  healthEmployer: number;
  pensionEmployer: number;
  cajaCompensacion: number;
  icbf: number;
  sena: number;
  cesantias: number;
  cesantiasInteres: number;
  vacaciones: number;
  arl: number;
  total: number;
}

export interface WorkerPayrollRow {
  workerId: string;
  workerName: string;
  documentId: string;
  monthlySalary: number | null;
  missingSalary: boolean;
  arlRiskLevel: number;
  daysWorked: number;
  /** Nombres de los proyectos en los que el trabajador marcó asistencia en el período. */
  projectNames: string[];
  categories: PayrollCategory[];
  basico: number;
  extrasTotal: number;
  transportAllowance: number;
  lunchSubsidy: number;
  /** Primas de servicios acumuladas del período (se pagan al trabajador). */
  primas: number;
  /** Si `false`, `primas` es 0 porque el admin no activó el checkbox del período — el volante no debe mostrar la fila. */
  includePrimas: boolean;
  /** Incapacidades del período — % del básico diario aplicado solo sobre `incapacidadDays` (se paga al trabajador). */
  incapacidad: number;
  /** Días reales de incapacidad reportados dentro del período (ver worker_incapacidades). */
  incapacidadDays: number;
  /** Registros de incapacidad aplicados en el período (fechas recortadas al rango), para trazabilidad en UI/PDF/Excel. */
  incapacidadRecords: { id: string; startDate: string; endDate: string; note: string | null }[];
  totalEarned: number;
  healthDeduction: number;
  pensionDeduction: number;
  /** FSP — fondo de solidaridad pensional, descontado del trabajador. */
  fspDeduction: number;
  netPay: number;
  employerCost: EmployerCost;
  /** Suma de días con `payment_mode = "flat_rate"` (acuerdo especial pagado aparte de las 7 categorías). */
  manualAdjustmentsTotal: number;
  /** Suma de `discount_amount` de todas las correcciones del período para este trabajador. */
  manualDiscountsTotal: number;
  /** Correcciones manuales aplicadas en el período, para trazabilidad en UI/PDF/Excel. */
  correctionsApplied: { date: string; note: string | null }[];
  /** Compensación de horas faltantes/extra dentro del período (ver computeHoursCompensation). */
  hoursCompensation: HoursCompensationSummary;
}

function buildCategories(buckets: HourBuckets, salary: number, params: LegalParameters): PayrollCategory[] {
  const hourValue = (hours: number, factor: number) =>
    round2((salary * hours * factor) / MONTH_HOURS_BASE);

  return [
    {
      key: "hed",
      code: "HED",
      label: "Hora extra diurna",
      hours: round2(buckets.hed),
      factor: params.overtime_day_factor,
      value: hourValue(buckets.hed, params.overtime_day_factor),
    },
    {
      key: "hen",
      code: "HEN",
      label: "Hora extra nocturna",
      hours: round2(buckets.hen),
      factor: params.overtime_night_factor,
      value: hourValue(buckets.hen, params.overtime_night_factor),
    },
    {
      key: "rn",
      code: "RN",
      label: "Recargo nocturno",
      hours: round2(buckets.rn),
      factor: params.night_surcharge_factor,
      value: hourValue(buckets.rn, params.night_surcharge_factor),
    },
    {
      key: "hfd",
      code: "HFD",
      label: "Hora festiva diurna",
      hours: round2(buckets.hfd),
      factor: params.holiday_day_factor,
      value: hourValue(buckets.hfd, params.holiday_day_factor),
    },
    {
      key: "hfn",
      code: "HFN",
      label: "Hora festiva nocturna",
      hours: round2(buckets.hfn),
      factor: params.holiday_night_factor,
      value: hourValue(buckets.hfn, params.holiday_night_factor),
    },
    {
      key: "hefd",
      code: "HEFD",
      label: "Hora extra festiva diurna",
      hours: round2(buckets.hefd),
      factor: params.holiday_overtime_day_factor,
      value: hourValue(buckets.hefd, params.holiday_overtime_day_factor),
    },
    {
      key: "hefn",
      code: "HEFN",
      label: "Hora extra festiva nocturna",
      hours: round2(buckets.hefn),
      factor: params.holiday_overtime_night_factor,
      value: hourValue(buckets.hefn, params.holiday_overtime_night_factor),
    },
  ];
}

/**
 * Construye la liquidación de nómina por trabajador para un período,
 * a partir de las marcaciones de asistencia + el maestro de trabajadores +
 * los parámetros legales del año. Espejo de la hoja NOMINA de la plantilla.
 *
 * `includePrimas` controla si se calcula la prima de servicios de este
 * período — la prima NO se prorratea automáticamente en cada nómina, sino
 * que el admin la activa a mano en Control de nómina el período en que
 * realmente corresponde pagarla (ver checkbox "Incluir primas").
 */
export function buildPayrollReport(
  records: AttendanceRecordWithRelations[],
  workers: Pick<
    Worker,
    "id" | "full_name" | "document_id" | "monthly_salary" | "arl_risk_level" | "shift_category"
  >[],
  legalParams: LegalParameters,
  options?: {
    includePrimas?: boolean;
    corrections?: PayrollCorrection[];
    /** Horario oficial por categoría de turno del año (ver lib/shiftCategories.ts). */
    shiftSchedules?: ShiftCategorySchedule[];
    /** Horario propio por proyecto — gana sobre categoría de turno y horario global (ver lib/shiftCategories.ts). */
    projectSchedules?: ProjectSchedule[];
    /** Rango del período consultado (yyyy-mm-dd) — necesario para la Parte A (domingo/festivo-lunes siempre pagados) y para recortar incapacidades. */
    from?: string;
    to?: string;
    /** Incapacidades reales reportadas que se solapan con el período (ver worker_incapacidades). */
    incapacidades?: WorkerIncapacidad[];
    /** Compensa horas faltantes con horas extra dentro del período (ver computeHoursCompensation). Default `true`. */
    compensateHours?: boolean;
  }
): WorkerPayrollRow[] {
  const includePrimas = options?.includePrimas ?? false;
  const compensateHours = options?.compensateHours ?? true;

  const categoryByWorker = new Map<string, WorkerShiftCategory | null>();
  for (const worker of workers) {
    categoryByWorker.set(worker.id, worker.shift_category ?? null);
  }
  const schedulesByCategory = new Map<WorkerShiftCategory, ShiftCategorySchedule>();
  for (const schedule of options?.shiftSchedules ?? []) {
    schedulesByCategory.set(schedule.category, schedule);
  }
  const schedulesByProject = new Map<string, ProjectSchedule>();
  for (const schedule of options?.projectSchedules ?? []) {
    schedulesByProject.set(schedule.project_id, schedule);
  }
  const resolveDaySchedule = (date: Date, workerId: string, projectId?: string) =>
    resolveWorkerDaySchedule({
      date,
      category: categoryByWorker.get(workerId) ?? null,
      schedulesByCategory,
      legalParams,
      projectId,
      schedulesByProject,
    });

  const sessions = buildWorkedHoursReport(records, {
    getShiftSchedule: (date, workerId, projectId) =>
      resolveDaySchedule(date, workerId, projectId).shiftSchedule,
    getDeadTimeWindows: (date, workerId, projectId) =>
      resolveDaySchedule(date, workerId, projectId).deadTimeWindows,
    getOrdinaryHours: (date, workerId, projectId) =>
      resolveDaySchedule(date, workerId, projectId).ordinaryHours,
  });

  const correctionsByWorkerDate = new Map<string, PayrollCorrection>();
  for (const correction of options?.corrections ?? []) {
    correctionsByWorkerDate.set(`${correction.worker_id}|${correction.correction_date}`, correction);
  }

  // Fechas reales de incapacidad por trabajador, recortadas al período
  // consultado — reemplazan el cálculo global de incapacidad_percent por uno
  // basado en días reales (ver más abajo, sección de totales por trabajador).
  const incapacidadDatesByWorker = new Map<string, Set<string>>();
  const incapacidadRecordsByWorker = new Map<
    string,
    { id: string; startDate: string; endDate: string; note: string | null }[]
  >();
  for (const incapacidad of options?.incapacidades ?? []) {
    const dates = datesInRange(incapacidad.start_date, incapacidad.end_date, options?.from, options?.to);
    if (dates.length === 0) continue;

    const set = incapacidadDatesByWorker.get(incapacidad.worker_id) ?? new Set<string>();
    for (const date of dates) set.add(date);
    incapacidadDatesByWorker.set(incapacidad.worker_id, set);

    const records = incapacidadRecordsByWorker.get(incapacidad.worker_id) ?? [];
    records.push({
      id: incapacidad.id,
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      note: incapacidad.note,
    });
    incapacidadRecordsByWorker.set(incapacidad.worker_id, records);
  }

  const daysByWorker = new Map<string, Set<string>>();
  const bucketsByWorker = new Map<string, HourBuckets>();
  const projectsByWorker = new Map<string, Set<string>>();
  const manualAdjustmentsByWorker = new Map<string, number>();
  const manualDiscountsByWorker = new Map<string, number>();
  const correctionsAppliedByWorker = new Map<string, { date: string; note: string | null }[]>();
  // Bolsa de compensación de horas del período (ver computeHoursCompensation)
  // — solo jornadas no festivas y sin `exclude_from_compensation` entran acá,
  // aunque sí se suman igual a `bucketsByWorker` (se pagan completas si no se
  // compensan con nada).
  const deficitByWorker = new Map<string, number>();
  const compensableExtraByWorker = new Map<string, { day: number; night: number }>();

  for (const session of sessions) {
    const days = daysByWorker.get(session.workerId) ?? new Set<string>();
    days.add(session.date);
    daysByWorker.set(session.workerId, days);

    const projects = projectsByWorker.get(session.workerId) ?? new Set<string>();
    projects.add(session.projectName);
    projectsByWorker.set(session.workerId, projects);

    const correction = correctionsByWorkerDate.get(`${session.workerId}|${session.date}`);

    // Sin `hours_override`, un día sin marcación de salida no se puede
    // clasificar (no sabemos cuánto trabajó) y se deja fuera del cálculo. Con
    // `hours_override` el admin puede "rescatar" ese día desde Corrección de
    // tiempos definiendo manualmente cuántas horas se pagan, aun si el
    // trabajador nunca marcó la salida (conflicto típico a resolver ahí).
    if ((!session.hasCheckout || !session.salidaAt) && correction?.hours_override == null) continue;

    const daySchedule = resolveDaySchedule(
      new Date(session.entradaAt),
      session.workerId,
      session.projectId
    );
    const ordinaryHours = daySchedule.ordinaryHours;

    const entradaAt = session.entradaAt;
    let salidaAt = session.salidaAt ?? entradaAt;

    // `hours_override` manda primero: redefine cuántas horas se pagan ese
    // día, tanto si el modo de pago sigue siendo "auto" (solo corrige un
    // error de marcación) como si además hay un payment_mode especial.
    if (correction?.hours_override != null) {
      salidaAt = new Date(
        new Date(entradaAt).getTime() + correction.hours_override * 3_600_000
      ).toISOString();
    }

    // `hours_override` ya representa las horas NETAS a pagar (el admin las
    // define directamente) — no hay que volver a descontarle el almuerzo. Sin
    // override, el tramo es la marcación cruda y sí hay que descontarlo antes
    // de clasificar (ver classifySession).
    const effectiveDeadTimeWindows =
      correction?.hours_override != null ? [] : daySchedule.deadTimeWindows;

    if (correction?.payment_mode === "flat_rate") {
      const hours =
        correction.hours_override ??
        (new Date(salidaAt).getTime() - new Date(entradaAt).getTime()) / 3_600_000;
      const previous = manualAdjustmentsByWorker.get(session.workerId) ?? 0;
      manualAdjustmentsByWorker.set(
        session.workerId,
        previous + hours * (correction.flat_rate_per_hour ?? 0)
      );
    } else {
      if (correction?.payment_mode === "sin_extras") {
        const cap = advanceByNetMinutes(
          new Date(entradaAt),
          ordinaryHours * 60,
          effectiveDeadTimeWindows,
          new Date(salidaAt)
        );
        if (new Date(salidaAt).getTime() > cap.getTime()) {
          salidaAt = cap.toISOString();
        }
      }
      const buckets = bucketsByWorker.get(session.workerId) ?? emptyBuckets();
      const classification = classifySession(
        entradaAt,
        salidaAt,
        ordinaryHours,
        effectiveDeadTimeWindows,
        correction?.festivo_override ?? undefined
      );
      if (classification) {
        addClassificationToBuckets(buckets, classification);
        bucketsByWorker.set(session.workerId, buckets);

        if (compensateHours && !classification.festivo && !correction?.exclude_from_compensation) {
          const deficit = Math.max(0, ordinaryHours - classification.netHours);
          if (deficit > 0) {
            deficitByWorker.set(
              session.workerId,
              (deficitByWorker.get(session.workerId) ?? 0) + deficit
            );
          }
          const compensable = compensableExtraByWorker.get(session.workerId) ?? { day: 0, night: 0 };
          compensable.day += classification.extraDayHours;
          compensable.night += classification.extraNightHours;
          compensableExtraByWorker.set(session.workerId, compensable);
        }
      }
    }

    if (correction && correction.discount_amount) {
      const previous = manualDiscountsByWorker.get(session.workerId) ?? 0;
      manualDiscountsByWorker.set(session.workerId, previous + correction.discount_amount);
    }

    if (correction) {
      const list = correctionsAppliedByWorker.get(session.workerId) ?? [];
      list.push({ date: session.date, note: correction.note });
      correctionsAppliedByWorker.set(session.workerId, list);
    }
  }

  // Parte A: domingo y lunes festivo siempre cuentan como día pagado, tenga
  // o no marcación ese día — solo para trabajadores que ya tienen al menos
  // un día real trabajado en el período (los que no, ya quedan fuera del
  // reporte más abajo). No genera horas en ninguna categoría, solo suma al
  // conteo de días para básico/transporte/subsidio de almuerzo. Sin lógica
  // de adyacencia todavía (eso es el punto 6, pendiente aparte).
  // Un día dentro de un rango de incapacidad se paga como incapacidad, no
  // como día de descanso — se excluye acá para no pagarlo doble.
  if (options?.from && options?.to) {
    const paidRestDays = paidRestDaysInRange(options.from, options.to);
    for (const [workerId, days] of daysByWorker) {
      const incapacidadDates = incapacidadDatesByWorker.get(workerId);
      for (const day of paidRestDays) {
        if (incapacidadDates?.has(day)) continue;
        days.add(day);
      }
    }
  }

  const rows: WorkerPayrollRow[] = [];

  for (const worker of workers) {
    const daysWorked = daysByWorker.get(worker.id)?.size ?? 0;
    if (daysWorked === 0) continue;

    const buckets = bucketsByWorker.get(worker.id) ?? emptyBuckets();
    const missingSalary = worker.monthly_salary == null;
    const salary = worker.monthly_salary ?? 0;

    // Compensa horas faltantes de unos días con el excedente de otros dentro
    // de todo el período (ver computeHoursCompensation) — reduce HED/HEN
    // antes de calcular su valor en pesos, sin tocar RN/HFD/HFN/HEFD/HEFN.
    const compensable = compensableExtraByWorker.get(worker.id) ?? { day: 0, night: 0 };
    const hoursCompensation = computeHoursCompensation(
      deficitByWorker.get(worker.id) ?? 0,
      compensable.day,
      compensable.night
    );
    buckets.hed = round2(buckets.hed - hoursCompensation.dayReduction);
    buckets.hen = round2(buckets.hen - hoursCompensation.nightReduction);

    const categories = buildCategories(buckets, salary, legalParams);
    const extrasTotal = round2(categories.reduce((sum, c) => sum + c.value, 0));
    const basico = round2((salary / 30) * daysWorked);

    const transportEligible =
      !missingSalary && salary <= legalParams.minimum_wage * TRANSPORT_ALLOWANCE_SALARY_CAP_MULTIPLIER;
    const transportAllowance = transportEligible
      ? round2((legalParams.transport_allowance / 30) * daysWorked)
      : 0;

    const lunchSubsidy = round2(legalParams.lunch_subsidy_per_day * daysWorked);
    const primas = includePrimas ? round2(basico * legalParams.primas_percent) : 0;

    // Días de incapacidad reales, sin contar los que además tengan asistencia
    // real ese día (se prioriza la asistencia, se evita pagar doble).
    const workerDaysWithAttendance = daysByWorker.get(worker.id);
    const incapacidadDatesForWorker = incapacidadDatesByWorker.get(worker.id);
    const incapacidadDays = incapacidadDatesForWorker
      ? [...incapacidadDatesForWorker].filter((d) => !workerDaysWithAttendance?.has(d)).length
      : 0;
    const incapacidad = round2((salary / 30) * incapacidadDays * legalParams.incapacidad_percent);
    const incapacidadRecords = incapacidadRecordsByWorker.get(worker.id) ?? [];

    const manualAdjustmentsTotal = round2(manualAdjustmentsByWorker.get(worker.id) ?? 0);
    const manualDiscountsTotal = round2(manualDiscountsByWorker.get(worker.id) ?? 0);
    const correctionsApplied = correctionsAppliedByWorker.get(worker.id) ?? [];

    const totalEarned = round2(
      basico +
        extrasTotal +
        transportAllowance +
        lunchSubsidy +
        primas +
        incapacidad +
        manualAdjustmentsTotal
    );
    const healthDeduction = round2(basico * legalParams.health_employee_percent);
    const pensionDeduction = round2(basico * legalParams.pension_employee_percent);
    const fspDeduction = round2(basico * legalParams.fsp_employee_percent);
    const netPay = round2(
      totalEarned - healthDeduction - pensionDeduction - fspDeduction - manualDiscountsTotal
    );

    const arlPercent = arlPercentForLevel(legalParams, worker.arl_risk_level);
    const employerCost: EmployerCost = {
      healthEmployer: round2(basico * legalParams.health_employer_percent),
      pensionEmployer: round2(basico * legalParams.pension_employer_percent),
      cajaCompensacion: round2(basico * legalParams.caja_compensacion_percent),
      icbf: round2(basico * legalParams.icbf_percent),
      sena: round2(basico * legalParams.sena_percent),
      cesantias: round2(basico * legalParams.cesantias_percent),
      cesantiasInteres: round2(basico * legalParams.cesantias_interes_percent),
      vacaciones: round2(basico * legalParams.vacaciones_percent),
      arl: round2(basico * arlPercent),
      total: 0,
    };
    employerCost.total = round2(
      employerCost.healthEmployer +
        employerCost.pensionEmployer +
        employerCost.cajaCompensacion +
        employerCost.icbf +
        employerCost.sena +
        employerCost.cesantias +
        employerCost.cesantiasInteres +
        employerCost.vacaciones +
        employerCost.arl
    );

    const projectNames = [...(projectsByWorker.get(worker.id) ?? [])].sort();

    rows.push({
      workerId: worker.id,
      workerName: worker.full_name,
      documentId: worker.document_id,
      monthlySalary: worker.monthly_salary,
      missingSalary,
      arlRiskLevel: worker.arl_risk_level,
      daysWorked,
      projectNames,
      categories,
      basico,
      extrasTotal,
      transportAllowance,
      lunchSubsidy,
      primas,
      includePrimas,
      incapacidad,
      incapacidadDays,
      incapacidadRecords,
      totalEarned,
      healthDeduction,
      pensionDeduction,
      fspDeduction,
      netPay,
      employerCost,
      manualAdjustmentsTotal,
      manualDiscountsTotal,
      correctionsApplied,
      hoursCompensation,
    });
  }

  return rows.sort((a, b) => a.workerName.localeCompare(b.workerName));
}

export interface DayPayrollBreakdown {
  /** Horas efectivas del día, netas de almuerzo (después de `hours_override`/`sin_extras` si aplica). */
  hoursWorked: number;
  /** Valor de la hora ordinaria de este trabajador (salario / 240), constante por trabajador. */
  hourlyRate: number;
  /** Básico diario prorrateado (salario / 30) — no depende de las horas trabajadas. */
  basico: number;
  /** Valor de las horas extra/recargos clasificados del día, o del ajuste manual si el modo de pago es "flat_rate". */
  extras: number;
  /** `basico` + `extras` + transporte + almuerzo del día. No descuenta `discount_amount`. */
  dailyValue: number;
}

/**
 * Liquidación de un solo día para un trabajador — usado en la tabla de
 * Corrección de tiempos para que el admin vea el impacto real en pesos de
 * cada marcación/corrección antes de guardar. Replica la misma rama de
 * corrección (auto/flat_rate/sin_extras) que `buildPayrollReport` aplica por
 * sesión — ver ese bucle si se ajusta esta lógica, para no divergir.
 */
export function computeDayPayroll(
  entradaAt: string,
  salidaAt: string | null,
  ordinaryHours: number,
  deadTimeWindows: DeadTimeWindow[],
  salary: number,
  legalParams: LegalParameters,
  correction: PayrollCorrection | undefined
): DayPayrollBreakdown {
  const hourlyRate = round2(salary / MONTH_HOURS_BASE);
  const basicoDiario = round2(salary / 30);
  const transportEligible =
    salary > 0 && salary <= legalParams.minimum_wage * TRANSPORT_ALLOWANCE_SALARY_CAP_MULTIPLIER;
  const transporteDiario = transportEligible ? round2(legalParams.transport_allowance / 30) : 0;
  const almuerzoDiario = round2(legalParams.lunch_subsidy_per_day);

  let effectiveSalidaAt = salidaAt;
  if (correction?.hours_override != null) {
    effectiveSalidaAt = new Date(
      new Date(entradaAt).getTime() + correction.hours_override * 3_600_000
    ).toISOString();
  }
  // `hours_override` ya representa horas NETAS — no se le vuelve a descontar
  // el almuerzo (ver mismo criterio en buildPayrollReport).
  const effectiveDeadTimeWindows = correction?.hours_override != null ? [] : deadTimeWindows;

  if (!effectiveSalidaAt) {
    return { hoursWorked: 0, hourlyRate, basico: basicoDiario, extras: 0, dailyValue: round2(basicoDiario + transporteDiario + almuerzoDiario) };
  }

  if (correction?.payment_mode === "flat_rate") {
    const hours =
      correction.hours_override ??
      (new Date(effectiveSalidaAt).getTime() - new Date(entradaAt).getTime()) / 3_600_000 -
        deadTimeMinutesBetween(new Date(entradaAt), new Date(effectiveSalidaAt), effectiveDeadTimeWindows) / 60;
    const manualAdjustment = hours * (correction.flat_rate_per_hour ?? 0);
    return {
      hoursWorked: round2(hours),
      hourlyRate,
      basico: basicoDiario,
      extras: round2(manualAdjustment),
      dailyValue: round2(basicoDiario + transporteDiario + almuerzoDiario + manualAdjustment),
    };
  }

  if (correction?.payment_mode === "sin_extras") {
    const cap = advanceByNetMinutes(
      new Date(entradaAt),
      ordinaryHours * 60,
      effectiveDeadTimeWindows,
      new Date(effectiveSalidaAt)
    );
    if (new Date(effectiveSalidaAt).getTime() > cap.getTime()) {
      effectiveSalidaAt = cap.toISOString();
    }
  }

  const buckets = emptyBuckets();
  const classification = classifySession(
    entradaAt,
    effectiveSalidaAt,
    ordinaryHours,
    effectiveDeadTimeWindows,
    correction?.festivo_override ?? undefined
  );
  if (classification) addClassificationToBuckets(buckets, classification);
  const categories = buildCategories(buckets, salary, legalParams);
  const extrasValue = round2(categories.reduce((sum, c) => sum + c.value, 0));
  const rawHours = (new Date(effectiveSalidaAt).getTime() - new Date(entradaAt).getTime()) / 3_600_000;
  const deadHours =
    deadTimeMinutesBetween(new Date(entradaAt), new Date(effectiveSalidaAt), effectiveDeadTimeWindows) / 60;
  const hoursWorked = round2(Math.max(0, rawHours - deadHours));

  return {
    hoursWorked,
    hourlyRate,
    basico: basicoDiario,
    extras: extrasValue,
    dailyValue: round2(basicoDiario + transporteDiario + almuerzoDiario + extrasValue),
  };
}

export interface PayrollSummary {
  workersCount: number;
  totalBasico: number;
  totalExtras: number;
  totalNomina: number;
  totalEmployerCost: number;
  workersMissingSalary: number;
  totalManualAdjustments: number;
  totalManualDiscounts: number;
}

export function summarizePayroll(rows: WorkerPayrollRow[]): PayrollSummary {
  return {
    workersCount: rows.length,
    totalBasico: round2(rows.reduce((sum, r) => sum + r.basico, 0)),
    totalExtras: round2(rows.reduce((sum, r) => sum + r.extrasTotal, 0)),
    totalNomina: round2(rows.reduce((sum, r) => sum + r.netPay, 0)),
    totalEmployerCost: round2(rows.reduce((sum, r) => sum + r.employerCost.total, 0)),
    workersMissingSalary: rows.filter((r) => r.missingSalary).length,
    totalManualAdjustments: round2(rows.reduce((sum, r) => sum + r.manualAdjustmentsTotal, 0)),
    totalManualDiscounts: round2(rows.reduce((sum, r) => sum + r.manualDiscountsTotal, 0)),
  };
}

/** Liquidación de nómina de un proyecto para el período — una "hoja" del consolidado. */
export interface PayrollByProject {
  project: Pick<Project, "id" | "name">;
  rows: WorkerPayrollRow[];
  summary: PayrollSummary;
}
