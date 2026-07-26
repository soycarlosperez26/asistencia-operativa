-- ControlTime — 2026-07-25: horario propio por proyecto (se superpone por
-- encima del horario de categoría de turno y del horario global) + soporte
-- para compensar horas faltantes/extra dentro de todo el período liquidado.
--
-- Migración 100% aditiva: `project_schedules` es una tabla nueva (sin fila
-- para un proyecto, el motor sigue usando categoría de turno → horario
-- global exactamente como hoy) y `exclude_from_compensation` es una columna
-- nueva con default `false`, que no cambia ninguna corrección ya guardada.

create table public.project_schedules (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects(id) on delete cascade,
  weekday_start time not null,
  weekday_end time not null,
  weekday_lunch_start time,
  weekday_lunch_end time,
  -- null = este proyecto no tiene jornada propia de sábado (cae a su propio
  -- horario de lunes a viernes, mismo criterio que shift_schedules).
  saturday_start time,
  saturday_end time,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.project_schedules enable row level security;

create policy "project_schedules_select_authenticated" on public.project_schedules
  for select to authenticated using (true);

create policy "project_schedules_write_admin" on public.project_schedules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.payroll_corrections
  add column exclude_from_compensation boolean not null default false;
