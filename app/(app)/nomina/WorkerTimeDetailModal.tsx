"use client";

import { useEffect, useState } from "react";
import { formatReportTime } from "@/lib/reports";
import { formatLongDate } from "@/lib/timezone";
import { getWorkerTimeDetailRows, type WorkerTimeDetailRow } from "./getWorkerTimeDetailRows";
import { DayCorrectionModal } from "./DayCorrectionModal";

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

/** Días de calendario entre `from` y `to` (ambos "YYYY-MM-DD"), inclusive. */
function rangeDayCount(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  return Math.round((end - start) / 86_400_000) + 1;
}

const editableCellClass =
  "cursor-pointer whitespace-nowrap px-3 py-2 text-center hover:bg-brand-light/60";
const restDayCellClass = "whitespace-nowrap bg-neutral-50 px-3 py-2 text-center text-neutral-400";

export function WorkerTimeDetailModal({
  workerId,
  workerName,
  documentId,
  from,
  to,
  onClose,
}: {
  workerId: string;
  workerName: string;
  documentId: string;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<WorkerTimeDetailRow[] | null>(null);
  const [error, setError] = useState("");
  const [editingDate, setEditingDate] = useState<string | null>(null);

  function load() {
    let cancelled = false;
    getWorkerTimeDetailRows(workerId, from, to).then((result) => {
      if (cancelled) return;
      if (result.error) {
        setError(result.error);
        setRows([]);
        return;
      }
      setRows(result.rows);
    });
    return () => {
      cancelled = true;
    };
  }

  useEffect(load, [workerId, from, to]);

  const rangeDays = rangeDayCount(from, to);
  const totalHours = rows?.reduce((sum, r) => sum + r.hoursWorked, 0) ?? 0;
  const totalValue = rows?.reduce((sum, r) => sum + r.dailyValue, 0) ?? 0;
  const hourlyRate = rows && rows.length > 0 ? rows[0].hourlyRate : 0;
  const editingRow = editingDate ? rows?.find((r) => r.date === editingDate) ?? null : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="flex h-[92vh] w-[97vw] max-w-[1800px] flex-col rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex shrink-0 items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Detalle de tiempos</h2>
            <p className="text-xs text-neutral-500">
              {workerName} · Doc: {documentId} · {formatLongDate(from)} a {formatLongDate(to)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Cerrar
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && (
            <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
          )}

          {rows === null ? (
            <p className="text-sm text-neutral-500">Cargando días del período...</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-neutral-500">
              {workerName} no tiene jornadas registradas en el rango seleccionado.
            </p>
          ) : (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 rounded-xl bg-neutral-50 p-4 text-xs text-neutral-700 sm:grid-cols-4">
                <div>
                  <p className="text-neutral-400">Días laborados</p>
                  <p className="text-sm font-semibold text-neutral-900">
                    {rows.length}/{rangeDays}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-400">Valor hora</p>
                  <p className="text-sm font-semibold text-neutral-900">{currency(hourlyRate)}</p>
                </div>
                <div>
                  <p className="text-neutral-400">Total horas</p>
                  <p className="text-sm font-semibold text-neutral-900">
                    {totalHours.toFixed(2)} h
                  </p>
                </div>
                <div>
                  <p className="text-neutral-400">Total</p>
                  <p className="text-sm font-semibold text-neutral-900">{currency(totalValue)}</p>
                </div>
              </div>

              <p className="mb-2 text-xs text-neutral-400">
                Haz clic en cualquier valor de un día para corregirlo. Los domingos/festivos
                pagados sin marcación (fondo gris) no tienen jornada real que corregir.
              </p>

              <div className="overflow-x-auto rounded-2xl border border-neutral-200">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold uppercase text-neutral-500">
                      <th className="sticky left-0 bg-neutral-50 px-3 py-2">Concepto</th>
                      {rows.map((row) => (
                        <th key={row.date} className="whitespace-nowrap px-3 py-2 text-center">
                          {formatLongDate(row.date)}
                          {row.isPaidRestDay && (
                            <span className="mt-0.5 block font-normal normal-case text-neutral-400">
                              Descanso pagado
                            </span>
                          )}
                        </th>
                      ))}
                      <th className="whitespace-nowrap px-3 py-2 text-center">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-neutral-100">
                      <td className="sticky left-0 bg-white px-3 py-2 font-medium text-neutral-700">
                        Hora ingreso
                      </td>
                      {rows.map((row) =>
                        row.isPaidRestDay ? (
                          <td key={row.date} className={restDayCellClass}>
                            —
                          </td>
                        ) : (
                          <td
                            key={row.date}
                            onClick={() => setEditingDate(row.date)}
                            className={editableCellClass}
                          >
                            {formatTime(row.entradaAt)}
                          </td>
                        )
                      )}
                      <td className="px-3 py-2 text-center text-neutral-400">—</td>
                    </tr>
                    <tr className="border-b border-neutral-100">
                      <td className="sticky left-0 bg-white px-3 py-2 font-medium text-neutral-700">
                        Hora salida
                      </td>
                      {rows.map((row) =>
                        row.isPaidRestDay ? (
                          <td key={row.date} className={restDayCellClass}>
                            —
                          </td>
                        ) : (
                          <td
                            key={row.date}
                            onClick={() => setEditingDate(row.date)}
                            className={editableCellClass}
                          >
                            {formatTime(row.salidaAt)}
                          </td>
                        )
                      )}
                      <td className="px-3 py-2 text-center text-neutral-400">—</td>
                    </tr>
                    <tr className="border-b border-neutral-100">
                      <td className="sticky left-0 bg-white px-3 py-2 font-medium text-neutral-700">
                        Tiempo total
                      </td>
                      {rows.map((row) =>
                        row.isPaidRestDay ? (
                          <td key={row.date} className={restDayCellClass}>
                            {row.hoursWorked.toFixed(2)} h
                          </td>
                        ) : (
                          <td
                            key={row.date}
                            onClick={() => setEditingDate(row.date)}
                            className={editableCellClass}
                          >
                            {row.hoursWorked.toFixed(2)} h
                          </td>
                        )
                      )}
                      <td className="px-3 py-2 text-center font-semibold text-neutral-900">
                        {totalHours.toFixed(2)} h
                      </td>
                    </tr>
                    <tr className="hidden">
                      <td className="sticky left-0 bg-white px-3 py-2 font-medium text-neutral-700">
                        Valor día
                      </td>
                      {rows.map((row) =>
                        row.isPaidRestDay ? (
                          <td key={row.date} className={restDayCellClass}>
                            {currency(row.dailyValue)}
                          </td>
                        ) : (
                          <td
                            key={row.date}
                            onClick={() => setEditingDate(row.date)}
                            className={editableCellClass}
                          >
                            {currency(row.dailyValue)}
                          </td>
                        )
                      )}
                      <td className="px-3 py-2 text-center font-semibold text-neutral-900">
                        {currency(totalValue)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {editingRow && !editingRow.isPaidRestDay && (
        <DayCorrectionModal
          workerId={workerId}
          row={editingRow}
          onClose={() => setEditingDate(null)}
          onSaved={() => {
            setEditingDate(null);
            setRows(null);
            load();
          }}
        />
      )}
    </div>
  );
}
