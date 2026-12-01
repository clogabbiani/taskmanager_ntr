import { NextResponse } from "next/server";
import { requireMember } from "@/features/auth/session";
import { romeTime } from "@/features/cron/schedule";
import { exportFileName } from "@/features/export/csv";
import { buildWorkspaceExport } from "@/features/export/workspace-export";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * "Esporta tutto (JSON)" of Impostazioni → Dati (CLAUDE.md §6.5). Built with
 * the session of the user: RLS decides what ends up in the file, so a private
 * project appears only to its members.
 */
export async function GET() {
  const member = await requireMember();
  try {
    const supabase = await createClient();
    const data = await buildWorkspaceExport(supabase, member.workspaceId, "user");
    const name = exportFileName("taskme", romeTime(new Date()).date, "json");
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[export/workspace]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "export failed" }, { status: 500 });
  }
}
