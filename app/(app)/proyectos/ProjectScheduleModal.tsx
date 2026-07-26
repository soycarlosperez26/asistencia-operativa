"use client";

import { useActionState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Project, ProjectSchedule } from "@/lib/types";
import { upsertProjectSchedule, clearProjectSchedule, type ActionState } from "./scheduleActions";

const initialState: ActionState = {};

function timeValue(value: string | null | undefined): string {
  return value ? value.slice(0, 5) : "";
}

const inputClass =
  "w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-1 focus:ring-brand";

export function ProjectScheduleModal({
  project,
  schedule,
  onClose,
}: {
  project: Project;
  schedule: ProjectSchedule | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(upsertProjectSchedule, initialState);
  const [clearing, startClearing] = useTransition();

  function handleClear() {
    if (!window.confirm(`¿Quitar el horario propio de "${project.name}"? Volverá a usar la categoría de turno o el horario global.`)) {
      return;
    }
    startClearing(async () => {
      await clearProjectSchedule(project.id);
      router.refresh();
      onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Horario propio — {project.name}</h2>
            <p className="text-xs text-neutral-500">
              Si se guarda un horario acá, gana siempre sobre la categoría de turno del
              trabajador y sobre el horario global de Parámetros para cualquier marcación en
              este proyecto.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Cerrar
          </button>
        </div>

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="projectId" value={project.id} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Entrada (lunes a viernes)
              </label>
              <input
                name="weekday_start"
                type="time"
                required
                defaultValue={timeValue(schedule?.weekday_start)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Salida (lunes a viernes)
              </label>
              <input
                name="weekday_end"
                type="time"
                required
                defaultValue={timeValue(schedule?.weekday_end)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Almuerzo — inicio
              </label>
              <input
                name="weekday_lunch_start"
                type="time"
                defaultValue={timeValue(schedule?.weekday_lunch_start)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Almuerzo — fin
              </label>
              <input
                name="weekday_lunch_end"
                type="time"
                defaultValue={timeValue(schedule?.weekday_lunch_end)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Entrada sábado
              </label>
              <input
                name="saturday_start"
                type="time"
                defaultValue={timeValue(schedule?.saturday_start)}
                className={inputClass}
              />
              <p className="mt-1 text-xs text-neutral-400">Vacío = no trabaja los sábados con este horario.</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-neutral-700">
                Salida sábado
              </label>
              <input
                name="saturday_end"
                type="time"
                defaultValue={timeValue(schedule?.saturday_end)}
                className={inputClass}
              />
            </div>
          </div>

          {state.error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
          )}
          {state.success && (
            <p className="rounded-lg bg-brand-light px-3 py-2 text-sm text-brand-dark">Horario guardado.</p>
          )}

          <div className="flex items-center justify-between gap-3">
            {schedule ? (
              <button
                type="button"
                disabled={clearing}
                onClick={handleClear}
                className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
              >
                {clearing ? "Quitando..." : "Quitar horario"}
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-brand-dark px-4 py-2 text-sm font-semibold text-white hover:bg-brand disabled:opacity-60"
            >
              {pending ? "Guardando..." : "Guardar horario"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
