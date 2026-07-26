"use client";

import { useState, useTransition } from "react";
import { upsertDayIncapacidad } from "../incapacidades/dayActions";

export type NoteSavedPayload =
  | { kind: "correction"; note: string }
  | { kind: "incapacidad"; id: string; note: string; fileUrl: string | null; fileName: string | null };

export function DayNoteModal({
  workerId,
  date,
  isIncapacidad,
  locked,
  initialNote,
  initialFileUrl,
  initialFileName,
  onClose,
  onSaved,
}: {
  workerId: string;
  date: string;
  /** true si este día está marcado como incapacidad — la nota se guarda en worker_incapacidades en vez de en la corrección. */
  isIncapacidad: boolean;
  /** true si la incapacidad de este día es parte de un rango de varios días — no editable desde acá. */
  locked: boolean;
  initialNote: string;
  initialFileUrl: string | null;
  initialFileName: string | null;
  onClose: () => void;
  onSaved: (payload: NoteSavedPayload) => void;
}) {
  const [note, setNote] = useState(initialNote);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function handleSave() {
    setError("");
    if (!isIncapacidad) {
      onSaved({ kind: "correction", note });
      return;
    }
    startTransition(async () => {
      const result = await upsertDayIncapacidad({ workerId, date, note, file });
      if (result.error || !result.id) {
        setError(result.error ?? "No se pudo guardar la incapacidad.");
        return;
      }
      onSaved({
        kind: "incapacidad",
        id: result.id,
        note,
        fileUrl: result.fileUrl ?? initialFileUrl,
        fileName: result.fileName ?? initialFileName,
      });
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">
              {isIncapacidad ? "Nota y evidencia de incapacidad" : "Nota"}
            </h2>
            <p className="text-xs text-neutral-500">{date}</p>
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
            {note && <p className="mb-3 text-sm text-neutral-700">{note}</p>}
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
              placeholder={
                isIncapacidad ? "EPS, diagnóstico, número de certificado..." : "Motivo de la corrección..."
              }
              className="mb-4 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />

            {isIncapacidad && (
              <div className="mb-4">
                <label className="mb-1 block text-sm font-medium text-neutral-700">
                  Evidencia (PDF o foto)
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
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
                />
              </div>
            )}

            {error && (
              <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
            )}

            <div className="flex justify-end gap-2">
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
