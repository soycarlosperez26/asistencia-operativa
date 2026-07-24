-- ControlTime — 2026-07-24: correcciones manuales de nómina por trabajador y
-- día puntual (acuerdos especiales: pago a valor fijo por hora, sin horas
-- extra ese día, festivo/no-festivo forzado, descuento en pesos, y/o
-- corrección de las horas trabajadas calculadas desde el QR). Ver
-- lib/payroll.ts para el uso de estas columnas en el motor de cálculo.
--
-- Migración 100% aditiva: solo crea una tabla nueva, no modifica ninguna
-- tabla existente. Reutiliza public.is_admin() (definida en 0001_init.sql),
-- misma convención de RLS admin-only que ya usa legal_parameters
-- (0003_legal_parameters.sql).

create table public.payroll_corrections (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.workers (id),
  correction_date date not null,
  -- Reemplaza las horas trabajadas calculadas desde entrada/salida para ese día.
  hours_override numeric(6, 2),
  -- 'auto': clasificación normal (HED/HEN/RN/HFD/HFN/HEFD/HEFN).
  -- 'flat_rate': el día se paga horas * flat_rate_per_hour, fuera de las categorías.
  -- 'sin_extras': se descarta cualquier hora por encima de la jornada ordinaria.
  payment_mode text not null default 'auto'
    check (payment_mode in ('auto', 'flat_rate', 'sin_extras')),
  flat_rate_per_hour numeric(12, 2),
  -- null = automático (isFestivo real); true/false = forzado para este trabajador/día.
  festivo_override boolean,
  discount_amount numeric(12, 2) not null default 0,
  note text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (worker_id, correction_date)
);

alter table public.payroll_corrections enable row level security;

create policy "payroll_corrections_admin" on public.payroll_corrections
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
