-- ControlTime — 2026-07-24: reportar incapacidades reales de un trabajador
-- (fechas + evidencia adjunta), para que el % de incapacidad se pague sobre
-- los días reales en vez de sobre todo el período (ver lib/payroll.ts).
--
-- Migración 100% aditiva: tabla nueva + bucket de Storage nuevo, cero
-- cambios a tablas existentes.

create table public.worker_incapacidades (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.workers (id),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  note text,
  file_path text,
  file_name text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.worker_incapacidades enable row level security;

create policy "worker_incapacidades_admin" on public.worker_incapacidades
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Bucket privado para la evidencia (PDF/foto del certificado de incapacidad).
-- Cambio de alcance explícito respecto al spec original ("100% client-side,
-- sin storage de terceros"), aceptado por el cliente el 2026-07-24.
insert into storage.buckets (id, name, public)
values ('incapacidades', 'incapacidades', false)
on conflict (id) do nothing;

create policy "incapacidades_storage_admin" on storage.objects
  for all to authenticated
  using (bucket_id = 'incapacidades' and public.is_admin())
  with check (bucket_id = 'incapacidades' and public.is_admin());
