import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Organization } from "@/lib/types";
import { PlataformaClient, type OrganizationRow } from "./PlataformaClient";

export default async function PlataformaPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (!profile.is_platform_admin) redirect("/asistencia");

  const admin = createAdminClient();

  const [{ data: organizations }, { data: authUsers }] = await Promise.all([
    admin
      .from("organizations")
      .select("id, name, icon_path, status, owner_id, created_at, approved_at, approved_by")
      .order("created_at", { ascending: false }),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name, org_id");

  const userById = new Map((authUsers?.users ?? []).map((u) => [u.id, u]));
  const ownerNameByOrg = new Map(
    (profiles ?? []).map((p) => [p.org_id as string, p.full_name as string])
  );

  const rows: OrganizationRow[] = ((organizations as Organization[]) ?? []).map((org) => ({
    id: org.id,
    name: org.name,
    status: org.status,
    created_at: org.created_at,
    ownerEmail: (org.owner_id && userById.get(org.owner_id)?.email) || "—",
    ownerName: ownerNameByOrg.get(org.id) || "—",
  }));

  const pendingCount = rows.filter((r) => r.status === "pending").length;

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">Panel de plataforma</h1>
          <p className="text-sm text-neutral-500">
            {pendingCount > 0
              ? `${pendingCount} negocio${pendingCount === 1 ? "" : "s"} esperando aprobación.`
              : "Todos los negocios están revisados."}
          </p>
        </div>
        <Link
          href="/asistencia"
          className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
        >
          Volver a la app
        </Link>
      </div>

      <PlataformaClient organizations={rows} />
    </main>
  );
}
