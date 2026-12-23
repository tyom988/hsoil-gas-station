import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN") ?? "https://hsoil-gas-station.netlify.app";
const adminUserId = (Deno.env.get("HSOIL_ADMIN_USER_ID") ?? "").trim().toLowerCase();

function keyFromSecretMap(name) {
  try {
    const keys = JSON.parse(Deno.env.get(name) ?? "{}");
    return keys.default ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}

const publishableKey = keyFromSecretMap("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceRoleKey = keyFromSecretMap("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "apikey, authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(body, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function validOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === allowedOrigin;
}

async function requireAdmin(request) {
  if (!supabaseUrl || !publishableKey || !serviceRoleKey || !adminUserId) return false;
  if (request.headers.get("apikey") !== publishableKey) return false;

  const authorization = request.headers.get("authorization") ?? "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return false;

  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return false;
  const user = await response.json();
  const verified = Boolean(user.email_confirmed_at);
  return verified && String(user.id ?? "").toLowerCase() === adminUserId;
}

async function rest(path, init = {}) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    console.error("Admin database request failed:", response.status, text.slice(0, 500));
    throw new Error("Database request failed");
  }
  return { data, response };
}

async function listServices() {
  const { data } = await rest("services?select=id,slug,name_hy,name_en,name_ru,description_hy,description_en,description_ru,is_active,sort_order,created_at,updated_at&order=sort_order.asc,name_hy.asc");
  return Array.isArray(data) ? data : [];
}

async function collectRatingStats(services) {
  const stats = new Map();
  for (const service of services) stats.set(String(service.id), { count: 0, total: 0 });
  let totalCount = 0;
  let totalScore = 0;
  let offset = 0;
  const pageSize = 1000;
  while (true) {
    const { data } = await rest(`ratings?select=rating,service_id&order=id.asc&limit=${pageSize}&offset=${offset}`);
    const rows = Array.isArray(data) ? data : [];
    for (const row of rows) {
      const rating = Number(row.rating);
      totalCount += 1;
      totalScore += rating;
      const serviceStats = stats.get(String(row.service_id ?? ""));
      if (serviceStats) {
        serviceStats.count += 1;
        serviceStats.total += rating;
      }
    }
    offset += rows.length;
    if (rows.length < pageSize) break;
  }
  const serviceStats = services.map((service) => {
    const item = stats.get(String(service.id)) ?? { count: 0, total: 0 };
    return { ...service, rating_count: item.count, average_rating: item.count ? Number((item.total / item.count).toFixed(2)) : null };
  });
  return {
    total_count: totalCount,
    average_rating: totalCount ? Number((totalScore / totalCount).toFixed(2)) : null,
    service_stats: serviceStats,
  };
}

function slugify(value) {
  const slug = value.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || `service-${crypto.randomUUID().slice(0, 8)}`;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!validOrigin(request)) return json({ error: "Origin not allowed" }, 403);
  if (!(await requireAdmin(request))) return json({ error: "Administrator access required" }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request" }, 400); }

  try {
    switch (body.action) {
      case "summary": {
        const services = await listServices();
        return json(await collectRatingStats(services));
      }
      case "ratings": {
        const offset = Math.max(0, Math.min(1000000, Math.trunc(Number(body.offset) || 0)));
        const limit = Math.max(1, Math.min(100, Math.trunc(Number(body.limit) || 50)));
        const { data, response } = await rest(`ratings?select=id,rating,service_id,created_at&order=created_at.desc,id.desc&limit=${limit}&offset=${offset}`, { headers: { Prefer: "count=exact" } });
        const contentRange = response.headers.get("content-range") ?? "*/0";
        const total = Number(contentRange.split("/")[1]) || 0;
        return json({ ratings: data ?? [], total, offset, limit });
      }
      case "delete-rating": {
        const id = Number(body.id);
        if (!Number.isSafeInteger(id) || id < 1) return json({ error: "Invalid rating id" }, 400);
        const { data } = await rest(`ratings?id=eq.${id}&select=id`, { method: "DELETE", headers: { Prefer: "return=representation" } });
        if (!Array.isArray(data) || data.length !== 1) return json({ error: "Rating not found" }, 404);
        return json({ ok: true });
      }
      case "services":
        return json({ services: await listServices() });
      case "save-service": {
        const id = typeof body.id === "string" ? body.id : "";
        if (id && !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid service id" }, 400);
        const nameHy = String(body.name_hy ?? "").trim();
        const nameEn = String(body.name_en ?? "").trim();
        const nameRu = String(body.name_ru ?? "").trim();
        const descriptions = ["description_hy", "description_en", "description_ru"];
        const names = [nameHy, nameEn, nameRu];
        if (names.some((value) => !value || value.length > 120)) return json({ error: "Enter all service names (up to 120 characters each)" }, 400);
        const desc = descriptions.map((key) => String(body[key] ?? "").trim());
        if (desc.some((value) => value.length > 240)) return json({ error: "Descriptions must be 240 characters or fewer" }, 400);
        const sortOrder = Number(body.sort_order ?? 0);
        if (!Number.isInteger(sortOrder) || sortOrder < -10000 || sortOrder > 10000) return json({ error: "Invalid sort order" }, 400);
        const service = {
          slug: id ? String(body.slug ?? "") : `${slugify(nameEn)}-${crypto.randomUUID().slice(0, 8)}`,
          name_hy: nameHy,
          name_en: nameEn,
          name_ru: nameRu,
          description_hy: desc[0],
          description_en: desc[1],
          description_ru: desc[2],
          is_active: body.is_active !== false,
          sort_order: sortOrder,
          updated_at: new Date().toISOString(),
        };
        const path = id ? `services?id=eq.${id}&select=*` : "services?select=*";
        const { data } = await rest(path, {
          method: id ? "PATCH" : "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(service),
        });
        if (!Array.isArray(data) || data.length !== 1) return json({ error: "Could not save service" }, 400);
        return json({ service: data[0] });
      }
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (error) {
    console.error("Admin API failed:", error);
    return json({ error: "Could not complete the admin request" }, 500);
  }
});

