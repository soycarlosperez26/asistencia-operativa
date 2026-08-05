"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { SHIFT_CATEGORIES } from "@/lib/shiftCategories";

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

/** Valida un input type="time" ("HH:MM") obligatorio y lo normaliza a "HH:MM:00". */
function parseTimeField(formData: FormData, field: string): string | null {
  const raw = String(formData.get(field) ?? "").trim();
  if (!/^\d{2}:\d{2}$/.test(raw)) return null;
  return `${raw}:00`;
}

/**
 * Igual que `parseTimeField`, pero vacío es válido (`null` = "no aplica",
 * ej. sábado sin jornada oficial, o sin almuerzo). Devuelve `undefined` solo
 * si viene algo no vacío pero mal formado.
 */
function parseOptionalTimeField(formData: FormData, field: string): string | null | undefined {
  const raw = String(formData.get(field) ?? "").trim();
  if (!raw) return null;
  if (!/^\d{2}:\d{2}$/.test(raw)) return undefined;
  return `${raw}:00`;
}

export async function saveShiftSchedules(
  _prevState: ActionState,
  formData: FormData
): Promise<ActionState> {
  const profile = await requireAdmin();
  if (!profile) {
    return { error: "No tienes permisos para editar los horarios por categoría." };
  }

  const year = Number(formData.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { error: "El año no es válido." };
  }

  const rows: Record<string, unknown>[] = [];

  for (const category of SHIFT_CATEGORIES) {
    const effectiveFrom = parseDateField(formData, `${category}_effective_from`);
    if (!effectiveFrom) {
      return { error: `La fecha de vigencia de "${category}" no es válida.` };
    }

    const weekdayStart = parseTimeField(formData, `${category}_weekday_start`);
    const weekdayEnd = parseTimeField(formData, `${category}_weekday_end`);
    if (!weekdayStart || !weekdayEnd) {
      return { error: `El horario de lunes a viernes de "${category}" no es válido.` };
    }

    const weekdayLunchStart = parseOptionalTimeField(formData, `${category}_weekday_lunch_start`);
    const weekdayLunchEnd = parseOptionalTimeField(formData, `${category}_weekday_lunch_end`);
    if (weekdayLunchStart === undefined || weekdayLunchEnd === undefined) {
      return { error: `El horario de almuerzo de "${category}" no es válido.` };
    }

    const saturdayStart = parseOptionalTimeField(formData, `${category}_saturday_start`);
    const saturdayEnd = parseOptionalTimeField(formData, `${category}_saturday_end`);
    if (saturdayStart === undefined || saturdayEnd === undefined) {
      return { error: `El horario de sábado de "${category}" no es válido.` };
    }

    rows.push({
      year,
      org_id: profile.org_id,
      category,
      effective_from: effectiveFrom,
      weekday_start: weekdayStart,
      weekday_end: weekdayEnd,
      weekday_lunch_start: weekdayLunchStart,
      weekday_lunch_end: weekdayLunchEnd,
      saturday_start: saturdayStart,
      saturday_end: saturdayEnd,
      updated_at: new Date().toISOString(),
    });
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("shift_schedules")
    .upsert(rows, { onConflict: "org_id,year,category" });

  if (error) {
    console.error("saveShiftSchedules upsert error:", error);
    return {
      error: error.message
        ? `No se pudieron guardar los horarios por categoría: ${error.message}`
        : "No se pudieron guardar los horarios por categoría.",
    };
  }

  revalidatePath("/parametros/[year]", "page");
  revalidatePath("/nomina");
  revalidatePath("/nomina/corrections");
  revalidatePath("/reportes");
  return { success: true };
}
