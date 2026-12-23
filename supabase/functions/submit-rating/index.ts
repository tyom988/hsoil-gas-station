import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN") ?? "https://hsoil-gas-station.netlify.app";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function keyFromSecretMap(name) {
  try {
    const keys = JSON.parse(Deno.env.get(name) ?? "{}");
    return keys.default ?? Object.values(keys)[0];
  } catch { return undefined; }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });

  const origin = request.headers.get("origin");
  if (origin && origin !== allowedOrigin) return Response.json({ error: "Origin not allowed" }, { status: 403, headers: corsHeaders });

  let payload;
  try { payload = await request.json(); }
  catch { return Response.json({ error: "Invalid request" }, { status: 400, headers: corsHeaders }); }

  const rating = Number(payload.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return Response.json({ error: "Rating must be from 1 to 5" }, { status: 400, headers: corsHeaders });
  }
  const serviceId = payload.service_id == null || payload.service_id === "" ? null : String(payload.service_id);
  if (serviceId && !/^[0-9a-f-]{36}$/i.test(serviceId)) {
    return Response.json({ error: "Invalid service" }, { status: 400, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = keyFromSecretMap("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = keyFromSecretMap("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !publishableKey || !serviceRoleKey) {
    return Response.json({ error: "Supabase setup is incomplete" }, { status: 500, headers: corsHeaders });
  }
  if (request.headers.get("apikey") !== publishableKey) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
  }

  const record = { rating, service_id: serviceId };
  if (serviceId) {
    const serviceCheck = await fetch(`${supabaseUrl}/rest/v1/services?id=eq.${encodeURIComponent(serviceId)}&is_active=eq.true&select=id&limit=1`, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
    });
    if (!serviceCheck.ok) {
      console.error("Could not validate rating service:", serviceCheck.status);
      return Response.json({ error: "Could not validate service" }, { status: 500, headers: corsHeaders });
    }
    const services = await serviceCheck.json();
    if (!Array.isArray(services) || services.length !== 1) {
      return Response.json({ error: "Service is unavailable" }, { status: 400, headers: corsHeaders });
    }
  }

  const saved = await fetch(`${supabaseUrl}/rest/v1/ratings`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(record),
  });
  if (!saved.ok) {
    console.error("Could not save rating:", await saved.text());
    return Response.json({ error: "Could not save rating" }, { status: 500, headers: corsHeaders });
  }

  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const chatId = Deno.env.get("TELEGRAM_CHAT_ID");
  if (!botToken || !chatId) return Response.json({ ok: true, telegramSent: false }, { headers: corsHeaders });

  let telegramSent = false;
  try {
    const sent = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: `HS OIL-ի նոր գնահատականը՝ ${"⭐".repeat(rating)} (${rating}/5)` }),
    });
    telegramSent = sent.ok;
    if (!sent.ok) console.error("Telegram notification failed:", await sent.text());
  } catch (error) { console.error("Telegram request failed:", error); }

  return Response.json({ ok: true, telegramSent }, { headers: corsHeaders });
});

