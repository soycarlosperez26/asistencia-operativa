"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { OrganizationStatus } from "@/lib/types";

export interface ActionState {
  error?: string;
  success?: boolean;
}

async function requirePlatformAdmin() {
  const profile = await getCurrentProfile();
  if (!profile || !profile.is_platform_admin) return null;
  return profile;
}

async function setOrganizationStatus(
  orgId: string,
  status: OrganizationStatus
): Promise<ActionState> {
  const profile = await requirePlatformAdmin();
  if (!profile) {
    return { error: "No tienes permisos para revisar negocios." };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("organizations")
    .update({
      status,
      approved_at: status === "approved" ? new Date().toISOString() : null,
      approved_by: status === "approved" ? profile.id : null,
    })
    .eq("id", orgId);

  if (error) {
    return { error: "No se pudo actualizar el negocio." };
  }

  revalidatePath("/plataforma");
  return { success: true };
}

export async function approveOrganization(orgId: string): Promise<ActionState> {
  return setOrganizationStatus(orgId, "approved");
}

export async function rejectOrganization(orgId: string): Promise<ActionState> {
  return setOrganizationStatus(orgId, "rejected");
}
