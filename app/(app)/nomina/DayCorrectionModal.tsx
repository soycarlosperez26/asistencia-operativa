"use client";

import { useState, useTransition } from "react";
import type { PayrollCorrectionPaymentMode } from "@/lib/types";
import { formatReportTime } from "@/lib/reports";
import { formatLongDate } from "@/lib/timezone";
import type { CorrectionRowData } from "./corrections/CorrectionsClient";
import { upsertPayrollCorrection, deletePayrollCorrection } from "./corrections/actions";

const PAYMENT_MODE_LABELS: Record<PayrollCorrectionPaymentMode, string> = {
  auto: "Automático",
  flat_rate: "Valor fijo por hora",
  sin_extras: "Sin horas extra",
};

const inputClass =
  "w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand disabled:bg-neutral-100 disabled:text-neutral-400";

function formatTime(iso: string | null): string {
  return iso ? formatReportTime(iso) : "Sin marcar";
}

/**
 * Editor de un solo día, abierto desde una celda de la tabla de detalle de
 * tiempos (`WorkerTimeDetailModal`). Reutiliza el mismo mecanismo de
 * corrección de nómina que ya existe en `corrections/CorrectionsClient.tsx`
 * (hours_override / payment_mode / etc.) en vez de editar la marcación real
 * — así el ajuste queda auditable igual que el resto de correcciones.
 */
export function DayCorrectionModal({
  workerId,
  row,
  onClose,
  onSaved,
}: {
  workerId: string;
  row: CorrectionRowData;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [hoursOverride, setHoursOverride] = useState(
    row.hoursOverride != null ? String(row.hoursOverride) : ""
  );
  const [paymentMode, setPaymentMode] = useState<PayrollCorrectionPaymentMode>(row.paymentMode);
  const [flatRatePerHour, setFlatRatePerHour] = useState(
    row.flatRatePerHour != null ? String(row.flatRatePerHour) : ""
  );
  const [festivoOverride, setFestivoOverride] = useState<"" | "true" | "false">(
    row.festivoOverride == null ? "" : row.festivoOverride ? "true" : "false"
  );
  const [discountAmount, setDiscountAmount] = useState(
    row.discountAmount ? String(row.discountAmount) : ""
  );
  const [excludeFromCompensation, setExcludeFromCompensation] = useState(
    row.excludeFromCompensation
  );
  const [note, setNote] = useState(row.note);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");

  function save() {
    setMessage("");
    startTransition(async () => {
      const result = await upsertPayrollCorrection({
        workerId,
        correctionDate: row.date,
        hoursOverride: hoursOverride.trim() ? Number(hoursOverride) : null,
        paymentMode,
        flatRatePerHour: flatRatePerHour.trim() ? Number(flatRatePerHour) : null,
        festivoOverride: festivoOverride === "" ? null : festivoOverride === "true",
        discountAmount: discountAmount.trim() ? Number(discountAmount) : 0,
        excludeFromCompensation,
        note,
      });
      if (result.error) {
        setMessage(result.error);
        return;
      }
      onSaved();
    });
  }

  function remove() {
    if (!row.correctionId) return;
    setMessage("");
    startTransition(async () => {
      const result = await deletePayrollCorrection(row.correctionId!);
      if (result.error) {
        setMessage(result.error);
        return;
      }
      onSaved();
    });
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Corregir día</h2>
            <p className="text-xs text-neutral-500">{formatLongDate(row.date)}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Cerrar
          </button>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-3 rounded-xl bg-neutral-50 p-3 text-xs text-neutral-600">
          <div>
            <p className="text-neutral-400">Entrada real</p>
            <p className="font-medium text-neutral-900">{formatTime(row.entradaAt)}</p>
          </div>
          <div>
            <p className="text-neutral-400">Salida real</p>
            <p className="font-medium text-neutral-900">{formatTime(row.salidaAt)}</p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Horas (override)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={hoursOverride}
              onChange={(e) => setHoursOverride(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Modo de pago
            </label>
            <select
              value={paymentMode}
              onChange={(e) => {
                const mode = e.target.value as PayrollCorrectionPaymentMode;
                setPaymentMode(mode);
                if (mode === "flat_rate") setFestivoOverride("");
              }}
              className={inputClass}
            >
              {Object.entries(PAYMENT_MODE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Valor/hora (solo modo &quot;Valor fijo por hora&quot;)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              disabled={paymentMode !== "flat_rate"}
              value={flatRatePerHour}
              onChange={(e) => setFlatRatePerHour(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Festivo forzado
            </label>
            <select
              value={festivoOverride}
              disabled={paymentMode === "flat_rate"}
              onChange={(e) => setFestivoOverride(e.target.value as "" | "true" | "false")}
              className={inputClass}
            >
              <option value="">Automático ({row.isHoliday ? "Sí es festivo" : "No es festivo"})</option>
              <option value="true">Sí es festivo</option>
              <option value="false">No es festivo</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">Descuento</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              className={inputClass}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-neutral-700">
            <input
              type="checkbox"
              checked={excludeFromCompensation}
              onChange={(e) => setExcludeFromCompensation(e.target.checked)}
              className="h-4 w-4 rounded border-neutral-300 text-brand focus:ring-brand"
            />
            Excluir de la compensación de horas del período
          </label>
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">Nota</label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={`${inputClass} resize-none`}
            />
          </div>
        </div>

        {message && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>
        )}

        <div className="mt-4 flex gap-2">
          {row.correctionId && (
            <button
              type="button"
              disabled={pending}
              onClick={remove}
              className="flex-1 rounded-lg border border-neutral-300 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
            >
              Quitar
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={save}
            className="flex-1 rounded-lg bg-brand-dark py-2 text-sm font-semibold text-white hover:bg-brand disabled:opacity-60"
          >
            {pending ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
