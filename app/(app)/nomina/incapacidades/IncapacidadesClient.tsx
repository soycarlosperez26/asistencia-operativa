"use client";

import { useEffect, useState, useTransition } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import type { Worker } from "@/lib/types";
import { formatLongDate } from "@/lib/timezone";
import { WorkerFilterField } from "@/app/(app)/reportes/WorkerFilterField";
import { createIncapacidad, deleteIncapacidad, type ActionState } from "./actions";

const initialState: ActionState = {};

export interface IncapacidadRowData {
  id: string;
  workerName: string;
  documentId: string;
  startDate: string;
  endDate: string;
  note: string | null;
  fileUrl: string | null;
  fileName: string | null;
}

export function IncapacidadesClient({
  workerOptions,
  rows,
  fixedWorker,
}: {
  workerOptions: Pick<Worker, "id" | "full_name" | "document_id">[];
  rows: IncapacidadRowData[];
  /** Cuando se usa desde el modal inline de un trabajador ya conocido — oculta el buscador y fija el trabajador en el formulario. */
  fixedWorker?: Pick<Worker, "id" | "full_name" | "document_id">;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(createIncapacidad, initialState);
  const [formKey, setFormKey] = useState(0);
  const [prevState, setPrevState] = useState(state);
  const [pendingDelete, startTransition] = useTransition();
  const [deleteError, setDeleteError] = useState("");

  if (state !== prevState) {
    setPrevState(state);
    if (state.success) setFormKey((key) => key + 1);
  }

  useEffect(() => {
    if (state.success) router.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.success]);

  function handleDelete(id: string) {
    setDeleteError("");
    startTransition(async () => {
      const result = await deleteIncapacidad(id);
      if (result.error) {
        setDeleteError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Reportar incapacidad</h2>
        <form key={formKey} action={formAction} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {fixedWorker ? (
              <div>
                <label className="mb-1 block text-sm font-medium text-neutral-700">
                  Trabajador
                </label>
                <input type="hidden" name="worker" value={fixedWorker.id} />
                <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-sm text-neutral-700">
                  {fixedWorker.full_name} ({fixedWorker.document_id})
                </p>
              </div>
            ) : (
              <WorkerFilterField workers={workerOptions} />
            )}
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Fecha desde
              </label>
              <input
                type="date"
                name="start_date"
                required
                className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Fecha hasta
              </label>
              <input
                type="date"
                name="end_date"
                required
                className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Evidencia (PDF o foto, opcional)
              </label>
              <input
                type="file"
                name="file"
                accept="application/pdf,image/*"
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">Nota</label>
            <textarea
              name="note"
              rows={2}
              placeholder="EPS, diagnóstico, número de certificado..."
              className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />
          </div>

          {state.error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
          )}
          {state.success && (
            <p className="rounded-lg bg-brand-light px-3 py-2 text-sm text-brand-dark">
              Incapacidad reportada.
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-brand-dark px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand disabled:opacity-60"
          >
            {pending ? "Guardando..." : "Reportar incapacidad"}
          </button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Incapacidades reportadas</h2>
        {deleteError && (
          <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{deleteError}</p>
        )}
        {rows.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No hay incapacidades reportadas para este filtro.
          </p>
        ) : (
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-xs font-semibold uppercase text-neutral-500">
                <th className="py-2 pr-3">Trabajador</th>
                <th className="py-2 pr-3">Desde</th>
                <th className="py-2 pr-3">Hasta</th>
                <th className="py-2 pr-3">Nota</th>
                <th className="py-2 pr-3">Evidencia</th>
                <th className="py-2 pr-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-neutral-100">
                  <td className="py-2 pr-3 font-medium text-neutral-900">
                    {row.workerName} ({row.documentId})
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">{formatLongDate(row.startDate)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{formatLongDate(row.endDate)}</td>
                  <td className="py-2 pr-3 text-neutral-600">{row.note ?? "—"}</td>
                  <td className="py-2 pr-3">
                    {row.fileUrl ? (
                      <a
                        href={row.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-brand-dark hover:underline"
                      >
                        Ver evidencia
                      </a>
                    ) : (
                      <span className="text-neutral-400">Sin adjunto</span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      disabled={pendingDelete}
                      onClick={() => handleDelete(row.id)}
                      className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
