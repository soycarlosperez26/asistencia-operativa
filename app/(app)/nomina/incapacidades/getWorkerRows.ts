"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { Worker } from "@/lib/types";
import type { IncapacidadRowData } from "./IncapacidadesClient";

const STORAGE_BUCKET = "incapacidades";
const SIGNED_URL_TTL_SECONDS = 3600;

export interface WorkerIncapacidadRowsResult {
  rows: IncapacidadRowData[];
  error?: string;
}

/** Incapacidades reportadas de un trabajador en un rango, con evidencia firmada — usado por el modal inline en Control de Nóminas. */
export async function getWorkerIncapacidadRows(
  workerId: string,
  from: string,
  to: string
): Promise<WorkerIncapacidadRowsResult> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") {
    return { rows: [], error: "No tienes permisos para ver incapacidades." };
  }
  if (!workerId) {
    return { rows: [], error: "Selecciona un trabajador." };
  }

  const supabase = await createClient();

  const { data: incapacidadRows } = await supabase
    .from("worker_incapacidades")
    .select(
      "id, worker_id, start_date, end_date, note, file_path, file_name, worker:workers(full_name, document_id)"
    )
    .eq("worker_id", workerId)
    .lte("start_date", to)
    .gte("end_date", from)
    .order("start_date", { ascending: false });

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

  return { rows };
}
