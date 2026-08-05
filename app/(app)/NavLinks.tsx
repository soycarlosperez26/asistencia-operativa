"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faClock,
  faChartColumn,
  faUsers,
  faDiagramProject,
  faSliders,
  faUsersGear,
  faChevronDown,
  faMoneyBillWave,
  faWandMagicSparkles,
  faCrown,
} from "@fortawesome/free-solid-svg-icons";
import type { UserRole } from "@/lib/types";
import { toBogotaWallClock } from "@/lib/timezone";
import { PremiumFeatureModal, type PremiumFeature } from "@/components/PremiumFeatureModal";

interface NavLinksProps {
  role: UserRole;
  vertical?: boolean;
  onNavigate?: () => void;
  /** Años con parámetros legales guardados — arma el submenú de /parametros. */
  parameterYears?: number[];
}

const PREMIUM_FEATURES: Record<string, PremiumFeature> = {
  nomina: {
    title: "Nómina Conectada",
    description:
      "Cálculo automático de nómina, horas extra, recargos y prestaciones a partir de la asistencia registrada.",
  },
  ia: {
    title: "Análisis con IA",
    description:
      "Resúmenes y alertas inteligentes sobre la asistencia de tu equipo (ausentismo, atrasos, tendencias).",
  },
};

function linkClass(active: boolean): string {
  return `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
    active
      ? "bg-brand-light text-brand-dark"
      : "text-neutral-600 hover:bg-neutral-100"
  }`;
}

function premiumButtonClass(): string {
  return "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-neutral-500 transition hover:bg-neutral-100";
}

export function NavLinks({
  role,
  vertical = false,
  onNavigate,
  parameterYears = [],
}: NavLinksProps) {
  const pathname = usePathname();
  const [premiumOpen, setPremiumOpen] = useState<keyof typeof PREMIUM_FEATURES | null>(null);

  const links = [
    { href: "/asistencia", label: "Registro Tiempos", icon: faClock },
    { href: "/reportes", label: "Reportes", icon: faChartColumn },
    ...(role === "admin"
      ? [
          { href: "/trabajadores", label: "Trabajadores", icon: faUsers },
          { href: "/proyectos", label: "Proyectos", icon: faDiagramProject },
        ]
      : []),
  ];

  const currentYear = toBogotaWallClock(new Date()).getUTCFullYear();
  const availableParameterYears = [...new Set([...parameterYears, currentYear])].sort(
    (a, b) => b - a
  );
  const parametrosActive = pathname.startsWith("/parametros");

  function openPremium(key: keyof typeof PREMIUM_FEATURES) {
    setPremiumOpen(key);
    onNavigate?.();
  }

  return (
    <>
      <nav
        className={
          vertical ? "flex flex-col gap-1" : "flex items-center gap-1"
        }
      >
        {links.map((link) => {
          const active = pathname.startsWith(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
              className={linkClass(active)}
            >
              <FontAwesomeIcon icon={link.icon} className="h-4 w-4 shrink-0" />
              {link.label}
            </Link>
          );
        })}

        {role === "admin" && (
          <div>
            <Link
              href="/parametros"
              onClick={onNavigate}
              className={linkClass(parametrosActive)}
            >
              <FontAwesomeIcon icon={faSliders} className="h-4 w-4 shrink-0" />
              <span className="flex-1">Parámetros</span>
              {vertical && (
                <FontAwesomeIcon
                  icon={faChevronDown}
                  className={`h-3 w-3 shrink-0 transition-transform ${
                    parametrosActive ? "rotate-180" : ""
                  }`}
                />
              )}
            </Link>
            {vertical && parametrosActive && (
              <div className="ml-7 mt-1 flex flex-col gap-1 border-l border-neutral-200 pl-3">
                {availableParameterYears.map((year) => {
                  const href = `/parametros/${year}`;
                  const active = pathname === href;
                  return (
                    <Link
                      key={year}
                      href={href}
                      onClick={onNavigate}
                      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                        active
                          ? "bg-brand-light text-brand-dark"
                          : "text-neutral-500 hover:bg-neutral-100"
                      }`}
                    >
                      {year}
                      {!parameterYears.includes(year) && (
                        <span className="ml-1 text-xs opacity-70">(nuevo)</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {role === "admin" && (
          <Link
            href="/usuarios"
            onClick={onNavigate}
            className={linkClass(pathname.startsWith("/usuarios"))}
          >
            <FontAwesomeIcon icon={faUsersGear} className="h-4 w-4 shrink-0" />
            Usuarios
          </Link>
        )}

        {role === "admin" && (
          <>
            <div className="mt-2 px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-neutral-400">
              Premium
            </div>
            <button
              type="button"
              onClick={() => openPremium("nomina")}
              className={premiumButtonClass()}
            >
              <FontAwesomeIcon icon={faMoneyBillWave} className="h-4 w-4 shrink-0" />
              <span className="flex-1 text-left">Nómina Conectada</span>
              <FontAwesomeIcon icon={faCrown} className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            </button>
            <button
              type="button"
              onClick={() => openPremium("ia")}
              className={premiumButtonClass()}
            >
              <FontAwesomeIcon icon={faWandMagicSparkles} className="h-4 w-4 shrink-0" />
              <span className="flex-1 text-left">Análisis con IA</span>
              <FontAwesomeIcon icon={faCrown} className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            </button>
          </>
        )}
      </nav>

      {premiumOpen && (
        <PremiumFeatureModal
          feature={PREMIUM_FEATURES[premiumOpen]}
          onClose={() => setPremiumOpen(null)}
        />
      )}
    </>
  );
}
