// Telegram webhook endpoint for COD Admin Bot.
// Cloudflare Pages secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET,
// COD_ADMIN_CHAT_ID. The admin chat ID is compared server-side only.
export async function onRequest({ request, env }) {
  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
    return Response.json({ ok: false, error: "Telegram bot is not configured" }, { status: 503 });
  }
  const suppliedSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
  if (suppliedSecret !== env.TELEGRAM_WEBHOOK_SECRET) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let update;
  try { update = await request.json(); }
  catch { return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 }); }

  const message = update.message;
  const chatId = message?.chat?.id;
  const command = String(message?.text || "").trim().split(/\\s+/)[0].toLowerCase();
  if (!chatId || !command) return Response.json({ ok: true });

  const isAdmin = Boolean(env.COD_ADMIN_CHAT_ID) &&
    String(chatId) === String(env.COD_ADMIN_CHAT_ID);
  let reply;

  if (command === "/start") {
    reply = "Welcome to Clash of Donations Admin Bot.\\n\\nWebhook connected. Send /id to view your chat ID, /help for commands.";
  } else if (command === "/id") {
    reply = "Your chat ID: " + chatId + "\\nKeep this private. Add it to Cloudflare as COD_ADMIN_CHAT_ID to enable admin verification.";
  } else if (command === "/help") {
    reply = [
      "COD Admin Bot",
      "/start - Start the bot",
      "/id - Show your chat ID",
      "/admin - Open admin status (authorized admin only)",
      "/help - Show commands",
      "",
      "Clan approvals and database actions are not active until the Supabase workflow is connected."
    ].join("\\n");
  } else if (command === "/admin") {
    if (!env.COD_ADMIN_CHAT_ID) {
      reply = "Admin verification is not configured yet. Add the COD_ADMIN_CHAT_ID secret in Cloudflare Pages settings, then redeploy.";
    } else if (!isAdmin) {
      reply = "Access denied. This Telegram account is not registered as a COD administrator.";
    } else {
      reply = [
        "COD ADMIN ACCESS VERIFIED",
        "",
        "Admin identity: verified",
        "Bot webhook: connected",
        "Clan database: not connected",
        "Pending clan requests: unavailable",
        "",
        "Next setup: connect Supabase before enabling clan approvals or management actions."
      ].join("\\n");
    }
  } else {
    reply = isAdmin
      ? "Admin verified. Use /admin to view COD admin setup status."
      : "I received your message. Use /help for available commands.";
  }

  const telegramResponse = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: reply })
  });
  if (!telegramResponse.ok) {
    return Response.json({ ok: false, error: "Telegram sendMessage failed" }, { status: 502 });
  }
  return Response.json({ ok: true });
}
