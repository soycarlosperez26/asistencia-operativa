"use client";

import { useState, useTransition } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faStickyNote, faPaperclip } from "@fortawesome/free-solid-svg-icons";
import type { PayrollCorrectionPaymentMode } from "@/lib/types";
import type { HoursCompensationSummary } from "@/lib/payroll";
import { formatReportTime } from "@/lib/reports";
import { formatLongDate } from "@/lib/timezone";
import { upsertPayrollCorrection, deletePayrollCorrection } from "./actions";
import { upsertDayIncapacidad, removeDayIncapacidad } from "../incapacidades/dayActions";
import { DayNoteModal, type NoteSavedPayload } from "./DayNoteModal";

export interface CorrectionRowData {
  date: string;
  projectName: string;
  /** Marcación real de entrada (ISO) — null solo para los días de descanso pagado sintéticos que agrega `getWorkerTimeDetailRows` (domingo/festivo sin marcación real). */
  entradaAt: string | null;
  /** Marcación real de salida (ISO) — null si el trabajador nunca marcó salida ese día. */
  salidaAt: string | null;
  /** Horas efectivas que se pagan ese día (ya refleja `hoursOverride`/`sin_extras` si hay corrección). */
  hoursWorked: number;
  /** Jornada ordinaria (horas) de este día — categoría de turno u horario de proyecto, o el umbral global (ver lib/shiftCategories.ts). Umbral usado para el déficit/excedente de compensación. */
  ordinaryHours: number;
  /** Valor de la hora ordinaria de este trabajador — constante, mismo valor en todas las filas. */
  hourlyRate: number;
  /** Básico diario prorrateado (salario / 30) — no depende de las horas trabajadas. */
  basico: number;
  /** Valor de las horas extra/recargos del día (o del ajuste manual en modo "flat_rate"). */
  extras: number;
  /** `basico` + `extras` + transporte + almuerzo del día (ya refleja la corrección guardada), sin descontar `discountAmount`. */
  dailyValue: number;
  /** Festivo real (sin overrides) — referencia para decidir si forzar festivo. */
  isHoliday: boolean;
  correctionId: string | null;
  hoursOverride: number | null;
  paymentMode: PayrollCorrectionPaymentMode;
  flatRatePerHour: number | null;
  festivoOverride: boolean | null;
  discountAmount: number;
  /** Si `true`, este día no entra a la bolsa de compensación de horas del período (ver lib/payroll.ts, computeHoursCompensation). */
  excludeFromCompensation: boolean;
  note: string;
  /** Id del registro de incapacidad que cubre esta fecha (si hay uno), sea de un día o de un rango. */
  incapacidadId: string | null;
  /** true si el registro de incapacidad es de un solo día (start = end = esta fecha) — solo esos se pueden editar/quitar desde acá. */
  incapacidadIsSingleDay: boolean;
  incapacidadNote: string;
  incapacidadFileUrl: string | null;
  incapacidadFileName: string | null;
}

interface RowState {
  correctionId: string | null;
  hoursOverride: string;
  paymentMode: PayrollCorrectionPaymentMode;
  flatRatePerHour: string;
  festivoOverride: "" | "true" | "false";
  discountAmount: string;
  excludeFromCompensation: boolean;
  note: string;
}

interface IncapacidadState {
  id: string | null;
  isSingleDay: boolean;
  note: string;
  fileUrl: string | null;
  fileName: string | null;
}

function toRowState(row: CorrectionRowData): RowState {
  return {
    correctionId: row.correctionId,
    hoursOverride: row.hoursOverride != null ? String(row.hoursOverride) : "",
    paymentMode: row.paymentMode,
    flatRatePerHour: row.flatRatePerHour != null ? String(row.flatRatePerHour) : "",
    festivoOverride: row.festivoOverride == null ? "" : row.festivoOverride ? "true" : "false",
    discountAmount: row.discountAmount ? String(row.discountAmount) : "",
    excludeFromCompensation: row.excludeFromCompensation,
    note: row.note,
  };
}

function toIncapacidadState(row: CorrectionRowData): IncapacidadState {
  return {
    id: row.incapacidadId,
    isSingleDay: row.incapacidadIsSingleDay,
    note: row.incapacidadNote,
    fileUrl: row.incapacidadFileUrl,
    fileName: row.incapacidadFileName,
  };
}

const PAYMENT_MODE_LABELS: Record<PayrollCorrectionPaymentMode, string> = {
  auto: "Automático",
  flat_rate: "Valor fijo por hora",
  sin_extras: "Sin horas extra",
};

const inputClass =
  "w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand disabled:bg-neutral-100 disabled:text-neutral-400";

function currency(value: number): string {
  return value.toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  });
}

function formatTime(iso: string | null): string {
  return iso ? formatReportTime(iso) : "Sin marcar";
}

export function CorrectionsClient({
  workerId,
  workerLabel,
  rows,
  compensationSummary,
}: {
  workerId: string;
  workerLabel: string;
  rows: CorrectionRowData[];
  compensationSummary: HoursCompensationSummary;
}) {
  const [state, setState] = useState<Record<string, RowState>>(() =>
    Object.fromEntries(rows.map((row) => [row.date, toRowState(row)]))
  );
  const [incapacidad, setIncapacidad] = useState<Record<string, IncapacidadState>>(() =>
    Object.fromEntries(rows.map((row) => [row.date, toIncapacidadState(row)]))
  );
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const [incapacidadPendingDate, setIncapacidadPendingDate] = useState<string | null>(null);
  const [noteModalDate, setNoteModalDate] = useState<string | null>(null);

  function updateRow(date: string, patch: Partial<RowState>) {
    setState((prev) => ({ ...prev, [date]: { ...prev[date], ...patch } }));
  }

  function save(date: string, overrides?: Partial<RowState>) {
    const row = overrides ? { ...state[date], ...overrides } : state[date];
    if (overrides) setState((prev) => ({ ...prev, [date]: row }));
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
        excludeFromCompensation: row.excludeFromCompensation,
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
        excludeFromCompensation: false,
        note: "",
      });
      setMessages((prev) => ({ ...prev, [date]: "Corrección eliminada." }));
    });
  }

  function toggleIncapacidad(date: string, checked: boolean) {
    const current = incapacidad[date];
    setIncapacidadPendingDate(date);
    if (checked) {
      startTransition(async () => {
        const result = await upsertDayIncapacidad({ workerId, date, note: current.note, file: null });
        if (result.error) {
          setMessages((prev) => ({ ...prev, [date]: result.error! }));
        } else {
          setIncapacidad((prev) => ({
            ...prev,
            [date]: {
              id: result.id ?? null,
              isSingleDay: true,
              note: current.note,
              fileUrl: result.fileUrl ?? null,
              fileName: result.fileName ?? null,
            },
          }));
        }
        setIncapacidadPendingDate(null);
      });
    } else {
      if (!current.isSingleDay) {
        setIncapacidadPendingDate(null);
        return;
      }
      startTransition(async () => {
        const result = await removeDayIncapacidad(workerId, date);
        if (result.error) {
          setMessages((prev) => ({ ...prev, [date]: result.error! }));
        } else {
          setIncapacidad((prev) => ({
            ...prev,
            [date]: { id: null, isSingleDay: false, note: "", fileUrl: null, fileName: null },
          }));
        }
        setIncapacidadPendingDate(null);
      });
    }
  }

  function handleNoteSaved(date: string, payload: NoteSavedPayload) {
    if (payload.kind === "correction") {
      save(date, { note: payload.note });
    } else {
      setIncapacidad((prev) => ({
        ...prev,
        [date]: {
          id: payload.id,
          isSingleDay: true,
          note: payload.note,
          fileUrl: payload.fileUrl,
          fileName: payload.fileName,
        },
      }));
    }
    setNoteModalDate(null);
  }

  if (rows.length === 0) {
    return (
      <p className="rounded-2xl bg-white p-5 text-sm text-neutral-500 shadow-sm">
        {workerLabel} no tiene jornadas registradas en el rango seleccionado.
      </p>
    );
  }

  const activeNoteDate = noteModalDate;
  const activeIncapacidad = activeNoteDate ? incapacidad[activeNoteDate] : null;
  const activeRowState = activeNoteDate ? state[activeNoteDate] : null;
  const activeLocked = !!activeIncapacidad?.id && !activeIncapacidad.isSingleDay;

  return (
    <div className="overflow-x-auto rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="mb-1 text-lg font-bold text-neutral-900">{workerLabel}</h2>
      <p className="mb-4 text-xs text-neutral-500">
        Entrada, salida y valor del día son de referencia — se recalculan al guardar una corrección.
      </p>

      {(compensationSummary.deficitHours > 0 || compensationSummary.compensatedHours > 0) && (
        <div className="mb-4 grid grid-cols-2 gap-3 rounded-xl bg-neutral-50 p-4 text-xs text-neutral-700 sm:grid-cols-4">
          <div>
            <p className="text-neutral-400">Horas faltantes (período)</p>
            <p className="text-sm font-semibold text-neutral-900">
              {compensationSummary.deficitHours.toFixed(2)} h
            </p>
          </div>
          <div>
            <p className="text-neutral-400">Horas extra antes de compensar</p>
            <p className="text-sm font-semibold text-neutral-900">
              {compensationSummary.extraHoursBeforeCompensation.toFixed(2)} h
            </p>
          </div>
          <div>
            <p className="text-neutral-400">Horas compensadas</p>
            <p className="text-sm font-semibold text-neutral-900">
              {compensationSummary.compensatedHours.toFixed(2)} h
            </p>
          </div>
          <div>
            <p className="text-neutral-400">Horas extra netas</p>
            <p className="text-sm font-semibold text-neutral-900">
              {compensationSummary.extraHoursAfterCompensation.toFixed(2)} h
            </p>
          </div>
        </div>
      )}

      <table className="w-full min-w-[1500px] text-left text-sm">
        <thead>
          <tr className="border-b border-neutral-200 text-xs font-semibold uppercase text-neutral-500">
            <th className="py-2 pr-3">Fecha</th>
            <th className="py-2 pr-3">Entrada</th>
            <th className="py-2 pr-3">Salida</th>
            <th className="py-2 pr-3" title="Ya descuenta el almuerzo del tramo marcado.">
              Horas trabajadas
            </th>
            <th
              className="py-2 pr-3"
              title='Solo se aplica a las horas que superan la jornada ordinaria ("Extras" abajo) — el básico es una tarifa diaria fija, no horas × costo.'
            >
              Costo hora
            </th>
            <th className="py-2 pr-3">Valor día</th>
            <th className="py-2 pr-3">Festivo real</th>
            <th
              className="py-2 pr-3"
              title="Diferencia entre horas trabajadas y jornada ordinaria del día — positivo se puede compensar con otro día, negativo se puede cubrir con el excedente de otro."
            >
              Compensación
            </th>
            <th className="py-2 pr-3">Horas (override)</th>
            <th className="py-2 pr-3">Modo de pago</th>
            <th className="py-2 pr-3">Valor/hora</th>
            <th className="py-2 pr-3">Festivo forzado</th>
            <th className="py-2 pr-3">Descuento</th>
            <th className="py-2 pr-3">Incapacidad</th>
            <th className="py-2 pr-3">Nota</th>
            <th className="py-2 pr-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowState = state[row.date];
            const incapState = incapacidad[row.date];
            const incapLocked = !!incapState.id && !incapState.isSingleDay;
            const hasNote = incapState.id ? !!(incapState.note || incapState.fileUrl) : !!rowState.note;
            return (
              <tr key={row.date} className="border-b border-neutral-100 align-top">
                <td className="py-2 pr-3 font-medium text-neutral-900 whitespace-nowrap">
                  {formatLongDate(row.date)}
                </td>
                <td className="py-2 pr-3 text-neutral-600">{formatTime(row.entradaAt)}</td>
                <td className="py-2 pr-3 text-neutral-600">{formatTime(row.salidaAt)}</td>
                <td className="py-2 pr-3 text-neutral-600">{row.hoursWorked.toFixed(2)}</td>
                <td className="py-2 pr-3 text-neutral-600">{currency(row.hourlyRate)}</td>
                <td className="py-2 pr-3">
                  <p className="font-medium text-neutral-900">{currency(row.dailyValue)}</p>
                  <p className="whitespace-nowrap text-xs text-neutral-400">
                    Básico {currency(row.basico)} + Extras {currency(row.extras)}
                  </p>
                </td>
                <td className="py-2 pr-3 text-neutral-600">{row.isHoliday ? "Sí" : "No"}</td>
                <td className="py-2 pr-3">
                  {(() => {
                    const effectiveFestivo = rowState.festivoOverride === ""
                      ? row.isHoliday
                      : rowState.festivoOverride === "true";
                    if (rowState.paymentMode === "flat_rate" || effectiveFestivo) {
                      return <span className="text-neutral-400">—</span>;
                    }
                    const delta = row.hoursWorked - row.ordinaryHours;
                    const label =
                      delta === 0
                        ? "Sin diferencia"
                        : delta > 0
                          ? `+${delta.toFixed(2)} h extra`
                          : `${delta.toFixed(2)} h falta`;
                    return (
                      <div className="space-y-1">
                        <p className={delta > 0 ? "text-orange-600" : delta < 0 ? "text-red-600" : "text-neutral-500"}>
                          {label}
                        </p>
                        <label className="flex items-center gap-1.5 text-xs text-neutral-500">
                          <input
                            type="checkbox"
                            checked={rowState.excludeFromCompensation}
                            onChange={(e) =>
                              updateRow(row.date, { excludeFromCompensation: e.target.checked })
                            }
                            className="h-3.5 w-3.5 rounded border-neutral-300 text-brand focus:ring-brand"
                          />
                          Excluir
                        </label>
                      </div>
                    );
                  })()}
                </td>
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
                    type="checkbox"
                    checked={!!incapState.id}
                    disabled={incapacidadPendingDate === row.date || incapLocked}
                    title={
                      incapLocked
                        ? "Este día es parte de un rango de incapacidad de varios días — gestionalo desde Incapacidades."
                        : undefined
                    }
                    onChange={(e) => toggleIncapacidad(row.date, e.target.checked)}
                    className="h-4 w-4 rounded border-neutral-300 text-brand focus:ring-brand disabled:opacity-50"
                  />
                </td>
                <td className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => setNoteModalDate(row.date)}
                    className="flex items-center gap-1.5 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                  >
                    <FontAwesomeIcon icon={faStickyNote} className="h-3.5 w-3.5" />
                    {hasNote ? "Ver nota" : "Agregar nota"}
                    {incapState.fileUrl && (
                      <FontAwesomeIcon icon={faPaperclip} className="h-3 w-3 text-neutral-400" />
                    )}
                  </button>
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

      {activeNoteDate && activeIncapacidad && activeRowState && (
        <DayNoteModal
          workerId={workerId}
          date={activeNoteDate}
          isIncapacidad={!!activeIncapacidad.id}
          locked={activeLocked}
          initialNote={activeIncapacidad.id ? activeIncapacidad.note : activeRowState.note}
          initialFileUrl={activeIncapacidad.fileUrl}
          initialFileName={activeIncapacidad.fileName}
          onClose={() => setNoteModalDate(null)}
          onSaved={(payload) => handleNoteSaved(activeNoteDate, payload)}
        />
      )}
    </div>
  );
}
