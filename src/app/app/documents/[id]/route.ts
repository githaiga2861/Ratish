import { requireWorkspace } from "@/lib/session";
/** Hands over one file after the database has checked access and written the view to the audit log. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, { db } = await requireWorkspace();
  const { data } = /^[0-9a-f-]{36}$/.test(id) ? await db.rpc("open_document", { p_id: id }).maybeSingle<{ file_name: string; mime: string; base64: string }>() : { data: null };
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(data.base64, "base64"), { headers: { "content-type": data.mime, "content-disposition": `${data.mime === "text/plain" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(data.file_name)}`, "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
}
