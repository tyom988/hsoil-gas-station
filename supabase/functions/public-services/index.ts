import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN") ?? "https://hsoil-gas-station.netlify.app";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function keyFromSecretMap(name) {
  try {
    const keys = JSON.parse(Deno.env.get(name) ?? "{}");
    return keys.default ?? Object.values(keys)[0];
  } catch { return undefined; }
}

const publishableKey = keyFromSecretMap("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceRoleKey = keyFromSecretMap("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function json(body, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const origin = request.headers.get("origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Origin not allowed" }, 403);
  if (!supabaseUrl || !serviceRoleKey || !publishableKey) return json({ error: "Function is not configured" }, 503);
  if (request.headers.get("apikey") !== publishableKey) return json({ error: "Unauthorized" }, 401);

  const response = await fetch(`${supabaseUrl}/rest/v1/services?select=id,name_hy,name_en,name_ru,description_hy,description_en,description_ru&is_active=eq.true&order=sort_order.asc,name_hy.asc`, {
    headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
  });
  if (!response.ok) {
    console.error("Could not load public services:", response.status, (await response.text()).slice(0, 400));
    return json({ error: "Could not load services" }, 500);
  }
  const services = await response.json();
  if (!Array.isArray(services)) return json({ error: "Invalid service data" }, 500);

  const aggregates = new Map();
  let offset = 0;
  const pageSize = 1000;
  while (true) {
    const ratingsResponse = await fetch(`${supabaseUrl}/rest/v1/ratings?select=rating,service_id&service_id=not.is.null&order=id.asc&limit=${pageSize}&offset=${offset}`, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
    });
    if (!ratingsResponse.ok) {
      console.error("Could not load public rating averages:", ratingsResponse.status);
      return json({ error: "Could not load service ratings" }, 500);
    }
    const rows = await ratingsResponse.json();
    for (const row of rows) {
      const item = aggregates.get(String(row.service_id)) ?? { count: 0, total: 0 };
      item.count += 1;
      item.total += Number(row.rating);
      aggregates.set(String(row.service_id), item);
    }
    offset += rows.length;
    if (rows.length < pageSize) break;
  }

  const result = services.map((service) => {
    const item = aggregates.get(String(service.id)) ?? { count: 0, total: 0 };
    return { ...service, rating_count: item.count, average_rating: item.count ? Number((item.total / item.count).toFixed(2)) : null };
  });
  return json({ services: result });
});

