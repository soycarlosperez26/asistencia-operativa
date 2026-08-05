import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCircleUser, faGear } from "@fortawesome/free-solid-svg-icons";
import { Logo } from "@/components/Logo";
import type { Organization, Profile } from "@/lib/types";
import { NavLinks } from "./NavLinks";
import { SignOutButton } from "./SignOutButton";

export function Sidebar({
  profile,
  organization,
  orgIconUrl,
  parameterYears = [],
}: {
  profile: Profile;
  organization: Organization;
  orgIconUrl: string | null;
  parameterYears?: number[];
}) {
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-neutral-200 bg-white md:flex">
      <div className="flex items-center gap-3 border-b border-neutral-200 px-5 py-4">
        <Logo src={orgIconUrl} alt={organization.name} className="h-9 w-9 shrink-0 object-contain" />
        <span className="truncate text-sm font-semibold text-neutral-800">
          {organization.name}
        </span>
        {profile.role === "admin" && (
          <Link
            href="/ajustes"
            aria-label="Ajustes del negocio"
            className="ml-auto shrink-0 text-neutral-400 hover:text-neutral-600"
          >
            <FontAwesomeIcon icon={faGear} className="h-4 w-4" />
          </Link>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        <NavLinks role={profile.role} vertical parameterYears={parameterYears} />
      </div>

      <div className="flex items-center gap-3 border-t border-neutral-200 px-5 py-4">
        <FontAwesomeIcon
          icon={faCircleUser}
          className="h-8 w-8 shrink-0 text-neutral-400"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-neutral-800">
            {profile.full_name}
          </p>
          <p className="text-xs capitalize text-neutral-500">
            {profile.role}
          </p>
        </div>
      </div>
      {profile.is_platform_admin && (
        <div className="px-5 pb-2">
          <Link
            href="/plataforma"
            className="block rounded-lg border border-dashed border-neutral-300 px-3 py-2 text-center text-xs font-medium text-neutral-500 hover:bg-neutral-50"
          >
            Panel de plataforma
          </Link>
        </div>
      )}
      <div className="px-5 pb-5">
        <SignOutButton />
      </div>
    </aside>
  );
}
