import { redirect } from "next/navigation";
import { getCurrentProfile, getCurrentOrganization, organizationIconUrl } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { SettingsForms } from "./SettingsForms";

export default async function AjustesPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "admin") redirect("/asistencia");

  const organization = await getCurrentOrganization();
  if (!organization) redirect("/asistencia");

  const supabase = await createClient();
  const orgIconUrl = organizationIconUrl(supabase, organization.icon_path);

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-neutral-900">Ajustes del negocio</h1>
        <p className="text-sm text-neutral-500">
          Personaliza cómo se ve {organization.name} dentro de LaborTime.
        </p>
      </div>

      <SettingsForms orgName={organization.name} orgIconUrl={orgIconUrl} />
    </div>
  );
}
