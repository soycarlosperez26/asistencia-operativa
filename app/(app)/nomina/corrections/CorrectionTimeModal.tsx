"use client";

import { useEffect, useState } from "react";
import type { HoursCompensationSummary } from "@/lib/payroll";
import { CorrectionsClient, type CorrectionRowData } from "./CorrectionsClient";
import { getWorkerCorrectionRows } from "./getWorkerRows";

const EMPTY_COMPENSATION: HoursCompensationSummary = {
  deficitHours: 0,
  extraHoursBeforeCompensation: 0,
  compensatedHours: 0,
  extraHoursAfterCompensation: 0,
};

export function CorrectionTimeModal({
  workerId,
  workerName,
  from,
  to,
  onClose,
}: {
  workerId: string;
  workerName: string;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<CorrectionRowData[] | null>(null);
  const [compensationSummary, setCompensationSummary] =
    useState<HoursCompensationSummary>(EMPTY_COMPENSATION);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getWorkerCorrectionRows(workerId, from, to).then((result) => {
      if (cancelled) return;
      if (result.error) {
        setError(result.error);
        setRows([]);
        return;
      }
      setRows(result.rows);
      setCompensationSummary(result.compensationSummary);
    });
    return () => {
      cancelled = true;
    };
  }, [workerId, from, to]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="flex h-[92vh] w-[97vw] max-w-[1800px] flex-col rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex shrink-0 items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Corrección de tiempos</h2>
            <p className="text-xs text-neutral-500">
              {workerName} · {from} a {to}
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
          ) : (
            <CorrectionsClient
              workerId={workerId}
              workerLabel={workerName}
              rows={rows}
              compensationSummary={compensationSummary}
            />
          )}
        </div>
      </div>
    </div>
  );
}
