"use client";

import { useState, useTransition } from "react";
import { approveOrganization, rejectOrganization } from "./actions";
import type { OrganizationStatus } from "@/lib/types";

export interface OrganizationRow {
  id: string;
  name: string;
  status: OrganizationStatus;
  created_at: string;
  ownerEmail: string;
  ownerName: string;
}

function statusBadge(status: OrganizationStatus) {
  const styles: Record<OrganizationStatus, string> = {
    pending: "bg-amber-100 text-amber-700",
    approved: "bg-green-100 text-green-700",
    rejected: "bg-red-100 text-red-700",
  };
  const labels: Record<OrganizationStatus, string> = {
    pending: "Pendiente",
    approved: "Aprobado",
    rejected: "Rechazado",
  };
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

function OrgRow({ org }: { org: OrganizationRow }) {
  const [status, setStatus] = useState(org.status);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handle(action: (id: string) => Promise<{ error?: string; success?: boolean }>, next: OrganizationStatus) {
    setError(null);
    startTransition(async () => {
      const result = await action(org.id);
      if (result.error) {
        setError(result.error);
      } else {
        setStatus(next);
      }
    });
  }

  return (
    <tr className="border-b border-neutral-100 last:border-0">
      <td className="px-3 py-3">
        <p className="font-medium text-neutral-900">{org.name}</p>
        <p className="text-xs text-neutral-500">
          {org.ownerName} · {org.ownerEmail}
        </p>
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      </td>
      <td className="px-3 py-3 text-neutral-600">
        {new Date(org.created_at).toLocaleDateString("es-CO")}
      </td>
      <td className="px-3 py-3">{statusBadge(status)}</td>
      <td className="px-3 py-3 text-right">
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={pending || status === "approved"}
            onClick={() => handle(approveOrganization, "approved")}
            className="rounded-lg bg-brand-dark px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand disabled:opacity-40"
          >
            Aprobar
          </button>
          <button
            type="button"
            disabled={pending || status === "rejected"}
            onClick={() => handle(rejectOrganization, "rejected")}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 disabled:opacity-40"
          >
            Rechazar
          </button>
        </div>
      </td>
    </tr>
  );
}

export function PlataformaClient({ organizations }: { organizations: OrganizationRow[] }) {
  if (organizations.length === 0) {
    return (
      <p className="rounded-2xl bg-white p-6 text-center text-sm text-neutral-500 shadow-sm">
        No hay negocios registrados todavía.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="bg-brand-dark text-xs uppercase text-white">
            <th className="px-3 py-2">Negocio</th>
            <th className="px-3 py-2">Registrado</th>
            <th className="px-3 py-2">Estado</th>
            <th className="px-3 py-2 text-right">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {organizations.map((org) => (
            <OrgRow key={org.id} org={org} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
