// One-time setup helper for the COD Telegram webhook.
// Open /api/telegram-setup in a browser, enter TELEGRAM_WEBHOOK_SECRET,
// and submit. The bot token never leaves the Cloudflare server.
export async function onRequest({ request, env }) {
  if (request.method === "GET") {
    return new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>COD Telegram Setup</title><body style="font:16px system-ui;max-width:520px;margin:40px auto;padding:20px;background:#0b1020;color:#eef"><h2>COD Telegram Bot Setup</h2><p>Enter the value you saved as <b>TELEGRAM_WEBHOOK_SECRET</b>. Never enter your BotFather token here.</p><form id="f"><input id="s" type="password" autocomplete="off" placeholder="Webhook secret" required style="box-sizing:border-box;width:100%;padding:14px"><button style="margin-top:12px;padding:12px 18px">Connect bot</button></form><pre id="r"></pre><script>document.getElementById('f').addEventListener('submit',async e=>{e.preventDefault();const r=await fetch('/api/telegram-setup',{method:'POST',headers:{'X-COD-Setup-Secret':document.getElementById('s').value}});document.getElementById('r').textContent=await r.text()})</script></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
    return Response.json({ ok: false, error: "Telegram secrets are missing" }, { status: 503 });
  }
  const supplied = request.headers.get("X-COD-Setup-Secret") || "";
  if (supplied !== env.TELEGRAM_WEBHOOK_SECRET) {
    return Response.json({ ok: false, error: "Incorrect setup secret" }, { status: 401 });
  }
  const response = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/setWebhook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: "https://clash-of-donations.pages.dev/api/telegram",
      secret_token: env.TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ["message", "callback_query"]
    })
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    return Response.json({ ok: false, error: "Telegram rejected webhook setup" }, { status: 502 });
  }
  return Response.json({ ok: true, message: "Telegram webhook connected. Open your bot and send /start." });
}
