import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { Worker } from "@/lib/types";
import { daysAgoBogotaISODate, todayBogotaISODate } from "@/lib/timezone";
import { WorkerFilterField } from "@/app/(app)/reportes/WorkerFilterField";
import type { HoursCompensationSummary } from "@/lib/payroll";
import { CorrectionsClient, type CorrectionRowData } from "./CorrectionsClient";
import { getWorkerCorrectionRows } from "./getWorkerRows";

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
  let compensationSummary: HoursCompensationSummary = {
    deficitHours: 0,
    extraHoursBeforeCompensation: 0,
    compensatedHours: 0,
    extraHoursAfterCompensation: 0,
  };

  if (workerId) {
    const result = await getWorkerCorrectionRows(workerId, from, to);
    rows = result.rows;
    selectedWorkerLabel = result.workerLabel;
    compensationSummary = result.compensationSummary;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-neutral-900">Corrección de tiempos</h1>
        <p className="text-sm text-neutral-500">
          Revisá entrada, salida y valor de cada día trabajado, resolvé
          conflictos de marcación (por ejemplo, un día sin salida marcada) y
          marcá incapacidades puntuales con su soporte — todo desde la misma
          tabla, por trabajador y rango de fechas.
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
        <CorrectionsClient
          workerId={workerId}
          workerLabel={selectedWorkerLabel}
          rows={rows}
          compensationSummary={compensationSummary}
        />
      ) : (
        <p className="rounded-2xl bg-white p-5 text-sm text-neutral-500 shadow-sm">
          Selecciona un trabajador y un rango de fechas para ver sus días y aplicar correcciones.
        </p>
      )}
    </div>
  );
}
