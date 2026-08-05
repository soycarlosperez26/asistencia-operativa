import "server-only";
import { EMAIL_FROM, PLATFORM_ADMIN_EMAIL } from "@/lib/config";

/**
 * Notifica por correo (Resend) cuando se registra un negocio nuevo. Si no
 * hay `RESEND_API_KEY` configurada, no rompe el registro — solo lo avisa en
 * consola. Ver README para cómo activar Resend.
 */
export async function sendNewOrganizationEmail(params: {
  businessName: string;
  ownerName: string;
  ownerEmail: string;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn(
      "RESEND_API_KEY no está configurada — no se envió la notificación de registro nuevo."
    );
    return;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [PLATFORM_ADMIN_EMAIL],
        subject: `LaborTime — Nuevo negocio registrado: ${params.businessName}`,
        html: `
          <p>Se registró un negocio nuevo en LaborTime y está esperando aprobación.</p>
          <ul>
            <li><strong>Negocio:</strong> ${escapeHtml(params.businessName)}</li>
            <li><strong>Contacto:</strong> ${escapeHtml(params.ownerName)} — ${escapeHtml(params.ownerEmail)}</li>
          </ul>
          <p>Revísalo y apruébalo desde el panel de plataforma (/plataforma).</p>
        `,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      console.error("sendNewOrganizationEmail: Resend respondió con error:", response.status, body);
    }
  } catch (error) {
    console.error("sendNewOrganizationEmail: no se pudo enviar el correo:", error);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
