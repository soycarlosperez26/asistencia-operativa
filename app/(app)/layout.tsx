import { redirect } from "next/navigation";
import { getCurrentProfile, getCurrentOrganization, organizationIconUrl } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { APP_NAME, CONTACT_EMAIL } from "@/lib/config";
import { Logo } from "@/components/Logo";
import { SignOutButton } from "./SignOutButton";
import { Sidebar } from "./Sidebar";
import { MobileNav } from "./MobileNav";

function OrgStatusScreen({
  title,
  message,
}: {
  title: string;
  message: string;
}) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
        <Logo className="mx-auto mb-4 h-20 w-20 object-contain" />
        <h1 className="text-xl font-bold text-neutral-900">{title}</h1>
        <p className="mt-2 text-sm text-neutral-500">{message}</p>
        <p className="mt-4 text-sm text-neutral-500">
          ¿Preguntas? Escríbenos a{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-brand-dark hover:underline">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
        <div className="mt-6">
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }

  const organization = await getCurrentOrganization();

  if (!organization || organization.status === "rejected") {
    return (
      <OrgStatusScreen
        title="Registro no aprobado"
        message={`No pudimos habilitar el acceso de "${
          organization?.name ?? "tu negocio"
        }" en ${APP_NAME}.`}
      />
    );
  }

  if (organization.status === "pending") {
    return (
      <OrgStatusScreen
        title="Tu cuenta está en revisión"
        message={`Registramos "${organization.name}" en ${APP_NAME}. Te avisaremos apenas quede aprobado — normalmente toma poco tiempo.`}
      />
    );
  }

  const supabase = await createClient();
  const orgIconUrl = organizationIconUrl(supabase, organization.icon_path);

  let parameterYears: number[] = [];
  if (profile.role === "admin") {
    const { data } = await supabase
      .from("legal_parameters")
      .select("year")
      .order("year", { ascending: false });
    parameterYears = (data ?? []).map((row) => row.year);
  }

  return (
    <div className="flex min-h-full flex-1">
      <Sidebar profile={profile} organization={organization} orgIconUrl={orgIconUrl} parameterYears={parameterYears} />

      <div className="flex min-h-full flex-1 flex-col">
        <header className="border-b border-neutral-200 bg-white md:hidden">
          <div className="flex items-center gap-3 px-4 py-3">
            <MobileNav profile={profile} organization={organization} orgIconUrl={orgIconUrl} parameterYears={parameterYears} />
            <Logo src={orgIconUrl} alt={organization.name} className="h-9 w-9 shrink-0 object-contain" />
            <span className="truncate text-sm font-semibold text-neutral-800">
              {organization.name}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
