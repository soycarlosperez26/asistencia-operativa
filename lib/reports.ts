import type { AttendanceRecordWithRelations } from "@/lib/types";
import { isFestivo } from "@/lib/colombianHolidays";
import {
  BOGOTA_TIME_ZONE,
  bogotaDateKey,
  bogotaEndOfDayUTC,
  bogotaMidnightUTC,
  fromBogotaWallClock,
  toBogotaWallClock,
} from "@/lib/timezone";

/**
 * Jornada ordinaria por defecto cuando no hay un resolver `getOrdinaryHours`
 * (o el trabajador no tiene categoría de turno asignada) — ver
 * lib/shiftCategories.ts para el horario oficial por categoría, vigente
 * desde 2026-07-15.
 */
const DEFAULT_ORDINARY_HOURS = 8;

/** Franja nocturna: 19:00–06:00 (Ley 2101 de 2021, vigente desde jul-2025). */
export const NIGHT_START_HOUR = 19;
export const NIGHT_END_HOUR = 6;

export interface WorkedHoursRow {
  key: string;
  workerId: string;
  workerName: string;
  documentId: string;
  projectName: string;
  /** Proyecto donde se marcó esta jornada — usado para resolver el horario propio del proyecto, si tiene uno (ver lib/shiftCategories.ts). */
  projectId: string;
  /** Fecha (yyyy-mm-dd) de la entrada de esta jornada. */
  date: string;
  entradaAt: string;
  salidaAt: string | null;
  hoursWorked: number | null;
  overtimeDay: number | null;
  /** Horas de la jornada dentro de la franja nocturna (19:00–06:00). */
  nightHours: number | null;
  /** Domingo o festivo colombiano, tomando la fecha de entrada como referencia. */
  isHoliday: boolean;
  /** Total de horas trabajadas si `isHoliday`, 0 en caso contrario. */
  holidayHours: number | null;
  hasCheckout: boolean;
  /** Jornada ordinaria (horas) resuelta para este trabajador/fecha — umbral usado para `overtimeDay`. */
  ordinaryHours: number;
}

/** Ventana horaria diaria a descontar de las horas trabajadas (ej. almuerzo). */
export interface DeadTimeWindow {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
}

/** Horario de entrada de la jornada + tolerancia, para redondear marcaciones. */
export interface ShiftSchedule {
  startHour: number;
  startMinute: number;
  /** Minutos de tolerancia sobre la hora de entrada (ver applyShiftGracePeriod). */
  graceMinutes: number;
}

/**
 * Aplica el "tiempo de espera" a una marcación de entrada: si `entrada` cae
 * antes de la hora de entrada de la jornada, o hasta `graceMinutes` minutos
 * después, se considera que marcó exactamente a esa hora (para no distorsionar
 * el cálculo de horas trabajadas con pequeñas variaciones). Ejemplo: entrada
 * 7:30, tolerancia 15 min → cualquier marcación hasta las 7:45 se cuenta como
 * las 7:30 en punto. Fuera de la tolerancia, se conserva la hora real. Solo
 * aplica a la entrada, nunca a la salida.
 *
 * `schedule.startHour`/`startMinute` son hora de pared de Bogotá — igual que
 * `minutesInDailyWindow`, se opera sobre la representación "hora de pared de
 * Bogotá como UTC" (ver lib/timezone.ts) para que el resultado no dependa de
 * la zona horaria del proceso que ejecuta el cálculo.
 */
export function applyShiftGracePeriod(entrada: Date, schedule: ShiftSchedule): Date {
  const bogotaEntrada = toBogotaWallClock(entrada);
  const bogotaShiftStart = new Date(bogotaEntrada);
  bogotaShiftStart.setUTCHours(schedule.startHour, schedule.startMinute, 0, 0);
  const cutoff = new Date(bogotaShiftStart.getTime() + schedule.graceMinutes * 60_000);
  return bogotaEntrada <= cutoff ? fromBogotaWallClock(bogotaShiftStart) : entrada;
}

/** Convierte "HH:MM" o "HH:MM:SS" a {hour, minute}. */
export function parseTimeOfDay(value: string): { hour: number; minute: number } {
  const [hour, minute] = value.split(":").map(Number);
  return { hour: hour || 0, minute: minute || 0 };
}

function toDateKey(iso: string): string {
  return bogotaDateKey(new Date(iso));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Minutos de [start, end) que caen dentro de una ventana horaria diaria.
 * Soporta ventanas que no cruzan medianoche (ej. almuerzo 12:00–13:00) y
 * ventanas que sí cruzan medianoche (ej. franja nocturna 19:00–06:00).
 *
 * `window.startHour`/`endHour` son hora de pared de Bogotá (ej. almuerzo
 * 12:00–13:00 de Bogotá, no del proceso). Por eso `start`/`end` se pasan
 * primero por `toBogotaWallClock` y toda la aritmética de día/ventana usa
 * métodos UTC — así el resultado no depende de la zona horaria del proceso
 * que ejecuta el cálculo (local vs. servidor). Los desplazamientos son
 * constantes en ambos extremos, así que las duraciones (lo único que se
 * devuelve) quedan exactas.
 */
function minutesInDailyWindow(start: Date, end: Date, window: DeadTimeWindow): number {
  if (end <= start) return 0;
  const bogotaStart = toBogotaWallClock(start);
  const bogotaEnd = toBogotaWallClock(end);
  let total = 0;
  let cursor = bogotaStart;

  while (cursor < bogotaEnd) {
    const dayStart = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate()));
    const windowStartToday = new Date(dayStart);
    windowStartToday.setUTCHours(window.startHour, window.startMinute, 0, 0);
    const windowEndToday = new Date(dayStart);
    windowEndToday.setUTCHours(window.endHour, window.endMinute, 0, 0);
    const nextDayStart = new Date(dayStart);
    nextDayStart.setUTCDate(nextDayStart.getUTCDate() + 1);

    const segEnd = bogotaEnd < nextDayStart ? bogotaEnd : nextDayStart;

    if (windowEndToday > windowStartToday) {
      // Ventana dentro del mismo día (ej. almuerzo).
      const overlapStart = cursor > windowStartToday ? cursor : windowStartToday;
      const overlapEnd = segEnd < windowEndToday ? segEnd : windowEndToday;
      if (overlapEnd > overlapStart) {
        total += (overlapEnd.getTime() - overlapStart.getTime()) / 60_000;
      }
    } else {
      // Ventana que cruza medianoche (ej. franja nocturna).
      const morningStart = cursor > dayStart ? cursor : dayStart;
      const morningEnd = segEnd < windowEndToday ? segEnd : windowEndToday;
      if (morningEnd > morningStart) {
        total += (morningEnd.getTime() - morningStart.getTime()) / 60_000;
      }

      const eveningStart = cursor > windowStartToday ? cursor : windowStartToday;
      const eveningEnd = segEnd;
      if (eveningEnd > eveningStart) {
        total += (eveningEnd.getTime() - eveningStart.getTime()) / 60_000;
      }
    }

    cursor = segEnd;
  }

  return total;
}

/** Minutos de [start, end) que caen dentro de la franja nocturna (19:00–06:00). */
export function nightMinutesBetween(start: Date, end: Date): number {
  return minutesInDailyWindow(start, end, {
    startHour: NIGHT_START_HOUR,
    startMinute: 0,
    endHour: NIGHT_END_HOUR,
    endMinute: 0,
  });
}

/**
 * Minutos de [start, end) que caen dentro de cualquiera de las ventanas de
 * "hora muerta" (ej. almuerzo). Para descontar otro horario muerto a futuro,
 * alcanza con agregar otra ventana a la lista — no hace falta tocar esta
 * función.
 */
export function deadTimeMinutesBetween(start: Date, end: Date, windows: DeadTimeWindow[]): number {
  return windows.reduce((sum, window) => sum + minutesInDailyWindow(start, end, window), 0);
}

/** Resolvers opcionales para `buildWorkedHoursReport`, por fecha de jornada. */
export interface WorkedHoursReportOptions {
  /**
   * Resuelve las ventanas de hora muerta (ej. almuerzo) aplicables a la
   * fecha de una jornada — puede variar por año porque el horario de
   * almuerzo es parametrizable (ver lib/legalParameters.ts). Si no se pasa,
   * no se descuenta ninguna hora muerta (comportamiento de nómina, que
   * calcula sus propias categorías por separado).
   */
  getDeadTimeWindows?: (date: Date, workerId: string, projectId: string) => DeadTimeWindow[];
  /**
   * Resuelve el horario de entrada + tolerancia aplicable a la fecha de una
   * jornada (ver lib/legalParameters.ts). Si se pasa, la entrada efectiva
   * usada para calcular horas y expuesta en `entradaAt` queda redondeada por
   * `applyShiftGracePeriod`; si no, se usa la marcación cruda tal cual.
   */
  getShiftSchedule?: (date: Date, workerId: string, projectId: string) => ShiftSchedule | null;
  /**
   * Resuelve la jornada ordinaria (horas) aplicable a la fecha/trabajador de
   * una jornada — reemplaza el antiguo umbral fijo de 8h (ver
   * lib/shiftCategories.ts, horario oficial por categoría de turno u horario
   * propio del proyecto). Si no se pasa, se usa `DEFAULT_ORDINARY_HOURS` (8).
   */
  getOrdinaryHours?: (date: Date, workerId: string, projectId: string) => number;
}

/**
 * Empareja entrada/salida por trabajador (en orden cronológico, alternan
 * porque el sistema ya fuerza esa alternancia al registrar asistencia) y
 * calcula horas trabajadas + horas extra diurnas por jornada.
 */
export function buildWorkedHoursReport(
  records: AttendanceRecordWithRelations[],
  options?: WorkedHoursReportOptions
): WorkedHoursRow[] {
  const { getDeadTimeWindows, getShiftSchedule, getOrdinaryHours } = options ?? {};
  const byWorker = new Map<string, AttendanceRecordWithRelations[]>();
  for (const record of records) {
    const list = byWorker.get(record.worker_id) ?? [];
    list.push(record);
    byWorker.set(record.worker_id, list);
  }

  const rows: WorkedHoursRow[] = [];

  const resolveEntradaDate = (rawDate: Date, workerId: string, projectId: string): Date => {
    const schedule = getShiftSchedule?.(rawDate, workerId, projectId);
    return schedule ? applyShiftGracePeriod(rawDate, schedule) : rawDate;
  };

  const pushUnmatched = (entrada: AttendanceRecordWithRelations) => {
    const entradaDate = resolveEntradaDate(
      new Date(entrada.recorded_at),
      entrada.worker_id,
      entrada.project_id
    );
    rows.push({
      key: entrada.id,
      workerId: entrada.worker_id,
      workerName: entrada.worker.full_name,
      documentId: entrada.worker.document_id,
      projectName: entrada.project.name,
      projectId: entrada.project_id,
      date: toDateKey(entrada.recorded_at),
      entradaAt: entradaDate.toISOString(),
      salidaAt: null,
      hoursWorked: null,
      overtimeDay: null,
      nightHours: null,
      isHoliday: isFestivo(entradaDate),
      holidayHours: null,
      hasCheckout: false,
      ordinaryHours:
        getOrdinaryHours?.(entradaDate, entrada.worker_id, entrada.project_id) ??
        DEFAULT_ORDINARY_HOURS,
    });
  };

  for (const workerRecords of byWorker.values()) {
    const sorted = [...workerRecords].sort(
      (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime()
    );

    let open: AttendanceRecordWithRelations | null = null;

    for (const record of sorted) {
      if (record.type === "entrada") {
        if (open) pushUnmatched(open);
        open = record;
        continue;
      }

      // "salida" sin "entrada" abierta: la entrada quedó fuera del rango
      // filtrado. No hay forma de atribuirla a una jornada, se omite.
      if (!open) continue;

      const entradaDate = resolveEntradaDate(
        new Date(open.recorded_at),
        open.worker_id,
        open.project_id
      );
      const salidaDate = new Date(record.recorded_at);

      const ordinaryHours =
        getOrdinaryHours?.(entradaDate, open.worker_id, open.project_id) ?? DEFAULT_ORDINARY_HOURS;
      const rawHours = (salidaDate.getTime() - entradaDate.getTime()) / 3_600_000;
      const deadWindows = getDeadTimeWindows?.(entradaDate, open.worker_id, open.project_id) ?? [];
      const deadHours = round2(deadTimeMinutesBetween(entradaDate, salidaDate, deadWindows) / 60);
      const hoursWorked = round2(Math.max(0, rawHours - deadHours));
      const overtimeDay = round2(Math.max(0, hoursWorked - ordinaryHours));
      const nightHours = round2(nightMinutesBetween(entradaDate, salidaDate) / 60);
      const isHoliday = isFestivo(entradaDate);
      const holidayHours = isHoliday ? hoursWorked : 0;

      rows.push({
        key: open.id,
        workerId: open.worker_id,
        workerName: open.worker.full_name,
        documentId: open.worker.document_id,
        projectName: open.project.name,
        projectId: open.project_id,
        date: toDateKey(open.recorded_at),
        entradaAt: entradaDate.toISOString(),
        salidaAt: record.recorded_at,
        hoursWorked,
        overtimeDay,
        nightHours,
        isHoliday,
        holidayHours,
        hasCheckout: true,
        ordinaryHours,
      });
      open = null;
    }

    if (open) pushUnmatched(open);
  }

  return rows.sort((a, b) => {
    const nameCompare = a.workerName.localeCompare(b.workerName);
    return nameCompare !== 0 ? nameCompare : a.date.localeCompare(b.date);
  });
}

export interface WorkedHoursSummary {
  distinctWorkers: number;
  totalSessions: number;
  totalHoursWorked: number;
  totalOvertimeDay: number;
  missingCheckouts: number;
  avgHoursPerSession: number;
}

export function summarizeWorkedHours(rows: WorkedHoursRow[]): WorkedHoursSummary {
  const workerIds = new Set(rows.map((row) => row.workerId));
  const completed = rows.filter((row) => row.hasCheckout);

  const totalHoursWorked = round2(
    completed.reduce((sum, row) => sum + (row.hoursWorked ?? 0), 0)
  );
  const totalOvertimeDay = round2(
    completed.reduce((sum, row) => sum + (row.overtimeDay ?? 0), 0)
  );

  return {
    distinctWorkers: workerIds.size,
    totalSessions: rows.length,
    totalHoursWorked,
    totalOvertimeDay,
    missingCheckouts: rows.length - completed.length,
    avgHoursPerSession: completed.length
      ? round2(totalHoursWorked / completed.length)
      : 0,
  };
}

export function dateRangeBoundsISO(from: string, to: string) {
  return {
    startISO: bogotaMidnightUTC(from).toISOString(),
    endISO: bogotaEndOfDayUTC(to).toISOString(),
  };
}

export function formatReportTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CO", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: BOGOTA_TIME_ZONE,
  });
}

export function formatReportDate(dateKey: string): string {
  const [year, month, day] = dateKey.split("-");
  return `${day}/${month}/${year}`;
}
