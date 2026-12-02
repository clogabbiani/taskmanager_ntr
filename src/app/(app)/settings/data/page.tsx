import { requireMember } from "@/features/auth/session";
import { listProjects } from "@/features/projects/queries";
import { DataSettings } from "@/features/settings/components/data-settings";

export default async function DataSettingsPage() {
  const member = await requireMember();
  const projects = await listProjects(member.workspaceId, member.id);
  return <DataSettings projects={projects.map((p) => ({ key: p.key, name: p.name }))} />;
}
