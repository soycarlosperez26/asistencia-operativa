"use client";

import { useActionState } from "react";
import { Logo } from "@/components/Logo";
import { updateOrganizationName, uploadOrganizationIcon, type SettingsState } from "./actions";

const initialState: SettingsState = {};

export function SettingsForms({
  orgName,
  orgIconUrl,
}: {
  orgName: string;
  orgIconUrl: string | null;
}) {
  const [nameState, nameAction, namePending] = useActionState(
    updateOrganizationName,
    initialState
  );
  const [iconState, iconAction, iconPending] = useActionState(
    uploadOrganizationIcon,
    initialState
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-lg font-bold text-neutral-900">Ícono del negocio</h2>
        <p className="mb-4 text-sm text-neutral-500">
          Se muestra en el menú y el encabezado de la app. PNG, JPG, WEBP o SVG — máximo 2 MB.
        </p>

        <div className="flex items-center gap-4">
          <Logo
            src={orgIconUrl}
            alt={orgName}
            className="h-16 w-16 shrink-0 rounded-lg border border-neutral-200 object-contain p-1"
          />

          <form action={iconAction} className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="file"
              name="icon"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              required
              className="flex-1 text-sm text-neutral-600 file:mr-3 file:rounded-lg file:border-0 file:bg-neutral-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-neutral-700 hover:file:bg-neutral-200"
            />
            <button
              type="submit"
              disabled={iconPending}
              className="rounded-lg bg-brand-dark px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand disabled:opacity-60"
            >
              {iconPending ? "Subiendo..." : "Subir ícono"}
            </button>
          </form>
        </div>

        {iconState.error && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {iconState.error}
          </p>
        )}
        {iconState.success && (
          <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
            Ícono actualizado.
          </p>
        )}
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-lg font-bold text-neutral-900">Nombre del negocio</h2>
        <p className="mb-4 text-sm text-neutral-500">
          Se muestra en el menú, el encabezado y para tu equipo dentro de la app.
        </p>

        <form action={nameAction} className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="text"
            name="name"
            defaultValue={orgName}
            required
            className="flex-1 rounded-lg border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 outline-none focus:border-brand focus:ring-1 focus:ring-brand"
          />
          <button
            type="submit"
            disabled={namePending}
            className="rounded-lg bg-brand-dark px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand disabled:opacity-60"
          >
            {namePending ? "Guardando..." : "Guardar"}
          </button>
        </form>

        {nameState.error && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {nameState.error}
          </p>
        )}
        {nameState.success && (
          <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
            Nombre actualizado.
          </p>
        )}
      </div>
    </div>
  );
}
