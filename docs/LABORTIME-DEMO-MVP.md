# LaborTime — Demo MVP

> Este documento es la especificación del demo MVP de **LaborTime**, la evolución
> multi-negocio de "Registro Operativo". Reemplaza el enfoque de un solo cliente
> (JP Mantenimiento) por un producto SaaS donde cualquier negocio puede
> registrarse, quedar aprobado y usar el control de tiempos de su propio equipo.

## 1. Objetivo del demo

Mostrar un producto simple y vendible: **tomar tiempos de entrada/salida por
QR, verlos en un módulo de seguimiento en tiempo real, y descargar reportes en
Excel o PDF.** Todo lo demás (nómina automática, analítica con IA) se muestra
como funcionalidad premium con un modal de contacto, sin construir el motor
completo dentro del demo.

## 2. Alcance

### Dentro del alcance

- Registro público de un negocio nuevo (formulario de signup).
- Aprobación manual del negocio por el dueño del producto (Alfre) antes de que
  pueda operar.
- Cada negocio ve solo sus propios datos (multi-tenant vía `organization_id` +
  Row Level Security de Supabase).
- Marca del negocio: nombre visible en toda la app + ícono/logo propio,
  subible desde Ajustes.
- Marcación de asistencia por escaneo de QR (ya existente en el código base).
- Módulo de **seguimiento en tiempo real** ("Actividad reciente") vía
  Supabase Realtime.
- **Reportes** de horas trabajadas descargables en Excel (ya existente,
  `xlsx`) y en **PDF** (nuevo — hoy solo existe export de Excel y PDF de
  colilla de nómina; se agrega un export PDF del reporte de horas).
- Gestión de trabajadores y proyectos/obras (ya existente).
- Gestión de usuarios internos del negocio (admin/supervisor) una vez el
  negocio está aprobado (ya existente, `/usuarios`).

### Fuera del alcance (este demo)

- Cálculo de nómina real, parafiscales, prestaciones — el motor
  (`lib/payroll.ts`, `/nomina`) ya existe en el código pero **no se ofrece**
  a los negocios del demo. Se muestra como "Nómina Conectada" (premium) con
  modal de contacto.
- Analítica/IA sobre los datos de asistencia — no existe motor todavía. Se
  muestra como "Análisis con IA" (premium) con modal de contacto.
- Geolocalización/geofencing (ya estaba deshabilitado por flag,
  `GPS_ENABLED = false`, se mantiene así).
- Notificaciones push/email transaccional (la aprobación y el contacto
  premium usan `mailto:` en este demo, no un proveedor de correo).
- Pagos/suscripciones — la aprobación es manual, no hay checkout.

## 3. Aspectos técnicos

**Stack (sin cambios respecto al código base):** Next.js 16 (App Router) +
React 19 + TypeScript + Tailwind v4, Supabase (Postgres + Auth + Storage +
Realtime), desplegado en Vercel. Export de Excel con `xlsx`, PDF con `jspdf`,
QR con `qrcode`/`jsqr`.

### 3.1 Modelo multi-tenant

Hoy el esquema es de un solo negocio: `projects`, `workers`,
`attendance_records`, `profiles`, etc. no tienen dueño. Para LaborTime se
agrega una tabla `organizations` (el "negocio") y una columna `org_id` en
cada tabla operativa:

| Tabla | Cambio |
|---|---|
| `organizations` (nueva) | `id`, `name`, `icon_path` (Storage, bucket `org-icons`), `status` (`pending` / `approved` / `rejected`), `owner_id`, `created_at`, `approved_at` |
| `profiles` | + `org_id`, + `is_platform_admin` (bandera para el panel de aprobación de Alfre) |
| `projects`, `workers`, `attendance_records`, `legal_parameters`, `shift_schedules`, `project_schedules`, `payroll_corrections`, `worker_incapacidades` | + `org_id` |

El aislamiento entre negocios se hace con **RLS de Postgres** (no filtros
manuales en cada query): cada política de `select`/`insert`/`update` compara
`org_id` contra una función `my_org_id()` que resuelve el `org_id` del
usuario autenticado. Esto es aditivo sobre las políticas ya existentes
(`is_admin()`, etc.) — se mantiene la lógica de roles admin/supervisor,
ahora anidada dentro del negocio.

Los datos que hoy existen en producción (JP Mantenimiento) se migran a una
organización `approved` de tipo "legacy" para no romper nada.

### 3.2 Flujo de registro y aprobación

1. Un visitante entra a `/registro`, completa: nombre del negocio, su
   nombre, correo y contraseña.
2. Se crea el usuario en Supabase Auth, un `organizations` con
   `status = 'pending'`, y su `profiles` con `role = 'admin'` y ese `org_id`.
   Se envía un correo a `PLATFORM_ADMIN_EMAIL` (Resend, ver `lib/email.ts`)
   avisando del negocio nuevo — si no hay `RESEND_API_KEY` configurada, el
   registro sigue funcionando igual, solo no se manda el correo.
3. El usuario puede iniciar sesión, pero mientras el negocio esté `pending`
   ve una pantalla de "tu cuenta está en revisión" en vez de la app.
4. Alfre entra a `/plataforma` (protegido por `is_platform_admin`), ve la
   lista de negocios pendientes y aprueba o rechaza.
5. Al aprobar, el negocio pasa a `approved` y su admin ya puede operar
   normalmente: crear proyectos, trabajadores, usuarios, marcar asistencia,
   ver reportes.

Excepción: quien se registra con el correo de `PLATFORM_ADMIN_EMAIL` se
salta el paso 3-4 — su negocio queda `approved` y su perfil sale con
`is_platform_admin = true` desde el registro mismo (bootstrap del acceso de
superadmin sin tocar SQL a mano, ver `app/registro/actions.ts`).

### 3.3 Identidad del negocio

`lib/config.ts` deja de tener un `COMPANY_NAME`/`COMPANY_LOGO` fijo por
negocio: la app ahora es "LaborTime" como producto, y el nombre/ícono que se
muestra en sidebar, header y login viene de `organizations.name` /
`organizations.icon_path` del negocio del usuario logueado. Desde
`/ajustes` (solo admin del negocio) se puede subir/reemplazar el ícono
(Supabase Storage, bucket público `org-icons`).

### 3.4 Funcionalidades premium (teaser, no funcionales en el demo)

Dos entradas en el menú — **Nómina Conectada** y **Análisis con IA** — están
visibles para todo admin, pero al hacer clic **no navegan**: abren un modal
reutilizable (`PremiumFeatureModal`) que explica el beneficio y ofrece un
botón "Contactar" (`mailto:` a Alfre) para agendar la conversación comercial.
No hay lógica de pago ni activación automática en este demo.

## 4. Funcionalidades — Free vs Premium

### Free (incluido en el demo, disponible apenas el negocio es aprobado)

- Registro del negocio + aprobación manual.
- Marca propia: nombre del negocio + ícono/logo.
- Alta y gestión de proyectos/obras.
- Alta y gestión de trabajadores, con carnet QR individual.
- Registro de asistencia (entrada/salida) escaneando el QR del trabajador.
- Seguimiento en tiempo real de la actividad del día (Supabase Realtime).
- Reporte de horas trabajadas con filtros (fecha, trabajador, faltantes de
  salida) y export a **Excel** y **PDF**.
- Gestión de usuarios internos (admin/supervisor) del negocio.
- Multi-negocio con aislamiento de datos (cada cliente ve solo lo suyo).

### Premium (mostrado como "próximamente", con modal de contacto)

- **Nómina Conectada**: cálculo automático de nómina, horas extra,
  recargos, deducciones y prestaciones legales (el motor ya existe en el
  código, `/nomina`, pero no se ofrece en el plan gratuito del demo).
- **Análisis con IA**: lectura inteligente de los datos de asistencia
  (patrones de ausentismo, alertas, resúmenes automáticos) — funcionalidad
  a construir, no incluida en este demo.

## 5. Limitaciones conocidas del demo

- El aviso de negocio nuevo usa Resend (ver `lib/email.ts`) — con el plan
  gratuito sin dominio propio verificado, el correo solo puede llegar a la
  cuenta dueña de la API key (`PLATFORM_ADMIN_EMAIL`), no a terceros. El
  botón "Contactar" de las funciones premium sigue usando `mailto:` (no
  necesita un backend de correo, abre el cliente de correo del usuario).
- La política RLS de `organizations` confía en que la app nunca envíe el
  campo `status` desde el formulario de Ajustes (el update de nombre/ícono
  del negocio no lo incluye); para producción conviene reforzarlo con un
  trigger que ignore cambios de `status` fuera del rol `service_role`.
- El motor de nómina y las tablas relacionadas (`legal_parameters`,
  `payroll_corrections`, `worker_incapacidades`, etc.) quedan multi-tenant
  a nivel de base de datos pero sin UI de configuración pensada para
  múltiples negocios (asume que, cuando se active, se vende y configura
  negocio por negocio).
