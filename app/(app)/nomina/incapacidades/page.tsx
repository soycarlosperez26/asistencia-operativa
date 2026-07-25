import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { Worker } from "@/lib/types";
import { daysAgoBogotaISODate, todayBogotaISODate } from "@/lib/timezone";
import { WorkerFilterField } from "@/app/(app)/reportes/WorkerFilterField";
import { IncapacidadesClient, type IncapacidadRowData } from "./IncapacidadesClient";

const STORAGE_BUCKET = "incapacidades";
const SIGNED_URL_TTL_SECONDS = 3600;

interface IncapacidadesSearchParams {
  worker?: string;
  from?: string;
  to?: string;
}

export default async function IncapacidadesPage({
  searchParams,
}: {
  searchParams: Promise<IncapacidadesSearchParams>;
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

  let query = supabase
    .from("worker_incapacidades")
    .select(
      "id, worker_id, start_date, end_date, note, file_path, file_name, worker:workers(full_name, document_id)"
    )
    .lte("start_date", to)
    .gte("end_date", from)
    .order("start_date", { ascending: false });

  if (workerId) query = query.eq("worker_id", workerId);

  const { data: incapacidadRows } = await query;

  const rows: IncapacidadRowData[] = await Promise.all(
    (incapacidadRows ?? []).map(async (row) => {
      let fileUrl: string | null = null;
      if (row.file_path) {
        const { data: signed } = await supabase.storage
          .from(STORAGE_BUCKET)
          .createSignedUrl(row.file_path, SIGNED_URL_TTL_SECONDS);
        fileUrl = signed?.signedUrl ?? null;
      }
      const worker = row.worker as unknown as Pick<Worker, "full_name" | "document_id"> | null;
      return {
        id: row.id,
        workerName: worker?.full_name ?? "—",
        documentId: worker?.document_id ?? "—",
        startDate: row.start_date,
        endDate: row.end_date,
        note: row.note,
        fileUrl,
        fileName: row.file_name,
      };
    })
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-neutral-900">Incapacidades</h1>
        <p className="text-sm text-neutral-500">
          Reporta incapacidades reales con evidencia — el pago de incapacidad
          en nómina se calcula solo sobre estos días, no sobre todo el
          período.
        </p>
      </div>

      <form method="get" className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-neutral-900">Filtrar reportadas</h2>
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

      <IncapacidadesClient workerOptions={workerOptions} rows={rows} />
    </div>
  );
}
