import { verifyAdminToken } from "./admin-auth.js";

const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store" }
});
const BUCKET = "cod-cloud-private";
const PREFIX = "cod-uploads/";
const MAX_FILE_BYTES = 50 * 1024 * 1024;

function safeName(value) {
  const name = String(value || "upload.bin").split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  return name || "upload.bin";
}

function objectPath(key) {
  if (!key.startsWith(PREFIX) || key.includes("..") || key.startsWith("/") || key.includes("\\\\")) {
    throw new Error("Invalid COD Cloud object key.");
  }
  return key;
}

function storageUrl(env, path = "") {
  const base = String(env.SUPABASE_URL || "").replace(/\\/$/, "");
  return base + "/storage/v1" + path;
}

function storageHeaders(env, extra = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: key, Authorization: "Bearer " + key, ...extra };
}

async function storageRequest(env, path, init = {}) {
  const response = await fetch(storageUrl(env, path), {
    ...init,
    headers: storageHeaders(env, init.headers || {})
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error("Supabase Storage error (" + response.status + "): " + detail.slice(0, 300));
  }
  return response;
}

export async function onRequest({ request, env }) {
  try {
    await verifyAdminToken(request, env);

    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return json({
        ok: true,
        configured: false,
        provider: "Supabase Storage",
        objects: [],
        message: "Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as encrypted Cloudflare Pages environment variables."
      });
    }

    if (request.method === "GET" && !new URL(request.url).searchParams.has("key")) {
      const url = new URL(request.url);
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 100)));
      const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
      const response = await storageRequest(env, "/object/list/" + BUCKET, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prefix: PREFIX,
          limit,
          offset,
          sortBy: { column: "created_at", order: "desc" }
        })
      });
      const rows = await response.json();
      const objects = rows.map(item => ({
        key: PREFIX + item.name,
        size: item.metadata?.size || 0,
        uploaded: item.created_at || item.updated_at || null,
        contentType: item.metadata?.mimetype || "application/octet-stream"
      }));
      return json({
        ok: true,
        configured: true,
        provider: "Supabase Storage",
        bucket: BUCKET,
        objects,
        pageBytes: objects.reduce((sum, item) => sum + item.size, 0),
        offset,
        limit,
        hasMore: rows.length === limit
      });
    }

    if (request.method === "GET" && new URL(request.url).searchParams.has("key")) {
      const key = objectPath(new URL(request.url).searchParams.get("key") || "");
      const encoded = key.split("/").map(encodeURIComponent).join("/");
      const response = await storageRequest(env, "/object/authenticated/" + BUCKET + "/" + encoded);
      return new Response(response.body, {
        headers: {
          "Content-Type": response.headers.get("Content-Type") || "application/octet-stream",
          "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(safeName(key.split("/").pop())),
          "Cache-Control": "private, no-store"
        }
      });
    }

    if (request.method === "PUT") {
      const length = Number(request.headers.get("Content-Length") || 0);
      if (length > MAX_FILE_BYTES) {
        return json({ ok: false, error: "Maximum file size is 50 MB." }, 413);
      }
      const name = safeName(request.headers.get("x-file-name"));
      const key = PREFIX + crypto.randomUUID() + "/" + name;
      const encoded = key.split("/").map(encodeURIComponent).join("/");
      const contentType = request.headers.get("Content-Type") || "application/octet-stream";
      const response = await storageRequest(env, "/object/" + BUCKET + "/" + encoded, {
        method: "POST",
        headers: {
          "Content-Type": contentType,
          "x-upsert": "false"
        },
        body: request.body
      });
      const result = await response.json();
      return json({ ok: true, key, size: length || result.Key ? (length || null) : null, path: result.Key || key }, 201);
    }

    if (request.method === "DELETE") {
      const key = objectPath(new URL(request.url).searchParams.get("key") || "");
      await storageRequest(env, "/object/" + BUCKET, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefixes: [key] })
      });
      return json({ ok: true, deleted: key });
    }

    return json({ ok: false, error: "Method not allowed." }, 405);
  } catch (error) {
    const status = /Invalid COD Cloud object key/.test(error?.message || "") ? 400 : 500;
    return json({ ok: false, error: error?.message || "Storage operation failed." }, status);
  }
}
