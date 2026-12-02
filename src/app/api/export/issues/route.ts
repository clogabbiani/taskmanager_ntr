import { NextResponse, type NextRequest } from "next/server";
import { requireMember } from "@/features/auth/session";
import { romeTime } from "@/features/cron/schedule";
import { exportFileName, issuesCsv } from "@/features/export/csv";
import { loadCsvIssues } from "@/features/export/workspace-export";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * "Esporta issue (CSV)" of Impostazioni → Dati: the issues of one project
 * (`?project=KEY`), archived ones included, read with the session of the user.
 */
export async function GET(request: NextRequest) {
  const member = await requireMember();
  const key = (request.nextUrl.searchParams.get("project") ?? "").toUpperCase();
  if (!/^[A-Z]{2,6}$/.test(key)) return NextResponse.json({ error: "invalid project" }, { status: 400 });

  try {
    const supabase = await createClient();
    const { data: project } = await supabase
      .from("projects")
      .select("id, key")
      .eq("workspace_id", member.workspaceId)
      .eq("key", key)
      .maybeSingle<{ id: string; key: string }>();
    if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });

    const csv = issuesCsv(project.key, await loadCsvIssues(supabase, project.id));
    const name = exportFileName(`taskme-${project.key}`, romeTime(new Date()).date, "csv");
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[export/issues]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "export failed" }, { status: 500 });
  }
}
