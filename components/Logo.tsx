import Image from "next/image";
import { APP_NAME, DEFAULT_LOGO } from "@/lib/config";

export function Logo({
  className,
  src,
  alt,
}: {
  className?: string;
  /** Ícono del negocio (URL pública en Storage) — si no hay, usa el logo genérico. */
  src?: string | null;
  alt?: string;
}) {
  return (
    <Image
      src={src || DEFAULT_LOGO}
      alt={alt || APP_NAME}
      width={160}
      height={160}
      unoptimized={!!src}
      className={className}
      priority
    />
  );
}
