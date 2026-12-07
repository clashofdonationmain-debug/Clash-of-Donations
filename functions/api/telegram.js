// Telegram webhook endpoint for COD Admin Bot.
// Cloudflare Pages route: POST /api/telegram
// Required Pages secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET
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
  try {
    update = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const message = update.message;
  const chatId = message?.chat?.id;
  const text = String(message?.text || "").trim();
  if (!chatId || !text) return Response.json({ ok: true });

  let reply;
  if (text === "/start" || text.startsWith("/start ")) {
    reply = [
      "Welcome to Clash of Donations Admin Bot.",
      "",
      "The bot webhook is connected.",
      "Send /id to view this chat ID.",
      "Send /help to see available setup commands.",
      "",
      "Admin approval and clan-management actions are not enabled yet."
    ].join("\n");
  } else if (text === "/id") {
    reply = "This chat ID: " + chatId + "\nKeep it private and use it only for COD admin setup.";
  } else if (text === "/help") {
    reply = [
      "COD Admin Bot commands:",
      "/start - Start the bot",
      "/id - Show this chat ID",
      "/help - Show this help",
      "",
      "Clan approval and database controls are coming after secure admin verification is configured."
    ].join("\n");
  } else {
    reply = "I received your message. Use /help for the available commands.";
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
