import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import {
  buildWorkedHoursReport,
  dateRangeBoundsISO,
  formatReportTime,
  type WorkedHoursRow,
} from "@/lib/reports";
import { formatLongDate } from "@/lib/timezone";
import { DEFAULT_LEGAL_PARAMETER_VALUES } from "@/lib/legalParameters";
import { resolveWorkerDaySchedule, type LegacyScheduleParams } from "@/lib/shiftCategories";
import type {
  AttendanceRecordWithRelations,
  ProjectSchedule,
  ShiftCategorySchedule,
  Worker,
  WorkerShiftCategory,
} from "@/lib/types";
import { toBogotaWallClock, todayBogotaISODate } from "@/lib/timezone";
import { Pagination } from "@/components/Pagination";
import { ExportExcelButton } from "./ExportExcelButton";
import { WorkerFilterField } from "./WorkerFilterField";
import { CloseAttendanceButton } from "./CloseAttendanceButton";

interface ReportesSearchParams {
  from?: string;
  to?: string;
  worker?: string;
  sort?: string;
  dir?: string;
  page?: string;
  missingOnly?: string;
}

function formatHourMinute(time: { hour: number; minute: number } | null): string {
  if (!time) return "";
  return `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
}

type SortField = "worker" | "date" | "hours";

const PAGE_SIZE = 20;

function sortRows(rows: WorkedHoursRow[], field: SortField, dir: "asc" | "desc") {
  const sorted = [...rows].sort((a, b) => {
    let cmp = 0;
    if (field === "worker") cmp = a.workerName.localeCompare(b.workerName);
    else if (field === "date") cmp = a.date.localeCompare(b.date);
    else cmp = (a.hoursWorked ?? -1) - (b.hoursWorked ?? -1);

    if (cmp === 0) {
      cmp = a.workerName.localeCompare(b.workerName) || a.date.localeCompare(b.date);
    }
    return dir === "asc" ? cmp : -cmp;
  });
  return sorted;
}

export default async function ReportesPage({
  searchParams,
}: {
  searchParams: Promise<ReportesSearchParams>;
}) {
  const params = await searchParams;
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");

  const supabase = await createClient();

  const today = todayBogotaISODate();
  const from = params.from || today;
  const to = params.to || today;
  const workerId = params.worker || undefined;
  const missingOnly = params.missingOnly === "1";

  const { data: workers } = await supabase
    .from("workers")
    .select("id, full_name, document_id, qr_token, active, created_at, shift_category")
    .order("full_name");

  const { startISO, endISO } = dateRangeBoundsISO(from, to);

  let query = supabase
    .from("attendance_records")
    .select(
      "id, worker_id, project_id, supervisor_id, type, recorded_at, gps_lat, gps_lng, gps_accuracy, observations, worker:workers(id, full_name, document_id), project:projects(id, name), supervisor:profiles(id, full_name)"
    )
    .gte("recorded_at", startISO)
    .lte("recorded_at", endISO)
    .order("recorded_at", { ascending: true });

  if (workerId) query = query.eq("worker_id", workerId);

  const { data: records } = await query;

  const { data: legalParamsRows } = await supabase
    .from("legal_parameters")
    .select("year, lunch_break_start, lunch_break_end, shift_start, shift_end, grace_minutes");

  const { data: shiftScheduleRows } = await supabase.from("shift_schedules").select("*");
  const { data: projectScheduleRows } = await supabase.from("project_schedules").select("*");

  const legalParamsByYear = new Map<number, LegacyScheduleParams>(
    (legalParamsRows ?? []).map((row) => [row.year, row])
  );

  const schedulesByCategoryByYear = new Map<number, Map<WorkerShiftCategory, ShiftCategorySchedule>>();
  for (const schedule of (shiftScheduleRows as ShiftCategorySchedule[]) ?? []) {
    const byCategory = schedulesByCategoryByYear.get(schedule.year) ?? new Map();
    byCategory.set(schedule.category, schedule);
    schedulesByCategoryByYear.set(schedule.year, byCategory);
  }

  const schedulesByProject = new Map<string, ProjectSchedule>();
  for (const schedule of (projectScheduleRows as ProjectSchedule[]) ?? []) {
    schedulesByProject.set(schedule.project_id, schedule);
  }

  const categoryByWorker = new Map<string, WorkerShiftCategory | null>(
    ((workers as Pick<Worker, "id" | "shift_category">[]) ?? []).map((w) => [
      w.id,
      w.shift_category ?? null,
    ])
  );

  function resolveForDate(date: Date, workerId: string, projectId?: string) {
    const year = toBogotaWallClock(date).getUTCFullYear();
    return resolveWorkerDaySchedule({
      date,
      category: categoryByWorker.get(workerId) ?? null,
      schedulesByCategory: schedulesByCategoryByYear.get(year) ?? new Map(),
      legalParams: legalParamsByYear.get(year) ?? DEFAULT_LEGAL_PARAMETER_VALUES,
      projectId,
      schedulesByProject,
    });
  }

  const rows = buildWorkedHoursReport(
    (records as unknown as AttendanceRecordWithRelations[]) ?? [],
    {
      getDeadTimeWindows: (date, workerId, projectId) =>
        resolveForDate(date, workerId, projectId).deadTimeWindows,
      getShiftSchedule: (date, workerId, projectId) =>
        resolveForDate(date, workerId, projectId).shiftSchedule,
      getOrdinaryHours: (date, workerId, projectId) =>
        resolveForDate(date, workerId, projectId).ordinaryHours,
    }
  );

  const filteredRows = missingOnly ? rows.filter((row) => !row.hasCheckout) : rows;

  const sortField: SortField =
    params.sort === "date" || params.sort === "hours" ? params.sort : "worker";
  const sortDir: "asc" | "desc" = params.dir === "desc" ? "desc" : "asc";
  const sortedRows = sortRows(filteredRows, sortField, sortDir);

  const totalRows = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, Number(params.page) || 1), totalPages);
  const pageRows = sortedRows.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const baseSearchParams = {
    from,
    to,
    worker: workerId,
    sort: sortField,
    dir: sortDir,
    missingOnly: missingOnly ? "1" : undefined,
  };

  function sortHref(field: SortField): string {
    const usp = new URLSearchParams();
    usp.set("from", from);
    usp.set("to", to);
    if (workerId) usp.set("worker", workerId);
    if (missingOnly) usp.set("missingOnly", "1");
    const nextDir = sortField === field && sortDir === "asc" ? "desc" : "asc";
    usp.set("sort", field);
    usp.set("dir", nextDir);
    return `/reportes?${usp.toString()}`;
  }

  function sortIndicator(field: SortField): string {
    if (sortField !== field) return "";
    return sortDir === "asc" ? " ▲" : " ▼";
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">
            Reporte de Horas Trabajadas
          </h1>
          <p className="text-sm text-neutral-500">
            Consulta detallada de horas trabajadas por trabajador y proyecto.
          </p>
        </div>
        <ExportExcelButton rows={rows} />
      </div>

      <form
        method="get"
        className="space-y-4 rounded-2xl bg-white p-5 shadow-sm"
      >
        <h2 className="text-lg font-bold text-neutral-900">
          Filtros de Búsqueda
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Fecha Desde
            </label>
            <input
              type="date"
              name="from"
              defaultValue={from}
              required
              className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Fecha Hasta
            </label>
            <input
              type="date"
              name="to"
              defaultValue={to}
              required
              className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />
          </div>
          <WorkerFilterField
            workers={(workers as Worker[]) ?? []}
            defaultWorkerId={workerId}
          />
        </div>

        <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
          <input
            type="checkbox"
            name="missingOnly"
            value="1"
            defaultChecked={missingOnly}
            className="h-4 w-4 rounded border-neutral-300 text-brand focus:ring-brand"
          />
          Solo faltantes de salida
        </label>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <button
            type="submit"
            className="rounded-lg bg-brand-dark px-4 py-2 text-sm font-semibold text-white hover:bg-brand"
          >
            Buscar
          </button>
          <Link
            href="/reportes"
            className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Limpiar Filtros
          </Link>
        </div>
      </form>

      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-neutral-900">
          Detalle diario de horas trabajadas
        </h2>

        <p className="mb-4 text-xs text-neutral-400">
          Horas extras diurnas (HED) calculadas sobre la jornada ordinaria de
          cada trabajador — por defecto 8 horas, o el horario oficial de su
          categoría de turno si tiene una asignada (ver Trabajadores y
          Parámetros). Las horas trabajadas ya descuentan el horario de
          almuerzo y redondean la entrada según el tiempo de espera
          configurados en Parámetros.
        </p>

        {totalRows === 0 ? (
          <p className="text-sm text-neutral-500">
            {missingOnly
              ? "No hay marcaciones de entrada sin salida en el rango seleccionado."
              : "No hay registros de asistencia en la fecha seleccionada."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead>
                  <tr className="bg-brand-dark text-xs uppercase text-white">
                    <th className="rounded-l-lg px-3 py-2">
                      <Link href={sortHref("worker")} className="hover:underline">
                        Trabajador{sortIndicator("worker")}
                      </Link>
                    </th>
                    <th className="px-3 py-2">Documento</th>
                    <th className="px-3 py-2">
                      <Link href={sortHref("date")} className="hover:underline">
                        Fecha{sortIndicator("date")}
                      </Link>
                    </th>
                    <th className="px-3 py-2">Proyecto</th>
                    <th className="px-3 py-2">Entrada</th>
                    <th className="px-3 py-2">Salida</th>
                    <th className="px-3 py-2">
                      <Link href={sortHref("hours")} className="hover:underline">
                        Horas Trabajadas{sortIndicator("hours")}
                      </Link>
                    </th>
                    <th className="px-3 py-2">Horas Extras Diurnas</th>
                    <th className="px-3 py-2">Horas Nocturnas</th>
                    <th className="px-3 py-2">Horas Festivas</th>
                    <th className="rounded-r-lg">Cerrar Asistencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {pageRows.map((row) => (
                    <tr key={row.key}>
                      <td className="px-3 py-2 font-medium text-neutral-900">
                        {row.workerName}
                      </td>
                      <td className="px-3 py-2 text-neutral-600">
                        {row.documentId}
                      </td>
                      <td className="px-3 py-2 text-neutral-600">
                        <div className="flex items-center gap-1.5">
                          {formatLongDate(row.date)}
                          {row.isHoliday && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">
                              Festivo
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-neutral-600">
                        {row.projectName}
                      </td>
                      <td className="px-3 py-2 font-medium text-brand-dark">
                        {formatReportTime(row.entradaAt)}
                      </td>
                      <td className="px-3 py-2">
                        {row.salidaAt ? (
                          <span className="font-medium text-orange-600">
                            {formatReportTime(row.salidaAt)}
                          </span>
                        ) : (
                          <div className="flex flex-col items-start gap-1.5">
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                              Pendiente
                            </span>

                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-neutral-900">
                        {row.hoursWorked?.toFixed(2) ?? "-"}
                      </td>
                      <td className="px-3 py-2 text-neutral-900">
                        {row.overtimeDay?.toFixed(2) ?? "-"}
                      </td>
                      <td className="px-3 py-2 text-neutral-900">
                        {row.nightHours?.toFixed(2) ?? "-"}
                      </td>
                      <td className="px-3 py-2 text-neutral-900">
                        {row.holidayHours?.toFixed(2) ?? "-"}
                      </td>
                      <td className="px-3 py-2 text-neutral-900">
                      <CloseAttendanceButton
                              entradaId={row.key}
                              workerName={row.workerName}
                              date={row.date}
                              defaultExitTime={formatHourMinute(
                                resolveForDate(new Date(row.entradaAt), row.workerId, row.projectId)
                                  .shiftEnd
                              )}
                            />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              basePath="/reportes"
              searchParams={baseSearchParams}
              page={currentPage}
              totalPages={totalPages}
              totalItems={totalRows}
            />
          </>
        )}
      </div>
    </div>
  );
}
