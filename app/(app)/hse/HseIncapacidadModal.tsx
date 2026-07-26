"use client";

import { useState, useTransition } from "react";
import { formatLongDate } from "@/lib/timezone";
import { upsertDayIncapacidad, removeDayIncapacidad } from "../nomina/incapacidades/dayActions";

export function HseIncapacidadModal({
  workerId,
  date,
  locked,
  initialNote,
  initialFileUrl,
  initialFileName,
  hasExisting,
  onClose,
  onSaved,
  onRemoved,
}: {
  workerId: string;
  date: string;
  /** true si la incapacidad de este día es parte de un rango de varios días — no editable desde acá. */
  locked: boolean;
  initialNote: string;
  initialFileUrl: string | null;
  initialFileName: string | null;
  hasExisting: boolean;
  onClose: () => void;
  onSaved: (payload: { id: string; note: string; fileUrl: string | null; fileName: string | null }) => void;
  onRemoved: () => void;
}) {
  const [note, setNote] = useState(initialNote);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function handleSave() {
    setError("");
    startTransition(async () => {
      const result = await upsertDayIncapacidad({ workerId, date, note, file });
      if (result.error || !result.id) {
        setError(result.error ?? "No se pudo guardar la incapacidad.");
        return;
      }
      onSaved({
        id: result.id,
        note,
        fileUrl: result.fileUrl ?? initialFileUrl,
        fileName: result.fileName ?? initialFileName,
      });
    });
  }

  function handleRemove() {
    setError("");
    startTransition(async () => {
      const result = await removeDayIncapacidad(workerId, date);
      if (result.error) {
        setError(result.error);
        return;
      }
      onRemoved();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Reportar incapacidad</h2>
            <p className="text-xs text-neutral-500">{formatLongDate(date)}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Cerrar
          </button>
        </div>

        {locked ? (
          <>
            <p className="mb-4 rounded-lg bg-yellow-50 px-3 py-2 text-sm text-yellow-800">
              Este día es parte de un rango de incapacidad de varios días — gestionalo desde{" "}
              <a href="/nomina/incapacidades" className="font-semibold underline">
                Incapacidades
              </a>
              .
            </p>
            {initialNote && <p className="mb-3 text-sm text-neutral-700">{initialNote}</p>}
            {initialFileUrl && (
              <a
                href={initialFileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium text-brand-dark hover:underline"
              >
                {initialFileName ?? "Ver evidencia"}
              </a>
            )}
          </>
        ) : (
          <>
            <label className="mb-1 block text-sm font-medium text-neutral-700">Nota</label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={4}
              placeholder="EPS, diagnóstico, número de certificado..."
              className="mb-4 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />

            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Evidencia (imagen o PDF)
            </label>
            {initialFileUrl && !file && (
              <p className="mb-2 text-xs text-neutral-500">
                Actual:{" "}
                <a
                  href={initialFileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-brand-dark hover:underline"
                >
                  {initialFileName ?? "ver archivo"}
                </a>
              </p>
            )}
            <input
              type="file"
              accept="application/pdf,image/*"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mb-4 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />

            {error && (
              <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
            )}

            <div className="flex justify-end gap-2">
              {hasExisting && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={handleRemove}
                  className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                >
                  Quitar
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={handleSave}
                className="rounded-lg bg-brand-dark px-4 py-2 text-sm font-semibold text-white hover:bg-brand disabled:opacity-60"
              >
                {pending ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
