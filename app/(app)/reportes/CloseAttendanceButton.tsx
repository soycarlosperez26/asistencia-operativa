"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { closeAttendanceManually } from "./actions";

export function CloseAttendanceButton({
  entradaId,
  workerName,
  date,
  defaultExitTime,
}: {
  entradaId: string;
  workerName: string;
  /** Fecha (yyyy-mm-dd) de la entrada, solo para mostrar en el modal. */
  date: string;
  /** Hora de salida resuelta para este trabajador/día ("HH:MM") — puede venir vacía si no se pudo resolver un horario. */
  defaultExitTime: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [exitTime, setExitTime] = useState(defaultExitTime || "17:00");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function handleOpen() {
    setExitTime(defaultExitTime || "17:00");
    setError("");
    setOpen(true);
  }

  function handleSave() {
    setError("");
    startTransition(async () => {
      const result = await closeAttendanceManually(entradaId, exitTime);
      if (result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="rounded-lg border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
      >
        Marcar salida
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-neutral-900">Marcar salida manual</h2>
            <p className="mt-1 text-sm text-neutral-500">
              {workerName} · {date}
            </p>

            <div className="mt-4">
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Hora de salida
              </label>
              <input
                type="time"
                value={exitTime}
                onChange={(e) => setExitTime(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand"
              />
              <p className="mt-1 text-xs text-neutral-400">
                Por defecto, la hora de salida que le corresponde a este trabajador ese día.
              </p>
            </div>

            {error && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => setOpen(false)}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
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
          </div>
        </div>
      )}
    </>
  );
}
