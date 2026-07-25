import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type {
  AttendanceRecordWithRelations,
  PayrollCorrection,
  ShiftCategorySchedule,
  Worker,
  WorkerShiftCategory,
} from "@/lib/types";
import { buildWorkedHoursReport, dateRangeBoundsISO } from "@/lib/reports";
import { DEFAULT_LEGAL_PARAMETER_VALUES } from "@/lib/legalParameters";
import { resolveWorkerDaySchedule } from "@/lib/shiftCategories";
import { daysAgoBogotaISODate, todayBogotaISODate } from "@/lib/timezone";
import { WorkerFilterField } from "@/app/(app)/reportes/WorkerFilterField";
import { CorrectionsClient, type CorrectionRowData } from "./CorrectionsClient";

interface CorrectionsSearchParams {
  worker?: string;
  from?: string;
  to?: string;
}

export default async function PayrollCorrectionsPage({
  searchParams,
}: {
  searchParams: Promise<CorrectionsSearchParams>;
}) {
  const params = await searchParams;
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "admin") redirect("/asistencia");

  const supabase = await createClient();

  const from = params.from || daysAgoBogotaISODate(14);
  const to = params.to || todayBogotaISODate();
  const workerId = params.worker || "";

  const { data: activeWorkers } = await supabase
    .from("workers")
    .select("id, full_name, document_id")
    .eq("active", true)
    .order("full_name");

  const workerOptions = (activeWorkers as Pick<Worker, "id" | "full_name" | "document_id">[]) ?? [];

  let rows: CorrectionRowData[] = [];
  let selectedWorkerLabel = "";

  if (workerId) {
    const { startISO, endISO } = dateRangeBoundsISO(from, to);
    const payrollYear = Number(to.slice(0, 4));

    const [
      { data: records },
      { data: legalParamsRow },
      { data: shiftScheduleRows },
      { data: corrections },
      { data: worker },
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
      supabase
        .from("legal_parameters")
        .select("shift_start, shift_end, lunch_break_start, lunch_break_end, grace_minutes")
        .eq("year", payrollYear)
        .maybeSingle(),
      supabase.from("shift_schedules").select("*").eq("year", payrollYear),
      supabase
        .from("payroll_corrections")
        .select("*")
        .eq("worker_id", workerId)
        .gte("correction_date", from)
        .lte("correction_date", to),
      supabase
        .from("workers")
        .select("id, full_name, document_id, shift_category")
        .eq("id", workerId)
        .maybeSingle(),
    ]);

    const workerRow = worker as Pick<Worker, "id" | "full_name" | "document_id" | "shift_category"> | null;
    const legalParams = legalParamsRow ?? DEFAULT_LEGAL_PARAMETER_VALUES;
    const schedulesByCategory = new Map<WorkerShiftCategory, ShiftCategorySchedule>();
    for (const schedule of (shiftScheduleRows as ShiftCategorySchedule[]) ?? []) {
      schedulesByCategory.set(schedule.category, schedule);
    }

    const resolveDaySchedule = (date: Date) =>
      resolveWorkerDaySchedule({
        date,
        category: workerRow?.shift_category ?? null,
        schedulesByCategory,
        legalParams,
      });

    const allRecords = (records as unknown as AttendanceRecordWithRelations[]) ?? [];
    const sessions = buildWorkedHoursReport(allRecords, {
      getShiftSchedule: (date) => resolveDaySchedule(date).shiftSchedule,
      getDeadTimeWindows: (date) => resolveDaySchedule(date).deadTimeWindows,
      getOrdinaryHours: (date) => resolveDaySchedule(date).ordinaryHours,
    });

    const correctionsByDate = new Map<string, PayrollCorrection>();
    for (const correction of (corrections as PayrollCorrection[]) ?? []) {
      correctionsByDate.set(correction.correction_date, correction);
    }

    rows = sessions
      .filter((session) => session.hasCheckout)
      .map((session) => {
        const correction = correctionsByDate.get(session.date);
        return {
          date: session.date,
          projectName: session.projectName,
          hoursWorked: session.hoursWorked,
          isHoliday: session.isHoliday,
          correctionId: correction?.id ?? null,
          hoursOverride: correction?.hours_override ?? null,
          paymentMode: correction?.payment_mode ?? "auto",
          flatRatePerHour: correction?.flat_rate_per_hour ?? null,
          festivoOverride: correction?.festivo_override ?? null,
          discountAmount: correction?.discount_amount ?? 0,
          note: correction?.note ?? "",
        };
      });

    selectedWorkerLabel = workerRow ? `${workerRow.full_name} (${workerRow.document_id})` : "";
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-neutral-900">Corrección de tiempos</h1>
        <p className="text-sm text-neutral-500">
          Ajustes manuales por trabajador y día puntual — para acuerdos
          especiales (pago a valor fijo por hora, sin horas extra, festivo
          forzado o descuento) que no siguen las categorías automáticas de
          nómina.
        </p>
      </div>

      <form method="get" className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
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
          <WorkerFilterField workers={workerOptions} defaultWorkerId={workerId} />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-lg bg-brand-dark px-4 py-2 text-sm font-semibold text-white hover:bg-brand"
          >
            Buscar
          </button>
        </div>
      </form>

      {workerId ? (
        <CorrectionsClient workerId={workerId} workerLabel={selectedWorkerLabel} rows={rows} />
      ) : (
        <p className="rounded-2xl bg-white p-5 text-sm text-neutral-500 shadow-sm">
          Selecciona un trabajador y un rango de fechas para ver sus días y aplicar correcciones.
        </p>
      )}
    </div>
  );
}
