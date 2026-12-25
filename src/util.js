// Vaqt (Toshkent, UTC+5, yozgi vaqt yo'q), masofa, formatlash va D1 yordamchilari.

export const TZ_OFFSET_MIN = 300;
const MIN = 60_000;
export const DAY_SHORT = ['', 'Du', 'Se', 'Cho', 'Pa', 'Ju', 'Sha', 'Ya'];
export const DAY_LONG = ['', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];

/** Hozirgi vaqt (ms). FAKE_NOW faqat testlarda beriladi. */
export const nowMs = (env) => (env.FAKE_NOW ? Date.parse(env.FAKE_NOW) : Date.now());

/** UTC ms → mahalliy {date:'YYYY-MM-DD', min: kun daqiqasi, dow: 1..7} */
export function local(ms) {
  const d = new Date(ms + TZ_OFFSET_MIN * MIN);
  return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: ((d.getUTCDay() + 6) % 7) + 1 };
}
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dowOf = (date) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** mahalliy sana + daqiqa → UTC ms */
export const localToMs = (date, min) => Date.parse(`${date}T00:00:00Z`) + (min - TZ_OFFSET_MIN) * MIN;
/** «Kelmadi» hisoblanadigan birinchi kun: bot ishga tushgan kun yoki xodim qo'shilgan kun. */
export const countFrom = (settings, emp) => {
  const added = emp.created_at ? new Date(Date.parse(emp.created_at) + TZ_OFFSET_MIN * MIN).toISOString().slice(0, 10) : '2000-01-01';
  return added > settings.startDate ? added : settings.startDate;
};
export const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export function hhmm(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export const timeOf = (isoStr) => hhmm(local(Date.parse(isoStr)).min);
export function ddmm(date) {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}
export const ddmmShort = (date) => ddmm(date).slice(0, 5);

export function parseHHMM(s) {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(s || '');
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

export function duration(min) {
  min = Math.max(0, Math.round(min));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} daqiqa`;
  return m ? `${h} soat ${m} daqiqa` : `${h} soat`;
}

/** "1,2,3,4,5" → "Du–Ju" ; "1,3,5" → "Du, Cho, Ju" */
export function daysLabel(days) {
  const list = parseDays(days);
  if (list.length === 7) return 'Har kuni';
  const parts = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    parts.push(j - i >= 2 ? `${DAY_SHORT[list[i]]}–${DAY_SHORT[list[j]]}` : list.slice(i, j + 1).map((d) => DAY_SHORT[d]).join(', '));
    i = j;
  }
  return parts.join(', ');
}
export const parseDays = (days) => String(days || '').split(',').map(Number).filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);

/** "Du-Ju", "Du-Sh", "har kuni", "Du,Cho,Ju", "1-5" → "1,2,3,4,5" */
export function parseDaysSpec(spec) {
  const s = String(spec || '').toLowerCase().replace(/[‘’ʻʼ`']/g, '').replace(/\s+/g, '');
  if (!s) return null;
  if (s === 'harkuni' || s === 'hammakun') return '1,2,3,4,5,6,7';
  const names = { du: 1, se: 2, cho: 3, ch: 3, pa: 4, ju: 5, sha: 6, sh: 6, ya: 7 };
  const tok = (t) => (/^[1-7]$/.test(t) ? +t : names[t] ?? null);
  const out = new Set();
  for (const part of s.split(',')) {
    const r = part.split(/[-–—]/);
    if (r.length === 1) { const d = tok(r[0]); if (!d) return null; out.add(d); }
    else if (r.length === 2) {
      const a = tok(r[0]), b = tok(r[1]);
      if (!a || !b || b < a) return null;
      for (let d = a; d <= b; d++) out.add(d);
    } else return null;
  }
  return [...out].sort((a, b) => a - b).join(',');
}

export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6_371_000, rad = Math.PI / 180;
  const dp = (lat2 - lat1) * rad, dl = (lon2 - lon1) * rad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
export const fmtDistance = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

/** Telefon → +998XXXXXXXXX (yoki null) */
export function normPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 9) d = `998${d}`;
  if (d.length === 12 && d.startsWith('998')) return `+${d}`;
  if (d.length >= 10 && d.length <= 15 && !String(raw).trim().startsWith('0')) return `+${d}`;
  return null;
}
export function fmtPhone(p) {
  if (!p) return '—';
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(p);
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p;
}

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** "Rahimova Barno Demo qizi" → "Rahimova Barno" (tugmalar uchun qisqa) */
export function shortName(full) {
  const p = String(full || '').trim().split(/\s+/);
  return p.slice(0, 2).join(' ');
}

// ---------- D1 ----------
export const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
export const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
export const run = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).run();

export async function getSettings(env) {
  const rows = await all(env, 'SELECT key, value FROM settings');
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    zoneName: s.zone_name || 'PDP University',
    lat: +s.zone_lat, lon: +s.zone_lon, radius: +s.zone_radius_m || 120,
    maxAccuracy: +s.max_accuracy_m || 150, grace: +s.grace_min || 0,
    requireGps: s.require_gps !== '0', reportDelay: +s.report_delay_min || 15,
    startDate: s.start_date || '2000-01-01',
  };
}
export const setSetting = (env, key, value) =>
  run(env, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));

// ---------- sessiya (ko'p bosqichli suhbatlar) ----------
export async function getSession(env, uid) {
  const r = await one(env, 'SELECT state, data FROM sessions WHERE telegram_id = ?', uid);
  return r ? { state: r.state, data: r.data ? JSON.parse(r.data) : {} } : { state: null, data: {} };
}
export const setSession = (env, uid, state, data = {}) =>
  run(env, `INSERT INTO sessions (telegram_id, state, data, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(telegram_id) DO UPDATE SET state = excluded.state, data = excluded.data, updated_at = excluded.updated_at`,
  uid, state, JSON.stringify(data), iso(nowMs(env)));
export const clearSession = (env, uid) => run(env, 'DELETE FROM sessions WHERE telegram_id = ?', uid);
