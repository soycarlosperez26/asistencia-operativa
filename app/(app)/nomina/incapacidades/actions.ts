"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";

const STORAGE_BUCKET = "incapacidades";

export interface ActionState {
  error?: string;
  success?: boolean;
}

async function requireAdmin() {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") {
    return null;
  }
  return profile;
}

/** Valida un input type="date" ("YYYY-MM-DD"). */
function parseDateField(formData: FormData, field: string): string | null {
  const raw = String(formData.get(field) ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

export async function createIncapacidad(
  _prevState: ActionState,
  formData: FormData
): Promise<ActionState> {
  const profile = await requireAdmin();
  if (!profile) {
    return { error: "No tienes permisos para reportar incapacidades." };
  }

  const workerId = String(formData.get("worker") ?? "").trim();
  if (!workerId) {
    return { error: "Selecciona un trabajador." };
  }

  const startDate = parseDateField(formData, "start_date");
  const endDate = parseDateField(formData, "end_date");
  if (!startDate || !endDate) {
    return { error: "Las fechas no son válidas." };
  }
  if (endDate < startDate) {
    return { error: "La fecha hasta no puede ser anterior a la fecha desde." };
  }

  const note = String(formData.get("note") ?? "").trim() || null;
  const file = formData.get("file");
  const hasFile = file instanceof File && file.size > 0;

  const supabase = await createClient();

  let filePath: string | null = null;
  let fileName: string | null = null;

  if (hasFile) {
    const sanitizedName = (file as File).name.replace(/[^a-zA-Z0-9._-]/g, "_");
    filePath = `${workerId}/${crypto.randomUUID()}-${sanitizedName}`;
    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(filePath, file as File);

    if (uploadError) {
      console.error("createIncapacidad upload error:", uploadError);
      return { error: "No se pudo subir la evidencia." };
    }
    fileName = (file as File).name;
  }

  const { error } = await supabase.from("worker_incapacidades").insert({
    worker_id: workerId,
    start_date: startDate,
    end_date: endDate,
    note,
    file_path: filePath,
    file_name: fileName,
    created_by: profile.id,
    org_id: profile.org_id,
  });

  if (error) {
    console.error("createIncapacidad insert error:", error);
    if (filePath) {
      await supabase.storage.from(STORAGE_BUCKET).remove([filePath]);
    }
    return {
      error: error.message
        ? `No se pudo guardar la incapacidad: ${error.message}`
        : "No se pudo guardar la incapacidad.",
    };
  }

  revalidatePath("/nomina");
  revalidatePath("/nomina/incapacidades");
  return { success: true };
}

export async function deleteIncapacidad(id: string): Promise<ActionState> {
  if (!(await requireAdmin())) {
    return { error: "No tienes permisos para eliminar incapacidades." };
  }

  const supabase = await createClient();

  const { data: record } = await supabase
    .from("worker_incapacidades")
    .select("file_path")
    .eq("id", id)
    .maybeSingle();

  if (record?.file_path) {
    await supabase.storage.from(STORAGE_BUCKET).remove([record.file_path]);
  }

  const { error } = await supabase.from("worker_incapacidades").delete().eq("id", id);

  if (error) {
    console.error("deleteIncapacidad error:", error);
    return { error: "No se pudo eliminar la incapacidad." };
  }

  revalidatePath("/nomina");
  revalidatePath("/nomina/incapacidades");
  return { success: true };
}
