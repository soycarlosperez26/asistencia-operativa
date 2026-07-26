"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatReportTime } from "@/lib/reports";
import { formatLongDate } from "@/lib/timezone";
import type { CorrectionRowData } from "../nomina/corrections/CorrectionsClient";
import { HseIncapacidadModal } from "./HseIncapacidadModal";

function formatTime(iso: string | null): string {
  return iso ? formatReportTime(iso) : "Sin marcar";
}

interface IncapacidadState {
  id: string | null;
  isSingleDay: boolean;
  note: string;
  fileUrl: string | null;
  fileName: string | null;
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

export function HseWorkerClient({
  workerId,
  workerLabel,
  rows,
}: {
  workerId: string;
  workerLabel: string;
  rows: CorrectionRowData[];
}) {
  const router = useRouter();
  const [incapacidad, setIncapacidad] = useState<Record<string, IncapacidadState>>(() =>
    Object.fromEntries(rows.map((row) => [row.date, toIncapacidadState(row)]))
  );
  const [modalDate, setModalDate] = useState<string | null>(null);

  if (rows.length === 0) {
    return (
      <p className="rounded-2xl bg-white p-5 text-sm text-neutral-500 shadow-sm">
        {workerLabel} no tiene jornadas registradas en el rango seleccionado.
      </p>
    );
  }

  const activeIncapacidad = modalDate ? incapacidad[modalDate] : null;
  const activeLocked = !!activeIncapacidad?.id && !activeIncapacidad.isSingleDay;

  return (
    <div className="overflow-x-auto rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="mb-1 text-lg font-bold text-neutral-900">{workerLabel}</h2>
      <p className="mb-4 text-xs text-neutral-500">
        Días trabajados en el rango seleccionado — reporta la incapacidad directamente sobre el
        día correspondiente.
      </p>

      <table className="w-full min-w-[900px] text-left text-sm">
        <thead>
          <tr className="border-b border-neutral-200 text-xs font-semibold uppercase text-neutral-500">
            <th className="py-2 pr-3">Fecha</th>
            <th className="py-2 pr-3">Proyecto</th>
            <th className="py-2 pr-3">Hora ingreso</th>
            <th className="py-2 pr-3">Hora salida</th>
            <th className="py-2 pr-3">Tiempo total</th>
            <th className="py-2 pr-3">Incapacidad</th>
            <th className="py-2 pr-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const incapState = incapacidad[row.date];
            return (
              <tr key={row.date} className="border-b border-neutral-100 align-top">
                <td className="whitespace-nowrap py-2 pr-3 font-medium text-neutral-900">
                  {formatLongDate(row.date)}
                </td>
                <td className="py-2 pr-3 text-neutral-600">{row.projectName}</td>
                <td className="py-2 pr-3 text-neutral-600">{formatTime(row.entradaAt)}</td>
                <td className="py-2 pr-3 text-neutral-600">{formatTime(row.salidaAt)}</td>
                <td className="py-2 pr-3 text-neutral-600">{row.hoursWorked.toFixed(2)} h</td>
                <td className="py-2 pr-3">
                  {incapState.id ? (
                    <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">
                      Reportada{incapState.fileUrl ? " · con evidencia" : ""}
                    </span>
                  ) : (
                    <span className="text-xs text-neutral-400">—</span>
                  )}
                </td>
                <td className="py-2 pr-3">
                  <button
                    type="button"
                    onClick={() => setModalDate(row.date)}
                    className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                  >
                    {incapState.id ? "Editar incapacidad" : "Reportar incapacidad"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {modalDate && activeIncapacidad && (
        <HseIncapacidadModal
          workerId={workerId}
          date={modalDate}
          locked={activeLocked}
          initialNote={activeIncapacidad.note}
          initialFileUrl={activeIncapacidad.fileUrl}
          initialFileName={activeIncapacidad.fileName}
          hasExisting={!!activeIncapacidad.id}
          onClose={() => setModalDate(null)}
          onSaved={(payload) => {
            setIncapacidad((prev) => ({
              ...prev,
              [modalDate]: {
                id: payload.id,
                isSingleDay: true,
                note: payload.note,
                fileUrl: payload.fileUrl,
                fileName: payload.fileName,
              },
            }));
            setModalDate(null);
            router.refresh();
          }}
          onRemoved={() => {
            setIncapacidad((prev) => ({
              ...prev,
              [modalDate]: { id: null, isSingleDay: false, note: "", fileUrl: null, fileName: null },
            }));
            setModalDate(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
