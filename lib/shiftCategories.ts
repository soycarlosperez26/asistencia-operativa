import { parseTimeOfDay, type DeadTimeWindow, type ShiftSchedule } from "@/lib/reports";
import { toBogotaWallClock, bogotaDateKey } from "@/lib/timezone";
import { legalParametersToDeadTimeWindows, legalParametersToShiftSchedule } from "@/lib/legalParameters";
import type {
  LegalParameters,
  ProjectSchedule,
  ShiftCategorySchedule,
  WorkerShiftCategory,
} from "@/lib/types";

/** Subconjunto de `legal_parameters` que necesita el horario global legado (fallback). */
export type LegacyScheduleParams = Pick<
  LegalParameters,
  "shift_start" | "shift_end" | "lunch_break_start" | "lunch_break_end" | "grace_minutes"
>;

export const SHIFT_CATEGORY_LABELS: Record<WorkerShiftCategory, string> = {
  administrativo: "Administrativos",
  operativo_dia: "Operativos — turno día",
  operativo_noche: "Operativos — turno noche",
  otras_obras: "Otras obras",
};

export const SHIFT_CATEGORIES: WorkerShiftCategory[] = [
  "administrativo",
  "operativo_dia",
  "operativo_noche",
  "otras_obras",
];

function minutesOfDay(time: string): number {
  const { hour, minute } = parseTimeOfDay(time);
  return hour * 60 + minute;
}

/**
 * Duración en horas entre `start` y `end` ("HH:MM[:SS]"), menos el almuerzo
 * si viene informado. Soporta jornadas que cruzan medianoche (ej. turno
 * nocturno 19:00 → 04:25) — la duración del almuerzo se resta tal cual,
 * sin importar el desfase absoluto, porque siempre es un sub-intervalo de
 * la jornada.
 */
export function computeOrdinaryHours(
  start: string,
  end: string,
  lunchStart: string | null,
  lunchEnd: string | null
): number {
  const startMin = minutesOfDay(start);
  let endMin = minutesOfDay(end);
  if (endMin <= startMin) endMin += 24 * 60;
  let totalMinutes = endMin - startMin;

  if (lunchStart && lunchEnd) {
    const lunchStartMin = minutesOfDay(lunchStart);
    let lunchEndMin = minutesOfDay(lunchEnd);
    if (lunchEndMin <= lunchStartMin) lunchEndMin += 24 * 60;
    totalMinutes -= lunchEndMin - lunchStartMin;
  }

  return Math.round((totalMinutes / 60) * 100) / 100;
}

export interface ResolvedDaySchedule {
  shiftSchedule: ShiftSchedule | null;
  deadTimeWindows: DeadTimeWindow[];
  /** Reemplaza el antiguo STANDARD_WORKDAY_HOURS fijo — umbral de hora extra. */
  ordinaryHours: number;
  /** Hora de salida de la jornada resuelta para este día — usada para prellenar el cierre manual de salida en Reportes (ver app/(app)/reportes/actions.ts). */
  shiftEnd: { hour: number; minute: number } | null;
}

function scheduleFromTimes(
  start: string,
  end: string,
  lunchStart: string | null,
  lunchEnd: string | null,
  graceMinutes: number
): ResolvedDaySchedule {
  const { hour, minute } = parseTimeOfDay(start);
  const shiftEnd = parseTimeOfDay(end);
  return {
    shiftSchedule: { startHour: hour, startMinute: minute, graceMinutes },
    deadTimeWindows:
      lunchStart && lunchEnd
        ? legalParametersToDeadTimeWindows({
            lunch_break_start: lunchStart,
            lunch_break_end: lunchEnd,
          })
        : [],
    ordinaryHours: computeOrdinaryHours(start, end, lunchStart, lunchEnd),
    shiftEnd: { hour: shiftEnd.hour, minute: shiftEnd.minute },
  };
}

/**
 * Resuelve el horario efectivo (entrada/salida/almuerzo/jornada ordinaria)
 * de un trabajador para una fecha puntual.
 *
 * Orden de prioridad (confirmado con el cliente 2026-07-25): horario propio
 * del proyecto (`project_schedules`, si existe) siempre gana → si no hay,
 * categoría de turno oficial del trabajador (ver migración
 * 0012_shift_categories.sql) → si tampoco, horario global legado de
 * `legal_parameters`. Sin horario de proyecto ni categoría asignada, o fecha
 * anterior a `effective_from` de la categoría, el comportamiento es idéntico
 * al de antes de esta feature — ningún trabajador/proyecto existente cambia
 * hasta que el admin configure alguno de los dos.
 */
export function resolveWorkerDaySchedule(params: {
  date: Date;
  category: WorkerShiftCategory | null;
  schedulesByCategory: Map<WorkerShiftCategory, ShiftCategorySchedule>;
  legalParams: LegacyScheduleParams;
  /** Proyecto donde se marcó la asistencia — su horario propio, si existe, gana sobre todo lo demás. */
  projectId?: string | null;
  schedulesByProject?: Map<string, ProjectSchedule>;
}): ResolvedDaySchedule {
  const { date, category, schedulesByCategory, legalParams, projectId, schedulesByProject } = params;

  const projectSchedule = projectId ? schedulesByProject?.get(projectId) : undefined;
  if (projectSchedule) {
    const isSaturdayForProject = toBogotaWallClock(date).getUTCDay() === 6;
    const hasProjectSaturdaySchedule =
      projectSchedule.saturday_start != null && projectSchedule.saturday_end != null;

    if (isSaturdayForProject && hasProjectSaturdaySchedule) {
      return scheduleFromTimes(
        projectSchedule.saturday_start!,
        projectSchedule.saturday_end!,
        null,
        null,
        legalParams.grace_minutes
      );
    }

    // Resto de días, o sábado sin jornada propia para este proyecto — cae al
    // horario de lunes a viernes del propio proyecto, no a la categoría ni al
    // horario global, porque el horario de proyecto siempre gana.
    return scheduleFromTimes(
      projectSchedule.weekday_start,
      projectSchedule.weekday_end,
      projectSchedule.weekday_lunch_start,
      projectSchedule.weekday_lunch_end,
      legalParams.grace_minutes
    );
  }

  const schedule = category ? schedulesByCategory.get(category) : undefined;
  const dateKey = bogotaDateKey(date);

  if (!schedule || dateKey < schedule.effective_from) {
    const legacyShiftEnd = parseTimeOfDay(legalParams.shift_end);
    return {
      shiftSchedule: legalParametersToShiftSchedule(legalParams),
      deadTimeWindows: legalParametersToDeadTimeWindows(legalParams),
      ordinaryHours: computeOrdinaryHours(
        legalParams.shift_start,
        legalParams.shift_end,
        legalParams.lunch_break_start,
        legalParams.lunch_break_end
      ),
      shiftEnd: { hour: legacyShiftEnd.hour, minute: legacyShiftEnd.minute },
    };
  }

  const isSaturday = toBogotaWallClock(date).getUTCDay() === 6;
  const hasSaturdaySchedule = schedule.saturday_start != null && schedule.saturday_end != null;

  if (isSaturday && hasSaturdaySchedule) {
    return scheduleFromTimes(
      schedule.saturday_start!,
      schedule.saturday_end!,
      null,
      null,
      legalParams.grace_minutes
    );
  }

  // Resto de días, o sábado sin jornada oficial para esta categoría (ej.
  // turno noche) — cae al horario de lunes a viernes de la misma categoría,
  // no al horario global, para no inventar una regla no pedida.
  return scheduleFromTimes(
    schedule.weekday_start,
    schedule.weekday_end,
    schedule.weekday_lunch_start,
    schedule.weekday_lunch_end,
    legalParams.grace_minutes
  );
}
