"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { LegalParameters, Worker } from "@/lib/types";
import { DEFAULT_LEGAL_PARAMETER_VALUES } from "@/lib/legalParameters";
import { paidRestDaysInRange } from "@/lib/colombianHolidays";
import { computeDayPayroll } from "@/lib/payroll";
import { getWorkerCorrectionRows } from "./corrections/getWorkerRows";
import type { CorrectionRowData } from "./corrections/CorrectionsClient";

export type WorkerTimeDetailRow = CorrectionRowData & {
  /**
   * true si esta fila es un domingo/festivo que el motor de nómina paga
   * automáticamente sin marcación real (ver `paidRestDaysInRange` en
   * lib/colombianHolidays.ts, aplicado en `buildPayrollReport`). No tiene
   * sesión real detrás, así que no es corregible desde acá — solo se
   * muestra para que "días laborados" y el total cuadren con Control de
   * Nóminas.
   */
  isPaidRestDay: boolean;
};

export interface WorkerTimeDetailResult {
  rows: WorkerTimeDetailRow[];
  error?: string;
}

/**
 * Extiende `getWorkerCorrectionRows` (días con marcación real) agregando los
 * domingos/lunes festivos que se pagan solos, sin marcación. Sin esto, "días
 * laborados" en esta tabla no coincidía con el total que muestra Control de
 * Nóminas para el mismo trabajador y rango (ver lib/payroll.ts, donde
 * `daysByWorker` suma sesiones reales + `paidRestDaysInRange`).
 */
export async function getWorkerTimeDetailRows(
  workerId: string,
  from: string,
  to: string
): Promise<WorkerTimeDetailResult> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") {
    return { rows: [], error: "No tienes permisos para ver el detalle de nómina." };
  }

  const base = await getWorkerCorrectionRows(workerId, from, to);
  if (base.error) return { rows: [], error: base.error };

  const realRows: WorkerTimeDetailRow[] = base.rows.map((row) => ({
    ...row,
    isPaidRestDay: false,
  }));

  // Misma regla que buildPayrollReport: un trabajador sin ningún día real
  // trabajado en el período no cobra días de descanso pagado tampoco.
  if (realRows.length === 0) {
    return { rows: realRows };
  }

  const supabase = await createClient();
  const payrollYear = Number(to.slice(0, 4));

  const [{ data: workerRow }, { data: legalParamsRow }, { data: incapacidadRows }] =
    await Promise.all([
      supabase.from("workers").select("monthly_salary").eq("id", workerId).maybeSingle(),
      supabase.from("legal_parameters").select("*").eq("year", payrollYear).maybeSingle(),
      supabase
        .from("worker_incapacidades")
        .select("start_date, end_date")
        .eq("worker_id", workerId)
        .lte("start_date", to)
        .gte("end_date", from),
    ]);

  const salary = (workerRow as Pick<Worker, "monthly_salary"> | null)?.monthly_salary ?? 0;
  const legalParams: LegalParameters =
    (legalParamsRow as LegalParameters | null) ?? {
      ...DEFAULT_LEGAL_PARAMETER_VALUES,
      id: "default",
      year: payrollYear,
      created_at: "",
      updated_at: "",
    };
  const incapacidadRanges = (incapacidadRows as { start_date: string; end_date: string }[]) ?? [];

  const existingDates = new Set(realRows.map((row) => row.date));

  const restDayRows: WorkerTimeDetailRow[] = [];
  for (const day of paidRestDaysInRange(from, to)) {
    if (existingDates.has(day)) continue;
    // Un día dentro de un rango de incapacidad se paga como incapacidad, no
    // como descanso — mismo criterio de exclusión que buildPayrollReport.
    if (incapacidadRanges.some((r) => r.start_date <= day && r.end_date >= day)) continue;

    const { hoursWorked, hourlyRate, basico, extras, dailyValue } = computeDayPayroll(
      `${day}T05:00:00.000Z`,
      null,
      0,
      [],
      salary,
      legalParams,
      undefined
    );

    restDayRows.push({
      date: day,
      projectName: "",
      entradaAt: null,
      salidaAt: null,
      hoursWorked,
      ordinaryHours: 0,
      hourlyRate,
      basico,
      extras,
      dailyValue,
      isHoliday: true,
      correctionId: null,
      hoursOverride: null,
      paymentMode: "auto",
      flatRatePerHour: null,
      festivoOverride: null,
      discountAmount: 0,
      excludeFromCompensation: false,
      note: "",
      incapacidadId: null,
      incapacidadIsSingleDay: false,
      incapacidadNote: "",
      incapacidadFileUrl: null,
      incapacidadFileName: null,
      isPaidRestDay: true,
    });
  }

  const rows = [...realRows, ...restDayRows].sort((a, b) => a.date.localeCompare(b.date));

  return { rows };
}
