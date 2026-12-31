// 臨時檢查用，確認後刪除。不回傳任何內容，只有版本標記與筆數。
import { del, get, put } from "@vercel/blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const read = async (path: string) => {
  const r = await get(path, { access: "private", useCache: false });
  if (!r || r.statusCode !== 200) return null;
  const text = await new Response(r.stream).text();
  return { text, etag: r.blob.etag, encoding: r.headers.get("content-encoding"), uploadedAt: r.blob.uploadedAt };
};

export async function GET() {
  if (process.env.VERCEL_ENV !== "preview") return new Response(null, { status: 404 });
  const out: Record<string, unknown> = {};
  try {
    const s = await read("photo-sync/state.json");
    if (s) {
      const d = JSON.parse(s.text);
      out.state = {
        etag: s.etag, encoding: s.encoding, uploadedAt: s.uploadedAt, bytes: s.text.length,
        photos: Object.keys(d.photos).length, products: Object.keys(d.products).length, deleted: Object.keys(d.deleted).length,
      };
    } else out.state = null;
  } catch (e) {
    out.stateError = String(e);
  }
  for (const [name, size] of [["small", 10], ["large", 100_000]] as const) {
    const path = `photo-sync-diag/${name}.json`;
    try {
      const body = JSON.stringify({ x: "測試abc ".repeat(size) });
      const o = { access: "private", contentType: "application/json", addRandomSuffix: false, cacheControlMaxAge: 60, allowOverwrite: true } as const;
      const w = await put(path, body, o);
      const r = await read(path);
      const attempt = (etag: string) => put(path, body, { ...o, ifMatch: etag }).then(() => "ok", (e) => String(e));
      out[name] = {
        putEtag: w.etag, getEtag: r?.etag, encoding: r?.encoding,
        withGetEtag: await attempt(r?.etag ?? ""),
        withStrongEtag: await attempt((r?.etag ?? "").replace(/^W\//, "")),
      };
    } catch (e) {
      out[name] = String(e);
    } finally {
      await del(path).catch(() => {});
    }
  }
  return Response.json(out);
}
