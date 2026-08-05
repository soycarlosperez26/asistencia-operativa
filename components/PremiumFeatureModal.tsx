"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faXmark, faCrown, faEnvelope } from "@fortawesome/free-solid-svg-icons";
import { CONTACT_EMAIL } from "@/lib/config";

export interface PremiumFeature {
  title: string;
  description: string;
}

export function PremiumFeatureModal({
  feature,
  onClose,
}: {
  feature: PremiumFeature;
  onClose: () => void;
}) {
  const subject = encodeURIComponent(`LaborTime — Interesado en ${feature.title}`);
  const body = encodeURIComponent(
    `Hola, quiero más información sobre "${feature.title}" en LaborTime.`
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />

      <div className="relative w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <button
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-4 top-4 text-neutral-400 hover:text-neutral-600"
        >
          <FontAwesomeIcon icon={faXmark} className="h-5 w-5" />
        </button>

        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600">
          <FontAwesomeIcon icon={faCrown} className="h-6 w-6" />
        </div>

        <h2 className="mt-4 text-lg font-bold text-neutral-900">{feature.title}</h2>
        <p className="mt-1 text-sm text-neutral-500">{feature.description}</p>
        <p className="mt-3 text-sm text-neutral-500">
          Esta es una funcionalidad premium. Escríbenos y la activamos para tu negocio.
        </p>

        <a
          href={`mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-brand-dark py-2.5 text-sm font-semibold text-white transition hover:bg-brand"
        >
          <FontAwesomeIcon icon={faEnvelope} className="h-4 w-4" />
          Contactar
        </a>
      </div>
    </div>
  );
}
