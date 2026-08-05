# LaborTime

Control de tiempos por QR, seguimiento en tiempo real y reportes de horas
(Excel/PDF), multi-negocio: cualquier empresa se registra desde `/registro`
y queda habilitada una vez aprobada. Ver
[`docs/LABORTIME-DEMO-MVP.md`](./docs/LABORTIME-DEMO-MVP.md) para el alcance
completo, el modelo de datos y las funcionalidades free vs premium.

**Stack:** Next.js 16 (App Router) + Supabase (Postgres + Auth + Storage +
Realtime) + Vercel.

## 1. Configurar Supabase

1. Crea un proyecto gratuito en [supabase.com](https://supabase.com).
2. En **SQL Editor**, ejecuta en orden todos los archivos de
   [`supabase/migrations/`](./supabase/migrations/) (del `0001` al último).
   Esto crea el esquema completo, incluida la tabla `organizations` y las
   políticas de RLS multi-tenant (`0016_organizations_multitenant.sql`).
3. En **Project Settings → API**, copia `Project URL`, `anon public key` y
   `service_role key`.
4. Copia `.env.example` a `.env.local` y completa esos tres valores:

```bash
cp .env.example .env.local
```

## 2. Tu acceso de superadmin (`/plataforma`)

No hace falta tocar SQL a mano: quien se registra desde `/registro` con el
correo de `PLATFORM_ADMIN_EMAIL` (ver `.env.example`) queda automáticamente
con `is_platform_admin = true` y su negocio pre-aprobado (ver
`app/registro/actions.ts`).

1. En `.env.local`, deja `PLATFORM_ADMIN_EMAIL=tu-correo` (por defecto usa
   `CONTACT_EMAIL` de `lib/config.ts` si no lo defines).
2. Regístrate desde `/registro` con ese correo — entras directo, sin quedar
   pendiente.
3. Desde el menú lateral vas a "Panel de plataforma" (o entras directo a
   `/plataforma`) para aprobar o rechazar cualquier otro negocio que se
   registre después.

Si en algún momento necesitas dar ese permiso a otra cuenta ya creada, sigue
siendo un `update` en SQL Editor:

```sql
update public.profiles set is_platform_admin = true where id = '<uuid>';
```

## 2.1 Notificación por correo de cada registro nuevo

Cada vez que alguien se registra (y no es el platform admin), se envía un
correo a `PLATFORM_ADMIN_EMAIL` con [Resend](https://resend.com) (ver
`lib/email.ts`). Para activarlo:

1. Crea una cuenta gratis en [resend.com](https://resend.com) y genera una
   API key.
2. En `.env.local`, agrega `RESEND_API_KEY=re_...`.
3. Sin dominio propio verificado en Resend, `EMAIL_FROM` tiene que quedar
   como `LaborTime <onboarding@resend.dev>` (el valor por defecto) — así
   solo llega a la cuenta dueña de la API key, que debe ser la misma que
   `PLATFORM_ADMIN_EMAIL`.

Si no configuras `RESEND_API_KEY`, el registro funciona igual — simplemente
no se envía el correo (queda un warning en los logs del server).

## 3. Correr en local

```bash
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

> La cámara para escanear QR requiere HTTPS o `localhost` — en local funciona
> directo; en producción, Vercel sirve HTTPS automáticamente.

## 3.1 Sembrar datos de prueba (opcional)

Hay scripts que crean trabajadores y registros de asistencia mock
(`npm run seed:mock`, `npm run seed:mock-payroll`). Fueron escritos antes del
cambio a multi-tenant: insertan directo contra la base con la service role
key, así que hoy necesitan que les pases un `org_id` válido (por ejemplo, el
de tu negocio de prueba) — revisa `scripts/` antes de correrlos.

## 4. Deploy

Conecta el repo a [Vercel](https://vercel.com/new) y configura las mismas
tres variables de entorno del paso 1 en **Project Settings → Environment
Variables**. Cada push a la rama principal se publica solo.

## Modelo (resumen, ver docs/LABORTIME-DEMO-MVP.md)

- Cada **negocio** (`organizations`) se registra desde `/registro` y queda
  `pending` hasta que un platform admin lo aprueba desde `/plataforma`.
- Cada **trabajador** tiene un QR único y estático generado por el sistema
  (`/trabajadores`, botón "Ver carnet QR" → descargar o imprimir).
- Cada **proyecto** se gestiona desde `/proyectos`.
- El supervisor entra a **Asistencia**, escanea el QR del trabajador, y el
  sistema alterna automáticamente entrada/salida según el último evento de
  ese trabajador.
- **Reportes** muestra las horas trabajadas con export a Excel y PDF.
- **Nómina Conectada** y **Análisis con IA** son funcionalidades premium: se
  muestran en el menú, pero al hacer clic abren un modal de contacto en vez
  de navegar — el motor de nómina ya existe en el código (`/nomina`) pero no
  se ofrece en este demo.

## Estructura

- `app/registro` — alta pública de un negocio nuevo (Supabase Auth + tabla `organizations`).
- `app/plataforma` — aprobación de negocios, solo para `is_platform_admin`.
- `app/login` — login de admins/supervisores de un negocio ya aprobado.
- `app/(app)/ajustes` — nombre e ícono del negocio (solo admin).
- `app/(app)/asistencia` — flujo principal de escaneo y actividad reciente.
- `app/(app)/trabajadores` — alta de trabajadores + generación de carnet QR (admin).
- `app/(app)/proyectos` — alta de proyectos (admin).
- `app/(app)/reportes` — reporte de horas trabajadas, export Excel/PDF.
- `app/(app)/nomina` — motor de nómina (premium, no enlazado en el menú del demo).
- `proxy.ts` — protege rutas y refresca la sesión de Supabase (reemplazo de
  `middleware.ts` en Next.js 16).
- `supabase/migrations/` — esquema y políticas RLS, incluida la migración
  multi-tenant `0016_organizations_multitenant.sql`.
