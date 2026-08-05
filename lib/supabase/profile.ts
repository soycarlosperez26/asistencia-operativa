import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Organization, Profile } from "@/lib/types";

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, role, created_at, org_id, is_platform_admin")
    .eq("id", user.id)
    .single<Profile>();

  return profile ?? null;
});

/** Negocio del usuario autenticado — null si no hay sesión o no tiene perfil. */
export const getCurrentOrganization = cache(async (): Promise<Organization | null> => {
  const profile = await getCurrentProfile();
  if (!profile) return null;

  const supabase = await createClient();
  const { data: organization } = await supabase
    .from("organizations")
    .select("id, name, icon_path, status, owner_id, created_at, approved_at, approved_by")
    .eq("id", profile.org_id)
    .single<Organization>();

  return organization ?? null;
});

/** URL pública del ícono de un negocio (bucket "org-icons"), o null si no tiene. */
export function organizationIconUrl(
  supabase: Awaited<ReturnType<typeof createClient>>,
  iconPath: string | null
): string | null {
  if (!iconPath) return null;
  const { data } = supabase.storage.from("org-icons").getPublicUrl(iconPath);
  return data.publicUrl;
}
