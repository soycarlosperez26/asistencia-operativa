-- LaborTime — multi-tenant: cada negocio ("organization") registrado desde
-- /registro queda aislado del resto vía RLS. Los datos que ya existían
-- (JP Mantenimiento) se migran a una organización "legacy" ya aprobada, así
-- que esta migración es aditiva y no rompe nada de lo que ya funciona.
--
-- Patrón: se agrega `org_id` a cada tabla operativa y una función
-- `my_org_id()` (mismo estilo que `is_admin()` / `my_project_id()` de
-- 0001_init.sql) que resuelve el negocio del usuario autenticado. Cada
-- política de RLS existente se reemplaza por una equivalente que además
-- exige `org_id = public.my_org_id()`.

-- ---------------------------------------------------------------------
-- 1. Tabla de negocios.
-- ---------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- Ruta dentro del bucket de Storage "org-icons" — null = usa el logo
  -- genérico de LaborTime.
  icon_path text,
  status text not null check (status in ('pending', 'approved', 'rejected')) default 'pending',
  owner_id uuid references auth.users (id),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id)
);

alter table public.organizations enable row level security;

-- Negocio "legacy" para los datos que ya existían antes del multi-tenant.
insert into public.organizations (id, name, status, approved_at)
values (
  '00000000-0000-0000-0000-000000000001',
  'JP Mantenimiento Suministros e Insumos',
  'approved',
  now()
);

-- ---------------------------------------------------------------------
-- 2. org_id en cada tabla operativa + backfill al negocio legacy.
-- ---------------------------------------------------------------------
alter table public.profiles add column org_id uuid references public.organizations (id);
alter table public.profiles add column is_platform_admin boolean not null default false;
update public.profiles set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.profiles alter column org_id set not null;
-- El/los admin(s) creados manualmente antes de este cambio (ver README,
-- paso "Crear el primer administrador") quedan como platform admin — son
-- quienes hoy pueden entrar directo a Supabase. Revisar y ajustar a mano
-- si corresponde.
update public.profiles set is_platform_admin = true where role = 'admin';

alter table public.projects add column org_id uuid references public.organizations (id);
update public.projects set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.projects alter column org_id set not null;

alter table public.workers add column org_id uuid references public.organizations (id);
update public.workers set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.workers alter column org_id set not null;

alter table public.attendance_records add column org_id uuid references public.organizations (id);
update public.attendance_records set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.attendance_records alter column org_id set not null;

alter table public.legal_parameters add column org_id uuid references public.organizations (id);
update public.legal_parameters set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.legal_parameters alter column org_id set not null;
alter table public.legal_parameters drop constraint if exists legal_parameters_year_key;
alter table public.legal_parameters add constraint legal_parameters_org_year_key unique (org_id, year);

alter table public.shift_schedules add column org_id uuid references public.organizations (id);
update public.shift_schedules set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.shift_schedules alter column org_id set not null;
alter table public.shift_schedules drop constraint if exists shift_schedules_year_category_key;
alter table public.shift_schedules add constraint shift_schedules_org_year_category_key unique (org_id, year, category);

alter table public.project_schedules add column org_id uuid references public.organizations (id);
update public.project_schedules set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.project_schedules alter column org_id set not null;

alter table public.payroll_corrections add column org_id uuid references public.organizations (id);
update public.payroll_corrections set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.payroll_corrections alter column org_id set not null;

alter table public.worker_incapacidades add column org_id uuid references public.organizations (id);
update public.worker_incapacidades set org_id = '00000000-0000-0000-0000-000000000001' where org_id is null;
alter table public.worker_incapacidades alter column org_id set not null;

-- ---------------------------------------------------------------------
-- 3. Helper de RLS: negocio del usuario autenticado.
-- ---------------------------------------------------------------------
create function public.my_org_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select org_id from public.profiles where id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- 4. organizations: cada usuario ve su propio negocio; el admin del
--    negocio puede editar nombre/ícono (la app nunca manda `status` desde
--    ese formulario — ver limitación en docs/LABORTIME-DEMO-MVP.md). La
--    aprobación/rechazo la hace Alfre desde /plataforma con la service
--    role key, que no pasa por RLS.
-- ---------------------------------------------------------------------
create policy "organizations_select_member" on public.organizations
  for select to authenticated using (id = public.my_org_id() or owner_id = auth.uid());

create policy "organizations_update_admin" on public.organizations
  for update to authenticated
  using (id = public.my_org_id() and public.is_admin())
  with check (id = public.my_org_id() and public.is_admin());

-- ---------------------------------------------------------------------
-- 5. profiles: reemplaza las políticas de 0001_init.sql por versiones con
--    alcance de negocio.
-- ---------------------------------------------------------------------
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
drop policy if exists "profiles_write_admin" on public.profiles;

create policy "profiles_select_own_or_org_admin" on public.profiles
  for select to authenticated using (
    id = auth.uid() or (public.is_admin() and org_id = public.my_org_id())
  );

create policy "profiles_write_org_admin" on public.profiles
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

-- ---------------------------------------------------------------------
-- 6. projects
-- ---------------------------------------------------------------------
drop policy if exists "projects_select_authenticated" on public.projects;
drop policy if exists "projects_write_admin" on public.projects;

create policy "projects_select_own_org" on public.projects
  for select to authenticated using (org_id = public.my_org_id());

create policy "projects_write_admin" on public.projects
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

-- ---------------------------------------------------------------------
-- 7. workers
-- ---------------------------------------------------------------------
drop policy if exists "workers_select_authenticated" on public.workers;
drop policy if exists "workers_write_admin" on public.workers;

create policy "workers_select_own_org" on public.workers
  for select to authenticated using (org_id = public.my_org_id());

create policy "workers_write_admin" on public.workers
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

-- ---------------------------------------------------------------------
-- 8. attendance_records (las políticas activas hoy son las de
--    0005_decouple_supervisor_project.sql).
-- ---------------------------------------------------------------------
drop policy if exists "attendance_select_authenticated" on public.attendance_records;
drop policy if exists "attendance_insert_authenticated" on public.attendance_records;

create policy "attendance_select_own_org" on public.attendance_records
  for select to authenticated using (org_id = public.my_org_id());

create policy "attendance_insert_own_org" on public.attendance_records
  for insert to authenticated with check (
    supervisor_id = auth.uid() and org_id = public.my_org_id()
  );

-- ---------------------------------------------------------------------
-- 9. legal_parameters, shift_schedules, project_schedules,
--    payroll_corrections, worker_incapacidades — mismo patrón, alcance
--    premium (Nómina) pero igual quedan aisladas por negocio a nivel de
--    base de datos.
-- ---------------------------------------------------------------------
drop policy if exists "legal_parameters_select_authenticated" on public.legal_parameters;
drop policy if exists "legal_parameters_write_admin" on public.legal_parameters;

create policy "legal_parameters_select_own_org" on public.legal_parameters
  for select to authenticated using (org_id = public.my_org_id());

create policy "legal_parameters_write_admin" on public.legal_parameters
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

drop policy if exists "shift_schedules_select_authenticated" on public.shift_schedules;
drop policy if exists "shift_schedules_write_admin" on public.shift_schedules;

create policy "shift_schedules_select_own_org" on public.shift_schedules
  for select to authenticated using (org_id = public.my_org_id());

create policy "shift_schedules_write_admin" on public.shift_schedules
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

drop policy if exists "project_schedules_select_authenticated" on public.project_schedules;
drop policy if exists "project_schedules_write_admin" on public.project_schedules;

create policy "project_schedules_select_own_org" on public.project_schedules
  for select to authenticated using (org_id = public.my_org_id());

create policy "project_schedules_write_admin" on public.project_schedules
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

drop policy if exists "payroll_corrections_admin" on public.payroll_corrections;

create policy "payroll_corrections_admin" on public.payroll_corrections
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

drop policy if exists "worker_incapacidades_admin" on public.worker_incapacidades;

create policy "worker_incapacidades_admin" on public.worker_incapacidades
  for all to authenticated
  using (public.is_admin() and org_id = public.my_org_id())
  with check (public.is_admin() and org_id = public.my_org_id());

-- ---------------------------------------------------------------------
-- 10. Storage: bucket público para los íconos de negocio. Se guarda cada
--     ícono bajo "<org_id>/archivo.ext" y la política de escritura exige
--     que ese prefijo coincida con el negocio del admin autenticado.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('org-icons', 'org-icons', true)
on conflict (id) do nothing;

create policy "org_icons_public_read" on storage.objects
  for select to public using (bucket_id = 'org-icons');

create policy "org_icons_write_own_org_admin" on storage.objects
  for all to authenticated
  using (
    bucket_id = 'org-icons'
    and public.is_admin()
    and (storage.foldername(name))[1] = public.my_org_id()::text
  )
  with check (
    bucket_id = 'org-icons'
    and public.is_admin()
    and (storage.foldername(name))[1] = public.my_org_id()::text
  );
