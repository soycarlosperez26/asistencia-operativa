"use client";

import { useEffect, useState } from "react";
import { IncapacidadesClient, type IncapacidadRowData } from "./IncapacidadesClient";
import { getWorkerIncapacidadRows } from "./getWorkerRows";

export function IncapacidadModal({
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
  const [rows, setRows] = useState<IncapacidadRowData[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getWorkerIncapacidadRows(workerId, from, to).then((result) => {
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
  }, [workerId, from, to]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Incapacidades</h2>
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

        {error && (
          <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}

        {rows === null ? (
          <p className="text-sm text-neutral-500">Cargando incapacidades del período...</p>
        ) : (
          <IncapacidadesClient
            workerOptions={[]}
            rows={rows}
            fixedWorker={{ id: workerId, full_name: workerName, document_id: documentId }}
          />
        )}
      </div>
    </div>
  );
}
