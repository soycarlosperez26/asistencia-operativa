import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import type { Project, ProjectSchedule } from "@/lib/types";
import { ProjectsClient } from "./ProjectsClient";

export default async function ProyectosPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "admin") redirect("/asistencia");

  const supabase = await createClient();

  const [{ data: projects }, { data: projectSchedules }] = await Promise.all([
    supabase.from("projects").select("id, name, active, created_at").order("name"),
    supabase.from("project_schedules").select("*"),
  ]);

  const schedulesByProjectId = Object.fromEntries(
    ((projectSchedules as ProjectSchedule[]) ?? []).map((schedule) => [schedule.project_id, schedule])
  );

  return (
    <ProjectsClient
      projects={(projects as Project[]) ?? []}
      schedulesByProjectId={schedulesByProjectId}
    />
  );
}
