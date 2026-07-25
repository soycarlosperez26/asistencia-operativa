-- ControlTime — 2026-07-24: categoría de turno oficial por trabajador y
-- horario oficial por categoría (JP Mantenimiento Suministros e Insumos
-- S.A.S., vigente desde 2026-07-15, reducción gradual de jornada máxima
-- legal — Ley 2101 de 2021 / Ley 2466 de 2025).
--
-- Migración 100% aditiva: `shift_category` es nullable (ningún trabajador
-- existente cambia de comportamiento hasta que el admin le asigne una
-- categoría) y `shift_schedules` es una tabla nueva — mientras no se
-- asigne categoría, el motor sigue usando el horario global de
-- `legal_parameters` exactamente como hoy.

alter table public.workers
  add column shift_category text
    check (shift_category in ('administrativo', 'operativo_dia', 'operativo_noche', 'otras_obras'));

create table public.shift_schedules (
  id uuid primary key default gen_random_uuid(),
  year integer not null,
  category text not null
    check (category in ('administrativo', 'operativo_dia', 'operativo_noche', 'otras_obras')),
  effective_from date not null,
  weekday_start time not null,
  weekday_end time not null,
  weekday_lunch_start time,
  weekday_lunch_end time,
  -- null = esta categoría no tiene jornada oficial de sábado.
  saturday_start time,
  saturday_end time,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (year, category)
);

alter table public.shift_schedules enable row level security;

create policy "shift_schedules_select_authenticated" on public.shift_schedules
  for select to authenticated using (true);

create policy "shift_schedules_write_admin" on public.shift_schedules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Horario oficial 2026 (vigente desde 2026-07-15).
insert into public.shift_schedules
  (year, category, effective_from, weekday_start, weekday_end, weekday_lunch_start, weekday_lunch_end, saturday_start, saturday_end)
values
  (2026, 'administrativo', '2026-07-15', '08:00', '17:00', '12:00', '13:00', '08:00', '10:00'),
  (2026, 'operativo_dia', '2026-07-15', '07:00', '16:00', '12:00', '13:00', '07:00', '09:00'),
  (2026, 'operativo_noche', '2026-07-15', '19:00', '04:25', '00:00', '01:00', null, null),
  (2026, 'otras_obras', '2026-07-15', '07:30', '16:00', '12:00', '13:00', '07:30', '12:00')
on conflict (year, category) do nothing;
