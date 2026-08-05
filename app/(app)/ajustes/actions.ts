"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";

export interface SettingsState {
  error?: string;
  success?: boolean;
}

const ICON_BUCKET = "org-icons";
const MAX_ICON_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_ICON_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];

async function requireOrgAdmin() {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") return null;
  return profile;
}

export async function updateOrganizationName(
  _prevState: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const profile = await requireOrgAdmin();
  if (!profile) {
    return { error: "No tienes permisos para editar el negocio." };
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { error: "El nombre del negocio es obligatorio." };
  }

  const supabase = await createClient();
  // Solo `name` — nunca se manda `status` desde este formulario (ver
  // limitación en docs/LABORTIME-DEMO-MVP.md).
  const { error } = await supabase
    .from("organizations")
    .update({ name })
    .eq("id", profile.org_id);

  if (error) {
    return { error: "No se pudo actualizar el nombre del negocio." };
  }

  revalidatePath("/ajustes");
  revalidatePath("/", "layout");
  return { success: true };
}

export async function uploadOrganizationIcon(
  _prevState: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const profile = await requireOrgAdmin();
  if (!profile) {
    return { error: "No tienes permisos para editar el negocio." };
  }

  const file = formData.get("icon");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Selecciona una imagen." };
  }
  if (!ALLOWED_ICON_TYPES.includes(file.type)) {
    return { error: "Formato no soportado. Usa PNG, JPG, WEBP o SVG." };
  }
  if (file.size > MAX_ICON_BYTES) {
    return { error: "La imagen no puede pesar más de 2 MB." };
  }

  const extension = file.name.split(".").pop()?.toLowerCase() || "png";
  const path = `${profile.org_id}/icon-${Date.now()}.${extension}`;

  const supabase = await createClient();
  const { error: uploadError } = await supabase.storage
    .from(ICON_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: true });

  if (uploadError) {
    return { error: "No se pudo subir la imagen." };
  }

  const { error: updateError } = await supabase
    .from("organizations")
    .update({ icon_path: path })
    .eq("id", profile.org_id);

  if (updateError) {
    return { error: "La imagen se subió, pero no se pudo asociar al negocio." };
  }

  revalidatePath("/ajustes");
  revalidatePath("/", "layout");
  return { success: true };
}
