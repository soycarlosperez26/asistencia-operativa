import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { Worker } from "@/lib/types";
import { daysAgoBogotaISODate, todayBogotaISODate } from "@/lib/timezone";
import { WorkerFilterField } from "@/app/(app)/reportes/WorkerFilterField";
import { getWorkerCorrectionRows } from "../nomina/corrections/getWorkerRows";
import { HseWorkerClient } from "./HseWorkerClient";

interface HseSearchParams {
  worker?: string;
  from?: string;
  to?: string;
}

export default async function HsePage({
  searchParams,
}: {
  searchParams: Promise<HseSearchParams>;
}) {
  const params = await searchParams;
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "admin") redirect("/asistencia");

  const supabase = await createClient();

  const from = params.from || daysAgoBogotaISODate(30);
  const to = params.to || todayBogotaISODate();
  const workerId = params.worker || "";

  const { data: activeWorkers } = await supabase
    .from("workers")
    .select("id, full_name, document_id")
    .eq("active", true)
    .order("full_name");

  const workerOptions = (activeWorkers as Pick<Worker, "id" | "full_name" | "document_id">[]) ?? [];

  let rows: Awaited<ReturnType<typeof getWorkerCorrectionRows>>["rows"] = [];
  let workerLabel = "";
  let fetchError: string | undefined;

  if (workerId) {
    const result = await getWorkerCorrectionRows(workerId, from, to);
    rows = result.rows;
    workerLabel = result.workerLabel;
    fetchError = result.error;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-neutral-900">HSE — Salud Ocupacional</h1>
        <p className="text-sm text-neutral-500">
          Busca un trabajador para ver sus días laborados en el rango y reportar una incapacidad
          directamente sobre el día correspondiente, con nota y evidencia.
        </p>
      </div>

      <form method="get" className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <WorkerFilterField workers={workerOptions} defaultWorkerId={workerId} />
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

      {fetchError && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{fetchError}</p>
      )}

      {workerId ? (
        <HseWorkerClient workerId={workerId} workerLabel={workerLabel} rows={rows} />
      ) : (
        <p className="rounded-2xl bg-white p-5 text-sm text-neutral-500 shadow-sm">
          Selecciona un trabajador y un rango de fechas para ver sus días laborados.
        </p>
      )}
    </div>
  );
}
