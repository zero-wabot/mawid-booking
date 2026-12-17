// ============================================================
//  Mawid — Booking API (Cloudflare Worker + D1)
//  Routes:
//    GET  /api/health
//    GET  /api/config                      -> branding, services, hours, today
//    GET  /api/availability?date=&service=  -> slots for one day
//    POST /api/bookings                    -> create a booking
//    GET  /api/admin/bookings?date=&status=&q=   (x-admin-key)
//    POST /api/admin/bookings/:id          -> {status: pending|confirmed|cancelled}
// ============================================================
import site from "../shared/config.js";

const TZ = "Africa/Cairo";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, x-admin-key",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-max-age": "86400",
};

function send(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...CORS,
    },
  });
}

// ---------- time helpers (all business logic runs in Cairo time) ----------
function nowLocal() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const p = {};
  for (const part of parts) p[part.type] = part.value;
  const hour = p.hour === "24" ? "00" : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${hour}:${p.minute}` };
}

const toMin = (t) => {
  const [h, m] = String(t).split(":").map(Number);
  return h * 60 + m;
};
const fromMin = (m) =>
  String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");

const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const weekdayOf = (s) => new Date(s + "T12:00:00Z").getUTCDay();
const addDays = (s, n) => {
  const d = new Date(s + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// ---------- domain helpers ----------
const serviceById = (id) => site.services.find((s) => s.id === id) || null;

function slotsFor(date, service) {
  const hours = site.hours[String(weekdayOf(date))];
  if (!hours) return [];
  const open = toMin(hours[0]);
  const close = toMin(hours[1]);
  const step = site.slotStep || 30;
  const dur = Math.max(step, (service && service.duration) || step);
  const breaks = (site.breaks || []).map((b) => [toMin(b[0]), toMin(b[1])]);
  const out = [];
  for (let t = open; t + dur <= close; t += step) {
    const clash = breaks.some(([bs, be]) => t < be && t + dur > bs);
    if (!clash) out.push(fromMin(t));
  }
  return out;
}

function normalizePhone(raw) {
  let d = String(raw || "").replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (d.startsWith("0020")) d = d.slice(4);
  else if (d.startsWith("20")) d = d.slice(2);
  else if (d.startsWith("0")) d = d.slice(1);
  return d;
}
const validPhone = (raw) => /^1[0125]\d{8}$/.test(normalizePhone(raw));

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function publicConfig() {
  const now = nowLocal();
  return {
    business: site.business,
    theme: site.theme,
    services: site.services,
    hours: site.hours,
    slotStep: site.slotStep,
    daysAhead: site.daysAhead,
    today: now.date,
    now: now.time,
  };
}

// ---------- handlers ----------
async function availability(url, env) {
  const date = url.searchParams.get("date") || "";
  const service = serviceById(url.searchParams.get("service") || "");
  if (!isDate(date)) return send({ error: "bad_date", message: "التاريخ غير صحيح" }, 400);
  if (!service) return send({ error: "bad_service", message: "الخدمة غير معروفة" }, 400);

  const now = nowLocal();
  const last = addDays(now.date, site.daysAhead - 1);
  if (date < now.date || date > last) return send({ date, slots: [] });

  const all = slotsFor(date, service);
  const { results } = await env.DB.prepare(
    "SELECT time FROM bookings WHERE date = ? AND status IN ('pending','confirmed')"
  )
    .bind(date)
    .all();
  const taken = new Set((results || []).map((r) => r.time));
  const lead = site.leadMinutes ?? 60;
  const cutoff = toMin(now.time) + lead;

  return send({
    date,
    slots: all.map((time) => ({
      time,
      available: !taken.has(time) && !(date === now.date && toMin(time) < cutoff),
    })),
  });
}

async function createBooking(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return send({ error: "bad_json", message: "الطلب غير صالح" }, 400);
  }

  const service = serviceById(body.serviceId);
  if (!service) return send({ error: "bad_service", message: "الخدمة غير معروفة" }, 400);

  const date = String(body.date || "");
  const time = String(body.time || "");
  const name = String(body.name || "").trim().slice(0, 60);
  const notes = String(body.notes || "").trim().slice(0, 300);
  const phone = normalizePhone(body.phone);

  if (!isDate(date)) return send({ error: "bad_date", message: "اختار يوم صحيح" }, 400);
  if (name.length < 3) return send({ error: "bad_name", message: "اكتب الاسم (٣ حروف على الأقل)" }, 400);
  if (!validPhone(body.phone)) return send({ error: "bad_phone", message: "رقم الموبايل مش صح" }, 400);

  const now = nowLocal();
  if (date < now.date || date > addDays(now.date, site.daysAhead - 1))
    return send({ error: "bad_date", message: "اليوم خارج فترة الحجز" }, 400);

  const daySlots = slotsFor(date, service);
  if (!daySlots.includes(time)) return send({ error: "bad_time", message: "الميعاد مش من مواعيد العمل" }, 400);
  if (date === now.date && toMin(time) < toMin(now.time) + (site.leadMinutes ?? 60))
    return send({ error: "too_late", message: "الميعاد ده عدّى، اختار ميعاد تاني" }, 400);

  const limit = site.maxBookingsPerPhonePerDay ?? 2;
  const mine = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM bookings WHERE phone = ? AND date = ? AND status IN ('pending','confirmed')"
  )
    .bind(phone, date)
    .first();
  if (mine && mine.n >= limit)
    return send({ error: "too_many", message: "عندك حجوزات كتير في اليوم ده. كلّم المكان لو محتاج تعديل." }, 429);

  const id = "BK-" + crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const createdAt = new Date().toISOString();

  try {
    await env.DB.prepare(
      `INSERT INTO bookings (id, service_id, service_name, price, date, time, name, phone, notes, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    )
      .bind(id, service.id, service.name, service.price || 0, date, time, name, phone, notes, createdAt)
      .run();
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (msg.includes("UNIQUE")) return send({ error: "slot_taken", message: "الميعاد ده اتحجز قبل ما تخلص. اختار ميعاد تاني." }, 409);
    throw err;
  }

  return send(
    {
      ok: true,
      booking: {
        id,
        service_id: service.id,
        service_name: service.name,
        price: service.price || 0,
        date,
        time,
        name,
        phone,
        status: "pending",
      },
    },
    201
  );
}

async function adminList(url, env) {
  const date = url.searchParams.get("date") || "";
  const status = url.searchParams.get("status") || "";
  const q = (url.searchParams.get("q") || "").trim();

  let sql = "SELECT * FROM bookings WHERE 1 = 1";
  const args = [];
  if (isDate(date)) {
    sql += " AND date = ?";
    args.push(date);
  }
  if (["pending", "confirmed", "cancelled"].includes(status)) {
    sql += " AND status = ?";
    args.push(status);
  }
  if (q) {
    sql += " AND (name LIKE ? OR phone LIKE ? OR id LIKE ?)";
    const like = "%" + q + "%";
    args.push(like, like, like);
  }
  sql += " ORDER BY date ASC, time ASC LIMIT 500";

  const { results } = await env.DB.prepare(sql).bind(...args).all();
  return send({ bookings: results || [], today: nowLocal().date });
}

async function adminSetStatus(id, request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return send({ error: "bad_json" }, 400);
  }
  const status = String(body.status || "");
  if (!["pending", "confirmed", "cancelled"].includes(status))
    return send({ error: "bad_status", message: "حالة غير معروفة" }, 400);

  const row = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first();
  if (!row) return send({ error: "not_found" }, 404);

  try {
    await env.DB.prepare("UPDATE bookings SET status = ? WHERE id = ?").bind(status, id).run();
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (msg.includes("UNIQUE"))
      return send({ error: "slot_conflict", message: "في حجز تاني واخد الميعاد ده، مش هينفع التأكيد." }, 409);
    throw err;
  }
  return send({ ok: true, booking: { ...row, status } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    try {
      if (path === "/" || path === "/api") return send({ ok: true, service: "mawid-booking-api" });
      if (path === "/api/health") return send({ ok: true, now: nowLocal() });
      if (path === "/api/config" && request.method === "GET") return send(publicConfig());
      if (path === "/api/availability" && request.method === "GET") return availability(url, env);

      if (path === "/api/bookings" && request.method === "POST") {
        if (!env.DB) return send({ error: "no_db" }, 500);
        return createBooking(request, env);
      }

      if (path.startsWith("/api/admin/")) {
        const key = request.headers.get("x-admin-key") || url.searchParams.get("key") || "";
        if (!env.ADMIN_KEY || !safeEqual(key, env.ADMIN_KEY))
          return send({ error: "unauthorized", message: "الكود غلط" }, 401);

        if (path === "/api/admin/bookings" && request.method === "GET") return adminList(url, env);

        const m = path.match(/^\/api\/admin\/bookings\/([A-Za-z0-9_-]+)$/);
        if (m && request.method === "POST") return adminSetStatus(m[1], request, env);
      }

      return send({ error: "not_found" }, 404);
    } catch (err) {
      return send({ error: "server_error", message: String((err && err.message) || err) }, 500);
    }
  },
};
