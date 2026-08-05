"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { bogotaDateKey, fromBogotaWallClock } from "@/lib/timezone";
import type { AttendanceType } from "@/lib/types";

export interface ActionState {
  error?: string;
  success?: boolean;
}

/** Valida un input type="time" ("HH:MM"). */
function parseExitTime(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/**
 * Marca a mano la salida de una entrada que quedó sin marcación — admin o
 * supervisor, mismo criterio de acceso que registrar asistencia normalmente
 * (ver app/(app)/asistencia/actions.ts). `exitTime` es la hora elegida en el
 * modal ("HH:MM", hora de Bogotá), por defecto la hora de salida resuelta
 * para ese trabajador/día (ver lib/shiftCategories.ts, ResolvedDaySchedule.shiftEnd).
 */
export async function closeAttendanceManually(
  entradaId: string,
  exitTime: string
): Promise<ActionState> {
  const profile = await getCurrentProfile();
  if (!profile) {
    return { error: "Sesión expirada. Vuelve a iniciar sesión." };
  }

  const parsedTime = parseExitTime(exitTime);
  if (!parsedTime) {
    return { error: "La hora de salida no es válida." };
  }

  const supabase = await createClient();

  const { data: entrada, error: entradaError } = await supabase
    .from("attendance_records")
    .select("id, worker_id, project_id, type, recorded_at")
    .eq("id", entradaId)
    .maybeSingle();

  if (entradaError || !entrada) {
    return { error: "No se encontró la marcación de entrada." };
  }
  if (entrada.type !== "entrada") {
    return { error: "Esta marcación no es una entrada." };
  }

  // Siguiente marcación del mismo trabajador (si hay). Si ya es una salida,
  // esta entrada ya no está pendiente — pudo cerrarse desde /asistencia
  // mientras se veía este reporte. Si es otra entrada, la salida manual debe
  // quedar antes de ella para no romper el orden entrada/salida.
  const { data: nextRecord } = await supabase
    .from("attendance_records")
    .select("type, recorded_at")
    .eq("worker_id", entrada.worker_id)
    .gt("recorded_at", entrada.recorded_at)
    .order("recorded_at", { ascending: true })
    .limit(1)
    .maybeSingle<{ type: AttendanceType; recorded_at: string }>();

  if (nextRecord?.type === "salida") {
    return { error: "Este trabajador ya tiene una salida registrada para esta entrada." };
  }

  const dateKey = bogotaDateKey(new Date(entrada.recorded_at));
  const [year, month, day] = dateKey.split("-").map(Number);
  const wallClockSalida = new Date(
    Date.UTC(year, month - 1, day, parsedTime.hour, parsedTime.minute, 0, 0)
  );
  const salidaAt = fromBogotaWallClock(wallClockSalida);
  const entradaAt = new Date(entrada.recorded_at);

  if (salidaAt.getTime() <= entradaAt.getTime()) {
    return { error: "La hora de salida debe ser posterior a la entrada." };
  }
  if (salidaAt.getTime() > Date.now()) {
    return { error: "La hora de salida no puede ser en el futuro." };
  }
  if (nextRecord && salidaAt.getTime() >= new Date(nextRecord.recorded_at).getTime()) {
    return { error: "La hora de salida debe ser anterior a la siguiente marcación de este trabajador." };
  }

  const { error: insertError } = await supabase.from("attendance_records").insert({
    worker_id: entrada.worker_id,
    project_id: entrada.project_id,
    supervisor_id: profile.id,
    type: "salida",
    recorded_at: salidaAt.toISOString(),
    gps_lat: null,
    gps_lng: null,
    gps_accuracy: null,
    observations: "Salida marcada manualmente desde Reportes.",
    org_id: profile.org_id,
  });

  if (insertError) {
    console.error("closeAttendanceManually insert error:", insertError);
    return {
      error: insertError.message
        ? `No se pudo marcar la salida: ${insertError.message}`
        : "No se pudo marcar la salida.",
    };
  }

  revalidatePath("/reportes");
  return { success: true };
}
