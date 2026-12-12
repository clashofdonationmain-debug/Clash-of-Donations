import { verifyAdminToken } from "./admin-auth.js";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" }
});
const PREFIX = "cod-uploads/";

function safeName(value) {
  const name = String(value || "upload.bin").split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  return name || "upload.bin";
}

export async function onRequest({ request, env }) {
  try {
    await verifyAdminToken(request, env);
    if (!env.COD_CLOUD_STORAGE) {
      return json({
        ok: true,
        configured: false,
        provider: "Cloudflare R2",
        objects: [],
        message: "R2 is not connected yet. Add an R2 bucket binding named COD_CLOUD_STORAGE to the COD Pages project."
      });
    }

    if (request.method === "GET" && !new URL(request.url).searchParams.has("key")) {
      const url = new URL(request.url);
      const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get("limit") || 100)));
      const cursor = url.searchParams.get("cursor") || undefined;
      const result = await env.COD_CLOUD_STORAGE.list({ prefix: PREFIX, limit, cursor });
      const objects = result.objects.map(object => ({
        key: object.key,
        size: object.size,
        uploaded: object.uploaded,
        etag: object.etag
      }));
      return json({
        ok: true,
        configured: true,
        provider: "Cloudflare R2",
        objects,
        pageBytes: objects.reduce((sum, item) => sum + item.size, 0),
        truncated: result.truncated,
        cursor: result.truncated ? result.cursor : null
      });
    }

    if (request.method === "GET" && new URL(request.url).searchParams.has("key")) {
      const url = new URL(request.url);
      const key = url.searchParams.get("key") || "";
      if (!key.startsWith(PREFIX) || key.includes("..")) {
        return json({ ok: false, error: "Invalid COD Cloud object key." }, 400);
      }
      const object = await env.COD_CLOUD_STORAGE.get(key);
      if (!object) return json({ ok: false, error: "File not found." }, 404);
      const filename = safeName(key.split("/").pop());
      return new Response(object.body, {
        headers: {
          "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
          "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(filename),
          "Cache-Control": "private, no-store"
        }
      });
    }
    if (request.method === "PUT") {
      const name = safeName(request.headers.get("x-file-name"));
      const key = PREFIX + crypto.randomUUID() + "/" + name;
      const contentType = request.headers.get("Content-Type") || "application/octet-stream";
      const object = await env.COD_CLOUD_STORAGE.put(key, request.body, {
        httpMetadata: { contentType }
      });
      return json({ ok: true, key, size: object.size, etag: object.etag }, 201);
    }

    if (request.method === "DELETE") {
      const url = new URL(request.url);
      const key = url.searchParams.get("key") || "";
      if (!key.startsWith(PREFIX) || key.includes("..")) {
        return json({ ok: false, error: "Invalid COD Cloud object key." }, 400);
      }
      await env.COD_CLOUD_STORAGE.delete(key);
      return json({ ok: true, deleted: key });
    }

    return json({ ok: false, error: "Method not allowed." }, 405);
  } catch (error) {
    return json({ ok: false, error: error?.message || "Storage operation failed." }, 401);
  }
}
