// Cloudflare Pages Function: returns verified clan rows from the COD API worker.
export async function onRequest({ request, env }) {
  if (!env.COD_API_BASE) {
    return Response.json({ clans: [], configured: false }, { headers: { "Cache-Control": "no-store" } });
  }
  const url = new URL("/clans", env.COD_API_BASE);
  const upstream = await fetch(url.toString(), {
    headers: { "Accept": "application/json", "Authorization": `Bearer ${env.COD_PUBLIC_READ_TOKEN || ""}` }
  });
  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}
