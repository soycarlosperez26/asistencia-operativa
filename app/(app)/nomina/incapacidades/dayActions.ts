"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";

const STORAGE_BUCKET = "incapacidades";
const SIGNED_URL_TTL_SECONDS = 3600;

export interface DayIncapacidadState {
  error?: string;
  success?: boolean;
  id?: string;
  fileUrl?: string | null;
  fileName?: string | null;
}

async function requireAdmin() {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") return null;
  return profile;
}

/** Busca el registro de incapacidad de un solo día (start = end = date) para ese trabajador, si existe. */
async function findSingleDayIncapacidad(
  supabase: Awaited<ReturnType<typeof createClient>>,
  workerId: string,
  date: string
) {
  const { data } = await supabase
    .from("worker_incapacidades")
    .select("id, start_date, end_date, file_path, file_name")
    .eq("worker_id", workerId)
    .eq("start_date", date)
    .eq("end_date", date)
    .maybeSingle();
  return data;
}

/**
 * Marca/actualiza la incapacidad de un día puntual desde la tabla de
 * Corrección de tiempos — crea o actualiza un `worker_incapacidades` de un
 * solo día (start_date = end_date = date), con nota y evidencia opcionales.
 */
export async function upsertDayIncapacidad(input: {
  workerId: string;
  date: string;
  note: string;
  file: File | null;
}): Promise<DayIncapacidadState> {
  const profile = await requireAdmin();
  if (!profile) {
    return { error: "No tienes permisos para reportar incapacidades." };
  }
  if (!input.workerId || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    return { error: "Trabajador o fecha inválidos." };
  }

  const supabase = await createClient();
  const existing = await findSingleDayIncapacidad(supabase, input.workerId, input.date);

  let filePath = existing?.file_path ?? null;
  let fileName = existing?.file_name ?? null;
  const hasNewFile = input.file instanceof File && input.file.size > 0;

  if (hasNewFile) {
    const sanitizedName = input.file!.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const newPath = `${input.workerId}/${crypto.randomUUID()}-${sanitizedName}`;
    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(newPath, input.file!);
    if (uploadError) {
      console.error("upsertDayIncapacidad upload error:", uploadError);
      return { error: "No se pudo subir la evidencia." };
    }
    if (existing?.file_path) {
      await supabase.storage.from(STORAGE_BUCKET).remove([existing.file_path]);
    }
    filePath = newPath;
    fileName = input.file!.name;
  }

  const note = input.note.trim() || null;
  let recordId = existing?.id ?? null;

  if (existing) {
    const { error } = await supabase
      .from("worker_incapacidades")
      .update({
        note,
        ...(hasNewFile ? { file_path: filePath, file_name: fileName } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    if (error) {
      console.error("upsertDayIncapacidad update error:", error);
      return { error: "No se pudo actualizar la incapacidad." };
    }
  } else {
    const { data: inserted, error } = await supabase
      .from("worker_incapacidades")
      .insert({
        worker_id: input.workerId,
        start_date: input.date,
        end_date: input.date,
        note,
        file_path: filePath,
        file_name: fileName,
        created_by: profile.id,
      })
      .select("id")
      .single();
    if (error || !inserted) {
      console.error("upsertDayIncapacidad insert error:", error);
      if (hasNewFile && filePath) {
        await supabase.storage.from(STORAGE_BUCKET).remove([filePath]);
      }
      return { error: "No se pudo guardar la incapacidad." };
    }
    recordId = inserted.id;
  }

  let fileUrl: string | null = null;
  if (filePath) {
    const { data: signed } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(filePath, SIGNED_URL_TTL_SECONDS);
    fileUrl = signed?.signedUrl ?? null;
  }

  revalidatePath("/nomina");
  revalidatePath("/nomina/incapacidades");
  revalidatePath("/nomina/corrections");
  revalidatePath("/hse");
  return {
    success: true,
    id: recordId ?? undefined,
    fileUrl,
    fileName,
  };
}

/**
 * Quita la marca de incapacidad de un día puntual — solo borra registros de
 * un solo día creados desde acá. Si el día pertenece a un rango de varios
 * días (creado desde Incapacidades), no lo toca y devuelve un error.
 */
export async function removeDayIncapacidad(
  workerId: string,
  date: string
): Promise<DayIncapacidadState> {
  const profile = await requireAdmin();
  if (!profile) {
    return { error: "No tienes permisos para eliminar incapacidades." };
  }

  const supabase = await createClient();
  const existing = await findSingleDayIncapacidad(supabase, workerId, date);
  if (!existing) {
    return { success: true };
  }

  if (existing.file_path) {
    await supabase.storage.from(STORAGE_BUCKET).remove([existing.file_path]);
  }
  const { error } = await supabase.from("worker_incapacidades").delete().eq("id", existing.id);
  if (error) {
    console.error("removeDayIncapacidad error:", error);
    return { error: "No se pudo quitar la incapacidad." };
  }

  revalidatePath("/nomina");
  revalidatePath("/nomina/incapacidades");
  revalidatePath("/nomina/corrections");
  revalidatePath("/hse");
  return { success: true };
}
