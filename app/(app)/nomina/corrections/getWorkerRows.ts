"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type {
  AttendanceRecordWithRelations,
  LegalParameters,
  PayrollCorrection,
  ProjectSchedule,
  ShiftCategorySchedule,
  Worker,
  WorkerIncapacidad,
  WorkerShiftCategory,
} from "@/lib/types";
import { buildWorkedHoursReport, dateRangeBoundsISO } from "@/lib/reports";
import { DEFAULT_LEGAL_PARAMETER_VALUES } from "@/lib/legalParameters";
import { resolveWorkerDaySchedule } from "@/lib/shiftCategories";
import { computeDayPayroll, computeHoursCompensation, type HoursCompensationSummary } from "@/lib/payroll";
import type { CorrectionRowData } from "./CorrectionsClient";

const INCAPACIDAD_STORAGE_BUCKET = "incapacidades";
const INCAPACIDAD_SIGNED_URL_TTL_SECONDS = 3600;

export interface WorkerCorrectionRowsResult {
  rows: CorrectionRowData[];
  workerLabel: string;
  /** Compensación de horas del período completo (misma fórmula que buildPayrollReport) — para el panel de resumen. */
  compensationSummary: HoursCompensationSummary;
  error?: string;
}

/** Días de un trabajador en un rango (con o sin marcación de salida) con su corrección, liquidación del día e incapacidad puntual — usado tanto por la página completa de correcciones como por el modal inline en Control de Nóminas. */
export async function getWorkerCorrectionRows(
  workerId: string,
  from: string,
  to: string
): Promise<WorkerCorrectionRowsResult> {
  const emptyCompensation: HoursCompensationSummary = {
    deficitHours: 0,
    extraHoursBeforeCompensation: 0,
    compensatedHours: 0,
    extraHoursAfterCompensation: 0,
  };

  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") {
    return {
      rows: [],
      workerLabel: "",
      compensationSummary: emptyCompensation,
      error: "No tienes permisos para ver correcciones de nómina.",
    };
  }
  if (!workerId) {
    return { rows: [], workerLabel: "", compensationSummary: emptyCompensation, error: "Selecciona un trabajador." };
  }

  const supabase = await createClient();
  const { startISO, endISO } = dateRangeBoundsISO(from, to);
  const payrollYear = Number(to.slice(0, 4));

  const [
    { data: records },
    { data: legalParamsRow },
    { data: shiftScheduleRows },
    { data: corrections },
    { data: worker },
    { data: incapacidadRows },
    { data: projectScheduleRows },
  ] = await Promise.all([
    supabase
      .from("attendance_records")
      .select(
        "id, worker_id, project_id, supervisor_id, type, recorded_at, gps_lat, gps_lng, gps_accuracy, observations, worker:workers(id, full_name, document_id), project:projects(id, name), supervisor:profiles(id, full_name)"
      )
      .eq("worker_id", workerId)
      .gte("recorded_at", startISO)
      .lte("recorded_at", endISO)
      .order("recorded_at", { ascending: true }),
    supabase.from("legal_parameters").select("*").eq("year", payrollYear).maybeSingle(),
    supabase.from("shift_schedules").select("*").eq("year", payrollYear),
    supabase
      .from("payroll_corrections")
      .select("*")
      .eq("worker_id", workerId)
      .gte("correction_date", from)
      .lte("correction_date", to),
    supabase
      .from("workers")
      .select("id, full_name, document_id, shift_category, monthly_salary")
      .eq("id", workerId)
      .maybeSingle(),
    supabase
      .from("worker_incapacidades")
      .select("*")
      .eq("worker_id", workerId)
      .lte("start_date", to)
      .gte("end_date", from),
    supabase.from("project_schedules").select("*"),
  ]);

  const workerRow =
    (worker as
      | Pick<Worker, "id" | "full_name" | "document_id" | "shift_category" | "monthly_salary">
      | null) ?? null;
  const legalParams: LegalParameters =
    (legalParamsRow as LegalParameters | null) ?? {
      ...DEFAULT_LEGAL_PARAMETER_VALUES,
      id: "default",
      year: payrollYear,
      created_at: "",
      updated_at: "",
    };
  const schedulesByCategory = new Map<WorkerShiftCategory, ShiftCategorySchedule>();
  for (const schedule of (shiftScheduleRows as ShiftCategorySchedule[]) ?? []) {
    schedulesByCategory.set(schedule.category, schedule);
  }
  const schedulesByProject = new Map<string, ProjectSchedule>();
  for (const schedule of (projectScheduleRows as ProjectSchedule[]) ?? []) {
    schedulesByProject.set(schedule.project_id, schedule);
  }

  const resolveDaySchedule = (date: Date, projectId?: string) =>
    resolveWorkerDaySchedule({
      date,
      category: workerRow?.shift_category ?? null,
      schedulesByCategory,
      legalParams,
      projectId,
      schedulesByProject,
    });

  const allRecords = (records as unknown as AttendanceRecordWithRelations[]) ?? [];
  const sessions = buildWorkedHoursReport(allRecords, {
    getShiftSchedule: (date, _workerId, projectId) => resolveDaySchedule(date, projectId).shiftSchedule,
    getDeadTimeWindows: (date, _workerId, projectId) => resolveDaySchedule(date, projectId).deadTimeWindows,
    getOrdinaryHours: (date, _workerId, projectId) => resolveDaySchedule(date, projectId).ordinaryHours,
  });

  const correctionsByDate = new Map<string, PayrollCorrection>();
  for (const correction of (corrections as PayrollCorrection[]) ?? []) {
    correctionsByDate.set(correction.correction_date, correction);
  }

  const incapacidadRowsTyped = (incapacidadRows as WorkerIncapacidad[]) ?? [];
  const incapacidadFileUrlEntries = await Promise.all(
    incapacidadRowsTyped
      .filter((row) => row.file_path)
      .map(async (row) => {
        const { data: signed } = await supabase.storage
          .from(INCAPACIDAD_STORAGE_BUCKET)
          .createSignedUrl(row.file_path!, INCAPACIDAD_SIGNED_URL_TTL_SECONDS);
        return [row.id, signed?.signedUrl ?? null] as const;
      })
  );
  const incapacidadFileUrls = new Map(incapacidadFileUrlEntries);

  /** La incapacidad de un día puntual es la que cubre esa fecha en su rango — si hay varias solapadas, se toma la primera. */
  function findIncapacidadForDate(date: string): WorkerIncapacidad | undefined {
    return incapacidadRowsTyped.find((row) => row.start_date <= date && row.end_date >= date);
  }

  const salary = workerRow?.monthly_salary ?? 0;

  const rows: CorrectionRowData[] = sessions.map((session) => {
    const correction = correctionsByDate.get(session.date);
    const daySchedule = resolveDaySchedule(new Date(session.entradaAt), session.projectId);
    const { hoursWorked, hourlyRate, basico, extras, dailyValue } = computeDayPayroll(
      session.entradaAt,
      session.salidaAt,
      daySchedule.ordinaryHours,
      daySchedule.deadTimeWindows,
      salary,
      legalParams,
      correction
    );

    const incapacidad = findIncapacidadForDate(session.date);

    return {
      date: session.date,
      projectName: session.projectName,
      entradaAt: session.entradaAt,
      salidaAt: session.salidaAt,
      hoursWorked,
      ordinaryHours: daySchedule.ordinaryHours,
      hourlyRate,
      basico,
      extras,
      dailyValue,
      isHoliday: session.isHoliday,
      correctionId: correction?.id ?? null,
      hoursOverride: correction?.hours_override ?? null,
      paymentMode: correction?.payment_mode ?? "auto",
      flatRatePerHour: correction?.flat_rate_per_hour ?? null,
      excludeFromCompensation: correction?.exclude_from_compensation ?? false,
      festivoOverride: correction?.festivo_override ?? null,
      discountAmount: correction?.discount_amount ?? 0,
      note: correction?.note ?? "",
      incapacidadId: incapacidad?.id ?? null,
      incapacidadIsSingleDay: incapacidad
        ? incapacidad.start_date === session.date && incapacidad.end_date === session.date
        : false,
      incapacidadNote: incapacidad?.note ?? "",
      incapacidadFileUrl: incapacidad ? incapacidadFileUrls.get(incapacidad.id) ?? null : null,
      incapacidadFileName: incapacidad?.file_name ?? null,
    };
  });

  const workerLabel = workerRow ? `${workerRow.full_name} (${workerRow.document_id})` : "";

  // Resumen de compensación del período completo — misma fórmula que
  // buildPayrollReport (ver lib/payroll.ts), simplificada a una sola bolsa
  // día+noche porque acá solo se muestra el agregado, no se reparte entre
  // HED/HEN. Fuera de la bolsa: días con acuerdo "flat_rate" (no clasifican),
  // días festivos (efectivo, con festivoOverride si lo hay) y días marcados
  // `excludeFromCompensation` a mano.
  let deficitTotal = 0;
  let extraTotal = 0;
  for (const row of rows) {
    if (row.paymentMode === "flat_rate" || row.excludeFromCompensation) continue;
    const effectiveFestivo = row.festivoOverride ?? row.isHoliday;
    if (effectiveFestivo) continue;
    const delta = row.hoursWorked - row.ordinaryHours;
    if (delta < 0) deficitTotal += -delta;
    else extraTotal += delta;
  }
  const compensationSummary = computeHoursCompensation(deficitTotal, extraTotal, 0);

  return { rows, workerLabel, compensationSummary };
}
