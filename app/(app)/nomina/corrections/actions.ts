"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { PayrollCorrectionPaymentMode } from "@/lib/types";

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

export interface PayrollCorrectionInput {
  workerId: string;
  /** "YYYY-MM-DD" */
  correctionDate: string;
  hoursOverride: number | null;
  paymentMode: PayrollCorrectionPaymentMode;
  flatRatePerHour: number | null;
  festivoOverride: boolean | null;
  discountAmount: number;
  excludeFromCompensation: boolean;
  note: string;
}

const PAYMENT_MODES: PayrollCorrectionPaymentMode[] = ["auto", "flat_rate", "sin_extras"];

export async function upsertPayrollCorrection(
  input: PayrollCorrectionInput
): Promise<ActionState> {
  const profile = await requireAdmin();
  if (!profile) {
    return { error: "No tienes permisos para editar correcciones de nómina." };
  }

  if (!input.workerId) {
    return { error: "Selecciona un trabajador." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.correctionDate)) {
    return { error: "La fecha no es válida." };
  }
  if (!PAYMENT_MODES.includes(input.paymentMode)) {
    return { error: "El modo de pago no es válido." };
  }
  if (
    input.paymentMode === "flat_rate" &&
    (input.flatRatePerHour == null || !Number.isFinite(input.flatRatePerHour) || input.flatRatePerHour < 0)
  ) {
    return { error: "Ingresa un valor por hora válido para el modo \"Valor fijo por hora\"." };
  }
  if (input.hoursOverride != null && (!Number.isFinite(input.hoursOverride) || input.hoursOverride < 0)) {
    return { error: "Las horas corregidas no pueden ser negativas." };
  }
  if (!Number.isFinite(input.discountAmount) || input.discountAmount < 0) {
    return { error: "El descuento no puede ser negativo." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("payroll_corrections").upsert(
    {
      worker_id: input.workerId,
      correction_date: input.correctionDate,
      hours_override: input.hoursOverride,
      payment_mode: input.paymentMode,
      flat_rate_per_hour: input.paymentMode === "flat_rate" ? input.flatRatePerHour : null,
      // "flat_rate" nunca pasa por classifySession (ver lib/payroll.ts), así
      // que festivo_override no tendría ningún efecto — se descarta acá para
      // que el dato guardado no sugiera un comportamiento que no ocurre.
      festivo_override: input.paymentMode === "flat_rate" ? null : input.festivoOverride,
      discount_amount: input.discountAmount,
      exclude_from_compensation: input.excludeFromCompensation,
      note: input.note.trim() || null,
      created_by: profile.id,
      org_id: profile.org_id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "worker_id,correction_date" }
  );

  if (error) {
    console.error("upsertPayrollCorrection error:", error);
    return {
      error: error.message
        ? `No se pudo guardar la corrección: ${error.message}`
        : "No se pudo guardar la corrección.",
    };
  }

  revalidatePath("/nomina");
  revalidatePath("/nomina/corrections");
  return { success: true };
}

export async function deletePayrollCorrection(id: string): Promise<ActionState> {
  if (!(await requireAdmin())) {
    return { error: "No tienes permisos para editar correcciones de nómina." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("payroll_corrections").delete().eq("id", id);

  if (error) {
    console.error("deletePayrollCorrection error:", error);
    return { error: "No se pudo quitar la corrección." };
  }

  revalidatePath("/nomina");
  revalidatePath("/nomina/corrections");
  return { success: true };
}
