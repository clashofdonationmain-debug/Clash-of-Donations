// Cloudflare Pages Function: POST /command-center/recognize
// Provider-neutral OpenAI-compatible vision adapter. All provider credentials stay server-side.
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export async function onRequestPost({ request, env }) {
  const expectedToken = env.COC_AI_ACCESS_TOKEN;
  const suppliedToken = request.headers.get("authorization") || "";
  if (!expectedToken || suppliedToken !== `Bearer ${expectedToken}`) {
    return json({ error: "Unauthorized. Configure the Command Center access token." }, 401);
  }

  if (!env.COC_AI_VISION_URL || !env.COC_AI_VISION_KEY || !env.COC_AI_VISION_MODEL) {
    return json({ error: "Vision provider is not configured. Add COC_AI_VISION_URL, COC_AI_VISION_KEY and COC_AI_VISION_MODEL as Cloudflare secrets/variables." }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  const { imageBase64, mimeType } = body || {};
  if (typeof imageBase64 !== "string" || !ALLOWED_TYPES.has(mimeType)) {
    return json({ error: "Provide a PNG, JPG or WEBP image as imageBase64 and mimeType." }, 400);
  }

  const cleanBase64 = imageBase64.replace(/^data:image\/(png|jpeg|webp);base64,/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return json({ error: "Image data is not valid base64." }, 400);
  }
  const estimatedBytes = Math.floor(cleanBase64.length * 3 / 4);
  if (!estimatedBytes || estimatedBytes > MAX_IMAGE_BYTES) {
    return json({ error: "Image must be smaller than 5 MB." }, 413);
  }

  let providerUrl;
  try {
    providerUrl = new URL(env.COC_AI_VISION_URL);
    if (providerUrl.protocol !== "https:") throw new Error("HTTPS required");
  } catch {
    return json({ error: "COC_AI_VISION_URL must be a valid HTTPS endpoint." }, 500);
  }

  const prompt = [
    "Analyze this Clash of Clans game screenshot for informational recognition only.",
    "Do not provide instructions to automate gameplay, control the game, send troops, or perform attacks.",
    "Return ONLY valid JSON with this schema:",
    '{"screenType":"village|home|army|profile|clan_chat|war|raid|unknown","baseElements":[{"name":"string","confidence":0.0}],"troops":[{"name":"string","count":null,"confidence":0.0}],"heroes":[{"name":"string","level":null,"confidence":0.0}],"spells":[{"name":"string","count":null,"confidence":0.0}],"confidence":0.0,"notes":["string"]}.',
    "Never guess unreadable labels or counts. Use empty arrays and explain uncertainty in notes."
  ].join(" ");

  let providerResponse;
  try {
    providerResponse = await fetch(providerUrl.toString(), {
      method: "POST",
      headers: {
        "authorization": `Bearer ${env.COC_AI_VISION_KEY}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: env.COC_AI_VISION_MODEL,
        temperature: 0.1,
        max_tokens: 1200,
        response_format: { type: "json_object" },
        messages: [{
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${cleanBase64}` } }
          ]
        }]
      })
    });
  } catch {
    return json({ error: "Could not reach the configured vision provider." }, 502);
  }

  if (!providerResponse.ok) {
    return json({ error: `Vision provider returned HTTP ${providerResponse.status}.` }, 502);
  }

  let providerData;
  try {
    providerData = await providerResponse.json();
  } catch {
    return json({ error: "Vision provider returned an unreadable response." }, 502);
  }

  const message = providerData?.choices?.[0]?.message?.content;
  if (typeof message !== "string") {
    return json({ error: "Vision provider response did not contain a text result." }, 502);
  }

  let result;
  try {
    const cleaned = message.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    result = JSON.parse(cleaned);
  } catch {
    return json({ error: "Vision provider did not return valid JSON. Try another screenshot." }, 502);
  }

  const list = (value) => Array.isArray(value) ? value.slice(0, 40) : [];
  const safeConfidence = (value) => Number.isFinite(Number(value))
    ? Math.max(0, Math.min(1, Number(value))) : 0;

  return json({
    screenType: typeof result.screenType === "string" ? result.screenType.slice(0, 40) : "unknown",
    baseElements: list(result.baseElements),
    troops: list(result.troops),
    heroes: list(result.heroes),
    spells: list(result.spells),
    confidence: safeConfidence(result.confidence),
    notes: list(result.notes).filter(x => typeof x === "string").map(x => x.slice(0, 240))
  });
}

export async function onRequest({ request }) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "allow": "POST, OPTIONS" } });
  }
  return json({ error: "Method not allowed." }, 405);
}
