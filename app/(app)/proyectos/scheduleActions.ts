"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";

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

/** Valida un input type="time" ("HH:MM") obligatorio y lo normaliza a "HH:MM:00". */
function parseTimeField(formData: FormData, field: string): string | null {
  const raw = String(formData.get(field) ?? "").trim();
  if (!/^\d{2}:\d{2}$/.test(raw)) return null;
  return `${raw}:00`;
}

/**
 * Igual que `parseTimeField`, pero vacío es válido (`null` = "no aplica", ej.
 * sábado sin jornada propia, o sin almuerzo). Devuelve `undefined` solo si
 * viene algo no vacío pero mal formado.
 */
function parseOptionalTimeField(formData: FormData, field: string): string | null | undefined {
  const raw = String(formData.get(field) ?? "").trim();
  if (!raw) return null;
  if (!/^\d{2}:\d{2}$/.test(raw)) return undefined;
  return `${raw}:00`;
}

export async function upsertProjectSchedule(
  _prevState: ActionState,
  formData: FormData
): Promise<ActionState> {
  const profile = await requireAdmin();
  if (!profile) {
    return { error: "No tienes permisos para editar el horario de proyectos." };
  }

  const projectId = String(formData.get("projectId") ?? "").trim();
  if (!projectId) {
    return { error: "Proyecto inválido." };
  }

  const weekdayStart = parseTimeField(formData, "weekday_start");
  const weekdayEnd = parseTimeField(formData, "weekday_end");
  if (!weekdayStart || !weekdayEnd) {
    return { error: "El horario de lunes a viernes no es válido." };
  }

  const weekdayLunchStart = parseOptionalTimeField(formData, "weekday_lunch_start");
  const weekdayLunchEnd = parseOptionalTimeField(formData, "weekday_lunch_end");
  if (weekdayLunchStart === undefined || weekdayLunchEnd === undefined) {
    return { error: "El horario de almuerzo no es válido." };
  }

  const saturdayStart = parseOptionalTimeField(formData, "saturday_start");
  const saturdayEnd = parseOptionalTimeField(formData, "saturday_end");
  if (saturdayStart === undefined || saturdayEnd === undefined) {
    return { error: "El horario de sábado no es válido." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("project_schedules").upsert(
    {
      project_id: projectId,
      org_id: profile.org_id,
      weekday_start: weekdayStart,
      weekday_end: weekdayEnd,
      weekday_lunch_start: weekdayLunchStart,
      weekday_lunch_end: weekdayLunchEnd,
      saturday_start: saturdayStart,
      saturday_end: saturdayEnd,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "project_id" }
  );

  if (error) {
    console.error("upsertProjectSchedule error:", error);
    return {
      error: error.message
        ? `No se pudo guardar el horario del proyecto: ${error.message}`
        : "No se pudo guardar el horario del proyecto.",
    };
  }

  revalidatePath("/proyectos");
  revalidatePath("/nomina");
  revalidatePath("/nomina/corrections");
  return { success: true };
}

export async function clearProjectSchedule(projectId: string): Promise<ActionState> {
  if (!(await requireAdmin())) {
    return { error: "No tienes permisos para editar el horario de proyectos." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("project_schedules").delete().eq("project_id", projectId);

  if (error) {
    console.error("clearProjectSchedule error:", error);
    return { error: "No se pudo quitar el horario del proyecto." };
  }

  revalidatePath("/proyectos");
  revalidatePath("/nomina");
  revalidatePath("/nomina/corrections");
  return { success: true };
}
