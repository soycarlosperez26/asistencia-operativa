-- ControlTime — cambios UX/UI: el trabajador ahora puede quedar asociado a un
-- proyecto (obligatorio solo cuando su cargo es "operario"; para
-- "administrativo" queda en null). Puramente aditivo, no afecta datos
-- existentes ni el campo libre `job_title` (la restricción operario/
-- administrativo se valida en la capa de aplicación, no acá, para no romper
-- valores de cargo ya guardados en texto libre).

alter table public.workers
  add column project_id uuid references public.projects(id) on delete set null;
