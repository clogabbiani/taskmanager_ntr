import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ATTACHMENTS_BUCKET, SIGNED_URL_SECONDS } from "@/features/attachments/files";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Stable address of an attachment (used by links written in comments): checks
 * that the signed-in user can read it (RLS + Storage policy, no elevated key)
 * and redirects to a signed URL valid for one hour. `?download=1` asks the
 * browser to save the file under its original name.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse(null, { status: 404 });

  const supabase = await createClient();
  const { data: attachment } = await supabase
    .from("attachments")
    .select("storage_path, file_name")
    .eq("id", id)
    .maybeSingle<{ storage_path: string; file_name: string }>();
  if (!attachment) return new NextResponse(null, { status: 404 });

  const download = request.nextUrl.searchParams.get("download") === "1";
  const { data, error } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .createSignedUrl(attachment.storage_path, SIGNED_URL_SECONDS, download ? { download: attachment.file_name } : {});
  if (error || !data) return new NextResponse(null, { status: 404 });

  const response = NextResponse.redirect(data.signedUrl, 307);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
