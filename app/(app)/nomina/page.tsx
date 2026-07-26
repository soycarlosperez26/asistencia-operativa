import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type {
  AttendanceRecordWithRelations,
  LegalParameters,
  PayrollCorrection,
  Project,
  ProjectSchedule,
  ShiftCategorySchedule,
  Worker,
  WorkerIncapacidad,
} from "@/lib/types";
import { dateRangeBoundsISO } from "@/lib/reports";
import {
  buildPayrollReport,
  summarizePayroll,
  type PayrollByProject,
  type WorkerPayrollRow,
} from "@/lib/payroll";
import { daysAgoBogotaISODate, todayBogotaISODate } from "@/lib/timezone";
import { ControlClient } from "./ControlClient";

interface ControlSearchParams {
  from?: string;
  to?: string;
  project?: string;
  worker?: string;
  includePrimas?: string;
  compensateHours?: string;
  page?: string;
  searched?: string;
}

const PAGE_SIZE = 15;
const INCAPACIDAD_STORAGE_BUCKET = "incapacidades";
const INCAPACIDAD_SIGNED_URL_TTL_SECONDS = 3600;

const LEGAL_PARAMETERS_COLUMNS =
  "id, year, minimum_wage, transport_allowance, overtime_day_factor, overtime_night_factor, night_surcharge_factor, holiday_day_factor, holiday_night_surcharge_factor, holiday_night_factor, holiday_overtime_day_factor, holiday_overtime_night_factor, lunch_subsidy_per_day, lunch_break_start, lunch_break_end, shift_start, shift_end, grace_minutes, weekly_legal_hours, health_employer_percent, health_employee_percent, pension_employer_percent, pension_employee_percent, fsp_employee_percent, caja_compensacion_percent, icbf_percent, sena_percent, cesantias_percent, cesantias_interes_percent, vacaciones_percent, primas_percent, arl_level_1_percent, arl_level_2_percent, arl_level_3_percent, arl_level_4_percent, arl_level_5_percent, incapacidad_percent, created_at, updated_at";

export default async function ControlPage({
  searchParams,
}: {
  searchParams: Promise<ControlSearchParams>;
}) {
  const params = await searchParams;
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "admin") redirect("/asistencia");

  const supabase = await createClient();

  const from = params.from || daysAgoBogotaISODate(14);
  const to = params.to || todayBogotaISODate();
  const selectedProjectId = params.project || "all";
  const selectedWorkerId = params.worker || "";
  const includePrimas = params.includePrimas === "1";
  const searched = params.searched === "1";
  // Antes de la primera búsqueda (`searched` ausente) el checkbox no se pudo
  // haber tocado todavía → default ON. Una vez que se buscó al menos una vez,
  // un checkbox tildado manda "1"; uno destildado no manda nada (así son los
  // checkboxes en HTML), así que su ausencia después de buscar sí significa
  // "el admin lo destildó". (No se usa un hidden-input compañero con el mismo
  // `name` para forzar un "0" explícito: Next.js expone valores repetidos de
  // un mismo query param como array, no como el último string ganador, así
  // que esa comparación `=== "1"` nunca daba `true`.)
  const compensateHours = !searched || params.compensateHours === "1";

  // `to` ya es "YYYY-MM-DD" (elegido por el usuario o por defecto de hoy en
  // Bogotá) — se toma el año directo del string en vez de parsear un Date,
  // que interpretaría la hora como la del proceso y podía dar otro año.
  const payrollYear = Number(to.slice(0, 4));

  // Estas tres consultas son livianas y se necesitan siempre: el selector de
  // proyecto/trabajador del formulario, y el año para decidir si mostrar el
  // banner de "faltan parámetros". El resto (marcaciones, correcciones,
  // incapacidades, cálculo de nómina) solo se ejecuta si el usuario ya pulsó
  // "Calcular" — de lo contrario la pantalla de entrada solo tiene el filtro.
  const [{ data: parameters }, { data: activeWorkers }, { data: projects }] =
    await Promise.all([
      supabase
        .from("legal_parameters")
        .select("id, year")
        .eq("year", payrollYear)
        .maybeSingle(),
      supabase
        .from("workers")
        .select("id, full_name, document_id")
        .eq("active", true)
        .order("full_name"),
      supabase.from("projects").select("id, name, active, created_at").order("name"),
    ]);

  const hasParamsForPeriod = !!parameters;
  const activeWorkerRows =
    (activeWorkers as Pick<Worker, "id" | "full_name" | "document_id">[]) ?? [];
  const projectRows = (projects as Project[]) ?? [];

  let payrollRows: WorkerPayrollRow[] = [];
  let payrollSummary = summarizePayroll([]);
  const payrollByProject: PayrollByProject[] = [];
  let payrollPage = 1;
  let payrollTotalPages = 1;
  let totalPayrollRows = 0;
  let incapacidadFileUrls: Record<string, string> = {};

  if (searched && hasParamsForPeriod) {
    const { startISO, endISO } = dateRangeBoundsISO(from, to);
    // `to` ya es "YYYY-MM-DD" — se toma el año directo del string para la
    // query de shift_schedules, igual que payrollYear más arriba.
    const scheduleYear = Number(to.slice(0, 4));

    const [
      { data: fullParameters },
      { data: workers },
      { data: records },
      { data: corrections },
      { data: shiftScheduleRows },
      { data: incapacidadRows },
      { data: projectScheduleRows },
    ] = await Promise.all([
      supabase
        .from("legal_parameters")
        .select(LEGAL_PARAMETERS_COLUMNS)
        .eq("year", payrollYear)
        .maybeSingle(),
      supabase
        .from("workers")
        .select(
          "id, full_name, document_id, qr_token, active, created_at, monthly_salary, arl_risk_level, shift_category"
        )
        .order("full_name"),
      supabase
        .from("attendance_records")
        .select(
          "id, worker_id, project_id, supervisor_id, type, recorded_at, gps_lat, gps_lng, gps_accuracy, observations, worker:workers(id, full_name, document_id), project:projects(id, name), supervisor:profiles(id, full_name)"
        )
        .gte("recorded_at", startISO)
        .lte("recorded_at", endISO)
        .order("recorded_at", { ascending: true }),
      supabase
        .from("payroll_corrections")
        .select("*")
        .gte("correction_date", from)
        .lte("correction_date", to),
      supabase.from("shift_schedules").select("*").eq("year", scheduleYear),
      supabase
        .from("worker_incapacidades")
        .select("*")
        .lte("start_date", to)
        .gte("end_date", from),
      supabase.from("project_schedules").select("*"),
    ]);

    const activeParams = fullParameters as LegalParameters | null;
    const allRecords = (records as unknown as AttendanceRecordWithRelations[]) ?? [];
    const correctionRows = (corrections as PayrollCorrection[]) ?? [];
    const shiftScheduleRowsTyped = (shiftScheduleRows as ShiftCategorySchedule[]) ?? [];
    const incapacidadRowsTyped = (incapacidadRows as WorkerIncapacidad[]) ?? [];
    const projectScheduleRowsTyped = (projectScheduleRows as ProjectSchedule[]) ?? [];
    const workerRows = (workers as Worker[]) ?? [];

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
    incapacidadFileUrls = Object.fromEntries(
      incapacidadFileUrlEntries.filter((entry): entry is [string, string] => entry[1] !== null)
    );

    const filteredRecords =
      selectedProjectId === "all"
        ? allRecords
        : allRecords.filter((r) => r.project_id === selectedProjectId);

    const allPayrollRows = activeParams
      ? buildPayrollReport(filteredRecords, workerRows, activeParams, {
          includePrimas,
          corrections: correctionRows,
          shiftSchedules: shiftScheduleRowsTyped,
          projectSchedules: projectScheduleRowsTyped,
          incapacidades: incapacidadRowsTyped,
          compensateHours,
          from,
          to,
        })
      : [];

    const payrollRowsFiltered = selectedWorkerId
      ? allPayrollRows.filter((row) => row.workerId === selectedWorkerId)
      : allPayrollRows;

    payrollSummary = summarizePayroll(payrollRowsFiltered);

    totalPayrollRows = payrollRowsFiltered.length;
    payrollTotalPages = Math.max(1, Math.ceil(totalPayrollRows / PAGE_SIZE));
    payrollPage = Math.min(Math.max(1, Number(params.page) || 1), payrollTotalPages);
    payrollRows = payrollRowsFiltered.slice(
      (payrollPage - 1) * PAGE_SIZE,
      payrollPage * PAGE_SIZE
    );

    if (activeParams) {
      for (const project of projectRows) {
        const projectRecords = allRecords.filter((r) => r.project_id === project.id);
        if (projectRecords.length === 0) continue;
        const rows = buildPayrollReport(projectRecords, workerRows, activeParams, {
          includePrimas,
          corrections: correctionRows,
          shiftSchedules: shiftScheduleRowsTyped,
          projectSchedules: projectScheduleRowsTyped,
          incapacidades: incapacidadRowsTyped,
          compensateHours,
          from,
          to,
        });
        if (rows.length === 0) continue;
        payrollByProject.push({
          project,
          rows,
          summary: summarizePayroll(rows),
        });
      }
    }
  }

  return (
    <ControlClient
      from={from}
      to={to}
      projects={projectRows}
      selectedProjectId={selectedProjectId}
      payrollYear={payrollYear}
      searched={searched}
      payrollRows={payrollRows}
      payrollSummary={payrollSummary}
      payrollByProject={payrollByProject}
      hasParamsForPeriod={hasParamsForPeriod}
      activeWorkers={activeWorkerRows}
      selectedWorkerId={selectedWorkerId}
      includePrimas={includePrimas}
      compensateHours={compensateHours}
      payrollPage={payrollPage}
      payrollTotalPages={payrollTotalPages}
      totalPayrollRows={totalPayrollRows}
      incapacidadFileUrls={incapacidadFileUrls}
    />
  );
}
