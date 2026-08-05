/**
 * Nombre del producto. LaborTime es multi-negocio: el nombre e ícono de cada
 * negocio ya no se configuran acá, viven en `organizations` (ver
 * lib/supabase/profile.ts → getCurrentOrganization y migración 0016).
 * Este nombre es el de la marca del producto, usado en el título de la
 * pestaña, el login (antes de saber a qué negocio pertenece el usuario) y
 * como respaldo si un negocio no subió su propio ícono.
 */
export const APP_NAME = "LaborTime";

/** Logo genérico del producto (en /public) — respaldo cuando el negocio no tiene ícono propio. */
export const DEFAULT_LOGO = "/logo.png";

/** Correo para las solicitudes de funcionalidades premium y soporte del demo. */
export const CONTACT_EMAIL = "calfredoperez26@gmail.com";

/**
 * Correo del dueño de la plataforma (vos). Se usa para dos cosas:
 * 1. Al registrarse con este correo desde /registro, el negocio queda
 *    aprobado automáticamente y el perfil sale con `is_platform_admin = true`
 *    — no hace falta tocar SQL a mano (ver app/registro/actions.ts).
 * 2. Cada vez que alguien más se registra, se le notifica a este correo.
 * Configurable con PLATFORM_ADMIN_EMAIL en .env.local; si no está, usa
 * CONTACT_EMAIL.
 */
export const PLATFORM_ADMIN_EMAIL = (
  process.env.PLATFORM_ADMIN_EMAIL || CONTACT_EMAIL
).toLowerCase();

/**
 * Remitente de los correos transaccionales (notificación de registro nuevo).
 * Con el plan gratuito de Resend sin dominio propio verificado, tiene que
 * ser "onboarding@resend.dev" y solo llega a la cuenta dueña de la API key.
 */
export const EMAIL_FROM = process.env.EMAIL_FROM || "LaborTime <onboarding@resend.dev>";

/** Minutos que se considera válida una lectura de GPS antes de volver a pedirla. */
export const GPS_CACHE_MINUTES = 9;

/**
 * Funcionalidad premium, oculta por ahora: no se pide ni se muestra el GPS
 * al registrar asistencia. Cambiar a `true` cuando se habilite el plan que
 * incluye geolocalización.
 */
export const GPS_ENABLED = false;
