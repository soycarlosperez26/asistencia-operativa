"use client";

import { useActionState } from "react";
import Link from "next/link";
import { registerBusiness, type RegisterState } from "./actions";
import { Logo } from "@/components/Logo";

const initialState: RegisterState = {};

export default function RegistroPage() {
  const [state, formAction, pending] = useActionState(registerBusiness, initialState);

  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm text-center">
        <Logo className="mx-auto mb-4 h-24 w-24 object-contain" />
        <h1 className="text-2xl font-bold text-neutral-900">Registra tu negocio</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Crea tu cuenta en LaborTime. Un administrador revisa y aprueba cada
          negocio nuevo antes de habilitar el acceso.
        </p>
      </div>

      <div className="mt-8 w-full max-w-sm rounded-2xl bg-white p-6 shadow-sm">
        <form action={formAction} className="space-y-4">
          <div>
            <label
              htmlFor="business_name"
              className="mb-1 block text-sm font-medium text-neutral-700"
            >
              Nombre del negocio
            </label>
            <input
              id="business_name"
              name="business_name"
              type="text"
              required
              placeholder="Mi Empresa S.A.S."
              className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />
          </div>

          <div>
            <label
              htmlFor="full_name"
              className="mb-1 block text-sm font-medium text-neutral-700"
            >
              Tu nombre
            </label>
            <input
              id="full_name"
              name="full_name"
              type="text"
              required
              placeholder="Nombre y apellido"
              className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />
          </div>

          <div>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-neutral-700">
              Correo Electrónico
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="nombre@empresa.com"
              className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1 block text-sm font-medium text-neutral-700"
            >
              Contraseña
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 outline-none focus:border-brand focus:ring-1 focus:ring-brand"
            />
            <p className="mt-1 text-xs text-neutral-400">Mínimo 8 caracteres.</p>
          </div>

          {state.error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {state.error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-lg bg-brand-dark py-2.5 text-sm font-semibold text-white transition hover:bg-brand disabled:opacity-60"
          >
            {pending ? "Registrando..." : "Registrar negocio"}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-neutral-500">
          ¿Ya tienes cuenta?{" "}
          <Link href="/login" className="font-medium text-brand-dark hover:underline">
            Inicia sesión
          </Link>
        </p>
      </div>
    </main>
  );
}
