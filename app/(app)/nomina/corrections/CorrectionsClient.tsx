"use client";

import { useState, useTransition } from "react";
import type { PayrollCorrectionPaymentMode } from "@/lib/types";
import { upsertPayrollCorrection, deletePayrollCorrection } from "./actions";

export interface CorrectionRowData {
  date: string;
  projectName: string;
  hoursWorked: number | null;
  /** Festivo real (sin overrides) — referencia para decidir si forzar festivo. */
  isHoliday: boolean;
  correctionId: string | null;
  hoursOverride: number | null;
  paymentMode: PayrollCorrectionPaymentMode;
  flatRatePerHour: number | null;
  festivoOverride: boolean | null;
  discountAmount: number;
  note: string;
}

interface RowState {
  correctionId: string | null;
  hoursOverride: string;
  paymentMode: PayrollCorrectionPaymentMode;
  flatRatePerHour: string;
  festivoOverride: "" | "true" | "false";
  discountAmount: string;
  note: string;
}

function toRowState(row: CorrectionRowData): RowState {
  return {
    correctionId: row.correctionId,
    hoursOverride: row.hoursOverride != null ? String(row.hoursOverride) : "",
    paymentMode: row.paymentMode,
    flatRatePerHour: row.flatRatePerHour != null ? String(row.flatRatePerHour) : "",
    festivoOverride: row.festivoOverride == null ? "" : row.festivoOverride ? "true" : "false",
    discountAmount: row.discountAmount ? String(row.discountAmount) : "",
    note: row.note,
  };
}

const PAYMENT_MODE_LABELS: Record<PayrollCorrectionPaymentMode, string> = {
  auto: "Automático",
  flat_rate: "Valor fijo por hora",
  sin_extras: "Sin horas extra",
};

const inputClass =
  "w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand disabled:bg-neutral-100 disabled:text-neutral-400";

export function CorrectionsClient({
  workerId,
  workerLabel,
  rows,
}: {
  workerId: string;
  workerLabel: string;
  rows: CorrectionRowData[];
}) {
  const [state, setState] = useState<Record<string, RowState>>(() =>
    Object.fromEntries(rows.map((row) => [row.date, toRowState(row)]))
  );
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();

  function updateRow(date: string, patch: Partial<RowState>) {
    setState((prev) => ({ ...prev, [date]: { ...prev[date], ...patch } }));
  }

  function save(date: string) {
    const row = state[date];
    setMessages((prev) => ({ ...prev, [date]: "" }));
    startTransition(async () => {
      const result = await upsertPayrollCorrection({
        workerId,
        correctionDate: date,
        hoursOverride: row.hoursOverride.trim() ? Number(row.hoursOverride) : null,
        paymentMode: row.paymentMode,
        flatRatePerHour: row.flatRatePerHour.trim() ? Number(row.flatRatePerHour) : null,
        festivoOverride: row.festivoOverride === "" ? null : row.festivoOverride === "true",
        discountAmount: row.discountAmount.trim() ? Number(row.discountAmount) : 0,
        note: row.note,
      });
      setMessages((prev) => ({ ...prev, [date]: result.error ?? "Guardado." }));
    });
  }

  function remove(date: string) {
    const row = state[date];
    if (!row.correctionId) return;
    const correctionId = row.correctionId;
    startTransition(async () => {
      const result = await deletePayrollCorrection(correctionId);
      if (result.error) {
        setMessages((prev) => ({ ...prev, [date]: result.error! }));
        return;
      }
      updateRow(date, {
        correctionId: null,
        hoursOverride: "",
        paymentMode: "auto",
        flatRatePerHour: "",
        festivoOverride: "",
        discountAmount: "",
        note: "",
      });
      setMessages((prev) => ({ ...prev, [date]: "Corrección eliminada." }));
    });
  }

  if (rows.length === 0) {
    return (
      <p className="rounded-2xl bg-white p-5 text-sm text-neutral-500 shadow-sm">
        {workerLabel} no tiene jornadas completas en el rango seleccionado.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="mb-4 text-lg font-bold text-neutral-900">{workerLabel}</h2>
      <table className="w-full min-w-[960px] text-left text-sm">
        <thead>
          <tr className="border-b border-neutral-200 text-xs font-semibold uppercase text-neutral-500">
            <th className="py-2 pr-3">Fecha</th>
            <th className="py-2 pr-3">Proyecto</th>
            <th className="py-2 pr-3">Horas reales</th>
            <th className="py-2 pr-3">Festivo real</th>
            <th className="py-2 pr-3">Horas (override)</th>
            <th className="py-2 pr-3">Modo de pago</th>
            <th className="py-2 pr-3">Valor/hora</th>
            <th className="py-2 pr-3">Festivo forzado</th>
            <th className="py-2 pr-3">Descuento</th>
            <th className="py-2 pr-3">Nota</th>
            <th className="py-2 pr-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowState = state[row.date];
            return (
              <tr key={row.date} className="border-b border-neutral-100 align-top">
                <td className="py-2 pr-3 font-medium text-neutral-900">{row.date}</td>
                <td className="py-2 pr-3">{row.projectName}</td>
                <td className="py-2 pr-3">{row.hoursWorked ?? "—"}</td>
                <td className="py-2 pr-3">{row.isHoliday ? "Sí" : "No"}</td>
                <td className="py-2 pr-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rowState.hoursOverride}
                    onChange={(e) => updateRow(row.date, { hoursOverride: e.target.value })}
                    className={`${inputClass} w-24`}
                  />
                </td>
                <td className="py-2 pr-3">
                  <select
                    value={rowState.paymentMode}
                    onChange={(e) => {
                      const paymentMode = e.target.value as PayrollCorrectionPaymentMode;
                      // "Valor fijo por hora" nunca clasifica en HED/HEN/HFD/etc.
                      // (ver lib/payroll.ts), así que festivo forzado no tendría
                      // ningún efecto ahí — se limpia para no sugerir que sí.
                      updateRow(row.date, {
                        paymentMode,
                        festivoOverride: paymentMode === "flat_rate" ? "" : rowState.festivoOverride,
                      });
                    }}
                    className={inputClass}
                  >
                    {Object.entries(PAYMENT_MODE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2 pr-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={rowState.paymentMode !== "flat_rate"}
                    value={rowState.flatRatePerHour}
                    onChange={(e) => updateRow(row.date, { flatRatePerHour: e.target.value })}
                    className={`${inputClass} w-28`}
                  />
                </td>
                <td className="py-2 pr-3">
                  <select
                    value={rowState.festivoOverride}
                    disabled={rowState.paymentMode === "flat_rate"}
                    title={
                      rowState.paymentMode === "flat_rate"
                        ? "No aplica: \"Valor fijo por hora\" no pasa por la clasificación de festivo/ordinario."
                        : undefined
                    }
                    onChange={(e) =>
                      updateRow(row.date, {
                        festivoOverride: e.target.value as "" | "true" | "false",
                      })
                    }
                    className={inputClass}
                  >
                    <option value="">Automático</option>
                    <option value="true">Sí es festivo</option>
                    <option value="false">No es festivo</option>
                  </select>
                </td>
                <td className="py-2 pr-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rowState.discountAmount}
                    onChange={(e) => updateRow(row.date, { discountAmount: e.target.value })}
                    className={`${inputClass} w-28`}
                  />
                </td>
                <td className="py-2 pr-3">
                  <input
                    type="text"
                    value={rowState.note}
                    onChange={(e) => updateRow(row.date, { note: e.target.value })}
                    placeholder="Motivo del acuerdo"
                    className={`${inputClass} w-40`}
                  />
                </td>
                <td className="py-2 pr-3">
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => save(row.date)}
                      className="rounded-lg bg-brand-dark px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand disabled:opacity-50"
                    >
                      Guardar
                    </button>
                    {rowState.correctionId && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => remove(row.date)}
                        className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                      >
                        Quitar
                      </button>
                    )}
                    {messages[row.date] && (
                      <p className="text-xs text-neutral-500">{messages[row.date]}</p>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
