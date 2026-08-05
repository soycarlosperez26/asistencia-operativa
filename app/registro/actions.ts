"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PLATFORM_ADMIN_EMAIL } from "@/lib/config";
import { sendNewOrganizationEmail } from "@/lib/email";

export interface RegisterState {
  error?: string;
}

export async function registerBusiness(
  _prevState: RegisterState,
  formData: FormData
): Promise<RegisterState> {
  const businessName = String(formData.get("business_name") ?? "").trim();
  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!businessName || !fullName || !email) {
    return { error: "Completa el nombre del negocio, tu nombre y tu correo." };
  }
  if (password.length < 8) {
    return { error: "La contraseña debe tener al menos 8 caracteres." };
  }

  const admin = createAdminClient();
  // El correo del dueño de la plataforma queda auto-aprobado y como
  // is_platform_admin — así no hay que tocar SQL a mano para entrar a
  // /plataforma (ver lib/config.ts, PLATFORM_ADMIN_EMAIL).
  const isPlatformAdmin = email.toLowerCase() === PLATFORM_ADMIN_EMAIL;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createError || !created.user) {
    const message =
      createError?.message === "A user with this email address has already been registered"
        ? "Ya existe una cuenta con ese correo."
        : createError?.message ?? "No se pudo crear la cuenta.";
    return { error: message };
  }

  const { data: organization, error: orgError } = await admin
    .from("organizations")
    .insert({
      name: businessName,
      status: isPlatformAdmin ? "approved" : "pending",
      owner_id: created.user.id,
      approved_at: isPlatformAdmin ? new Date().toISOString() : null,
    })
    .select("id")
    .single();

  if (orgError || !organization) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: "No se pudo registrar el negocio. Intenta de nuevo." };
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: created.user.id,
    full_name: fullName,
    role: "admin",
    org_id: organization.id,
    is_platform_admin: isPlatformAdmin,
  });

  if (profileError) {
    await admin.from("organizations").delete().eq("id", organization.id);
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: "No se pudo completar el registro. Intenta de nuevo." };
  }

  if (!isPlatformAdmin) {
    await sendNewOrganizationEmail({
      businessName,
      ownerName: fullName,
      ownerEmail: email,
    });
  }

  // Deja la sesión iniciada — el layout de /(app) se encarga de mostrar la
  // pantalla de "cuenta en revisión" mientras el negocio esté pendiente.
  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
  if (signInError) {
    redirect("/login?registrado=1");
  }

  redirect("/asistencia");
}
