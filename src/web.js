// Web admin panel: sahifa (/) va JSON API (/api/*). Kirish — Telegram bot orqali tasdiq (parolsiz).
import {
  one, all, run, iso, nowMs, local, addDays, hhmm, timeOf, parseHHMM, daysLabel, parseDaysSpec, normPhone, fmtPhone,
  getSettings, setSetting,
} from './util.js';
import { send } from './tg.js';
import { tg } from './tg.js';
import { EMP_SELECT, empById, dayData, REQUEST_KINDS, REJECT_LABEL } from './shifts.js';
import { decideRequest, monthData, monthXlsx } from './admin.js';
import { PANEL_HTML } from './panel.js';

const SESSION_DAYS = 30;
const LOGIN_TTL_MS = 10 * 60_000;

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});
const fail = (error, status = 400) => json({ error }, status);

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

function readCookie(req, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}
/** Sessiya: cookie yoki (Telegram ichida) Authorization: Bearer */
function sessionToken(req) {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization') || '');
  return m ? m[1] : readCookie(req, 'pdp_s');
}

/** Telegram WebApp initData tekshiruvi (core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app). */
export async function verifyInitData(initData, botToken, now) {
  if (!initData || !botToken) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  const enc = new TextEncoder();
  const hmac = async (key, data) => crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(data));
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const sig = hex(await hmac(new Uint8Array(secret), check));
  if (sig.length !== hash.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff) return null;
  const authDate = Number(p.get('auth_date')) * 1000;
  if (!authDate || now - authDate > 86_400_000) return null;
  try { return JSON.parse(p.get('user') || '{}').id || null; } catch { return null; }
}

const sessionCookie = (value, maxAge) => `pdp_s=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

export function deviceLabel(ua = '') {
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'qurilma';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /YaBrowser/.test(ua) ? 'Yandex'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'Brauzer';
  return `${br} · ${os}`;
}

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'self'; script-src 'unsafe-inline' https://telegram.org; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors https://web.telegram.org; base-uri 'none'; form-action 'none'",
};

export async function handleWeb(req, env, url) {
  const now = nowMs(env);
  const { pathname: path } = url;
  const method = req.method;
  if (path === '/') return method === 'GET' ? new Response(PANEL_HTML, { headers: PAGE_HEADERS }) : fail('Not found', 404);

  // O'zgartiruvchi so'rovlar faqat JSON (boshqa saytdan forma yuborib bo'lmaydi — CSRF himoyasi)
  if (method !== 'GET' && !(req.headers.get('content-type') || '').startsWith('application/json')) return fail('JSON kerak', 415);
  const body = method === 'GET' ? {} : await req.json().catch(() => ({}));

  try {
    // ---------------- kirish
    if (path === '/api/login/poll' && method === 'POST') {
      const nonce = String(body.nonce || '');
      if (!/^[a-f0-9]{32}$/.test(nonce)) return fail('Noto\'g\'ri so\'rov');
      const row = await one(env, 'SELECT * FROM web_logins WHERE nonce = ?', nonce);
      if (!row || now - Date.parse(row.created_at) > LOGIN_TTL_MS) return json({ status: 'expired' });
      if (row.status !== 'approved') return json({ status: row.status });
      const used = await run(env, "UPDATE web_logins SET status = 'used' WHERE nonce = ? AND status = 'approved'", nonce);
      if (!used.meta.changes) return json({ status: 'used' });
      const token = randHex(32);
      await run(env, 'INSERT INTO web_sessions (token_hash, telegram_id, created_at, expires_at) VALUES (?,?,?,?)',
        await sha256(token), row.telegram_id, iso(now), iso(now + SESSION_DAYS * 86_400_000));
      return json({ status: 'ok' }, 200, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86_400) });
    }
    if (path === '/api/login/tg' && method === 'POST') {
      // Telegram ichida (Mini App) ochilganda: initData imzosini bot tokeni bilan tekshiramiz
      const uid = await verifyInitData(String(body.initData || ''), env.BOT_TOKEN, now);
      if (!uid) return fail('Telegram ma\'lumoti tasdiqlanmadi', 403);
      if (!(await one(env, 'SELECT 1 AS x FROM admins WHERE telegram_id = ?', uid))) return fail('Siz admin emassiz', 403);
      const token = randHex(32);
      await run(env, 'INSERT INTO web_sessions (token_hash, telegram_id, created_at, expires_at) VALUES (?,?,?,?)',
        await sha256(token), uid, iso(now), iso(now + SESSION_DAYS * 86_400_000));
      return json({ status: 'ok', token }, 200, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86_400) });
    }
    if (path === '/api/logout' && method === 'POST') {
      const token = sessionToken(req);
      if (token) await run(env, 'DELETE FROM web_sessions WHERE token_hash = ?', await sha256(token));
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
    }

    // ---------------- sessiya
    const token = sessionToken(req);
    const me = token && await one(env, `SELECT s.telegram_id, a.full_name FROM web_sessions s JOIN admins a ON a.telegram_id = s.telegram_id
      WHERE s.token_hash = ? AND s.expires_at > ?`, await sha256(token), iso(now));
    if (!me) return fail('Kirish kerak', 401);

    let m;
    if (path === '/api/me') return json({ name: me.full_name || 'Admin', telegram_id: me.telegram_id, bot: env.BOT_USERNAME, today: local(now).date });
    if (path === '/api/meta') return json(await meta(env, me));
    if (path === '/api/day') return json(await dayJson(env, url.searchParams.get('date') || local(now).date, now));

    // ---------------- xodimlar
    if (path === '/api/employees' && method === 'GET') {
      const rows = await all(env, `${EMP_SELECT} WHERE e.active = 1 ORDER BY e.full_name`);
      return json(rows.map(empJson));
    }
    if (path === '/api/employees' && method === 'POST') {
      const v = await validateEmployee(env, body, null);
      if (v.error) return fail(v.error);
      const max = await one(env, "SELECT MAX(CAST(substr(code, 5) AS INTEGER)) AS n FROM employees WHERE code LIKE 'EMP-%'");
      const code = `EMP-${String((max?.n || 0) + 1).padStart(4, '0')}`;
      const r = await run(env, 'INSERT INTO employees (code, full_name, phone, position, department_id, schedule_id, created_at) VALUES (?,?,?,?,?,?,?)',
        code, v.full_name, v.phone, v.position, v.department_id, v.schedule_id, iso(now));
      return json(empJson(await empById(env, r.meta.last_row_id)));
    }
    if ((m = /^\/api\/employees\/(\d+)$/.exec(path))) {
      const cur = await empById(env, +m[1]);
      if (!cur || !cur.active) return fail('Xodim topilmadi', 404);
      if (method === 'PUT') {
        const v = await validateEmployee(env, body, cur.id);
        if (v.error) return fail(v.error);
        const unbind = cur.telegram_id && cur.phone !== v.phone; // raqam o'zgarsa — eski akkaunt uziladi
        await run(env, `UPDATE employees SET full_name = ?, phone = ?, position = ?, department_id = ?, schedule_id = ?
          ${unbind ? ', telegram_id = NULL, telegram_username = NULL, registered_at = NULL' : ''} WHERE id = ?`,
        v.full_name, v.phone, v.position, v.department_id, v.schedule_id, cur.id);
        const upd = await empById(env, cur.id);
        if (!unbind && upd.telegram_id && cur.schedule_id !== upd.schedule_id && upd.start_min != null) {
          await send(env, upd.telegram_id, `🗓 <b>Ish jadvalingiz yangilandi</b>\n\n${daysLabel(upd.days)}, <b>${hhmm(upd.start_min)} – ${hhmm(upd.end_min)}</b>`);
        }
        return json(empJson(upd));
      }
      if (method === 'DELETE') {
        await run(env, 'UPDATE employees SET active = 0, telegram_id = NULL, phone = NULL WHERE id = ?', cur.id);
        return json({ ok: true });
      }
    }
    if ((m = /^\/api\/employees\/(\d+)\/unbind$/.exec(path)) && method === 'POST') {
      await run(env, 'UPDATE employees SET telegram_id = NULL, telegram_username = NULL, registered_at = NULL WHERE id = ?', +m[1]);
      return json(empJson(await empById(env, +m[1])));
    }

    // ---------------- so'rovlar
    if (path === '/api/requests' && method === 'GET') {
      const pending = url.searchParams.get('status') !== 'all';
      const rows = await all(env, `SELECT r.*, e.full_name, e.phone, a.full_name AS decided_name FROM requests r
        JOIN employees e ON e.id = r.employee_id LEFT JOIN admins a ON a.telegram_id = r.decided_by
        ${pending ? "WHERE r.status = 'pending'" : ''} ORDER BY ${pending ? 'r.for_date, r.id' : 'r.id DESC'} LIMIT 200`);
      return json(rows.map((r) => ({
        id: r.id, name: r.full_name, phone: fmtPhone(r.phone), kind: r.kind,
        kind_label: `${REQUEST_KINDS[r.kind]?.icon || ''} ${REQUEST_KINDS[r.kind]?.label || r.kind}`,
        for_date: r.for_date, reason: r.reason, status: r.status, decided_name: r.decided_name,
        created: `${local(Date.parse(r.created_at)).date} ${timeOf(r.created_at)}`,
      })));
    }
    if ((m = /^\/api\/requests\/(\d+)\/decide$/.exec(path)) && method === 'POST') {
      if (!['approved', 'rejected'].includes(body.status)) return fail('Noto\'g\'ri holat');
      const res = await decideRequest(env, +m[1], body.status, me.telegram_id, now);
      if (res.error === 'not_found') return fail('So\'rov topilmadi', 404);
      if (res.error === 'already') return fail('Bu so\'rov allaqachon ko\'rib chiqilgan', 409);
      return json({ ok: true });
    }

    // ---------------- hisobot
    if (path === '/api/month') {
      const ym = validYm(url.searchParams.get('ym'), now);
      const { sum, rq } = await monthData(env, ym, now);
      return json({ ym, sum, requests: rq });
    }
    if (path === '/api/excel') {
      const ym = validYm(url.searchParams.get('ym'), now);
      const bytes = await monthXlsx(env, ym, now);
      return new Response(bytes, { headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="PDP-davomat-${ym}.xlsx"`,
        'cache-control': 'no-store',
      } });
    }

    // ---------------- jadvallar
    if (path === '/api/schedules' && method === 'POST') {
      const start = parseHHMM(body.start), end = parseHHMM(body.end), days = parseDaysSpec(body.days);
      if (start == null || end == null || start === end) return fail('Vaqtni to\'g\'ri kiriting (masalan 08:00 va 17:00)');
      if (!days) return fail('Kunlarni to\'g\'ri kiriting (masalan Du-Ju)');
      const name = `${daysLabel(days)} ${hhmm(start)}–${hhmm(end)}`;
      const ex = await one(env, 'SELECT id FROM schedules WHERE name = ?', name);
      if (ex) await run(env, 'UPDATE schedules SET active = 1 WHERE id = ?', ex.id);
      else await run(env, 'INSERT INTO schedules (name, start_min, end_min, days) VALUES (?,?,?,?)', name, start, end, days);
      return json({ ok: true });
    }
    if ((m = /^\/api\/schedules\/(\d+)$/.exec(path)) && method === 'DELETE') {
      const used = await one(env, 'SELECT COUNT(*) AS n FROM employees WHERE schedule_id = ? AND active = 1', +m[1]);
      if (used.n) return fail(`Bu jadvalda ${used.n} ta xodim bor — avval ularni boshqa jadvalga o'tkazing`, 409);
      await run(env, 'UPDATE schedules SET active = 0 WHERE id = ?', +m[1]);
      return json({ ok: true });
    }

    // ---------------- sozlamalar va adminlar
    if (path === '/api/settings' && method === 'PUT') {
      const lat = Number(body.lat), lon = Number(body.lon), radius = Number(body.radius);
      if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !Number.isFinite(lat) || !Number.isFinite(lon)) return fail('Koordinata noto\'g\'ri');
      if (!Number.isInteger(radius) || radius < 30 || radius > 2000) return fail('Radius 30–2000 m oralig\'ida bo\'lsin');
      await setSetting(env, 'zone_lat', lat.toFixed(6));
      await setSetting(env, 'zone_lon', lon.toFixed(6));
      await setSetting(env, 'zone_radius_m', radius);
      return json({ ok: true });
    }
    if (path === '/api/admins' && method === 'POST') {
      const id = Number(body.telegram_id);
      if (!Number.isSafeInteger(id) || id <= 0) return fail('Telegram ID — faqat raqam');
      await run(env, 'INSERT OR IGNORE INTO admins (telegram_id) VALUES (?)', id);
      return json({ ok: true });
    }
    if ((m = /^\/api\/admins\/(\d+)$/.exec(path)) && method === 'DELETE') {
      const id = +m[1];
      if (id === me.telegram_id) return fail('O\'zingizni o\'chira olmaysiz');
      const n = await one(env, 'SELECT COUNT(*) AS n FROM admins');
      if (n.n <= 1) return fail('Kamida bitta admin qolishi kerak');
      await run(env, 'DELETE FROM admins WHERE telegram_id = ?', id);
    // admin bo'lmay qolgan odam panelga kira olmasin: sessiyalari o'chadi, «Panel» tugmasi olinadi
    await run(env, 'DELETE FROM web_sessions WHERE telegram_id = ?', id);
    await tg(env, 'setChatMenuButton', { chat_id: id, menu_button: { type: 'default' } }).catch(() => {});
      await run(env, 'DELETE FROM web_sessions WHERE telegram_id = ?', id);
      return json({ ok: true });
    }
    return fail('Topilmadi', 404);
  } catch (e) {
    console.log(`web ${method} ${path} failed: ${e.stack || e}`);
    return fail('Server xatosi', 500);
  }
}

function validYm(ym, now) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(ym || '') ? ym : local(now).date.slice(0, 7);
}

function empJson(e) {
  return {
    id: e.id, code: e.code, full_name: e.full_name, phone: e.phone, phone_fmt: e.phone ? fmtPhone(e.phone) : '',
    position: e.position || '', department_id: e.department_id, dept: e.dept || '',
    schedule_id: e.schedule_id, schedule: e.start_min != null ? `${daysLabel(e.days)}, ${hhmm(e.start_min)}–${hhmm(e.end_min)}` : '',
    telegram: !!e.telegram_id, telegram_username: e.telegram_username || '',
  };
}

async function validateEmployee(env, b, selfId) {
  const full_name = String(b.full_name || '').trim().replace(/\s+/g, ' ');
  if (full_name.length < 3 || full_name.length > 80) return { error: 'Familiya va ismni kiriting (3–80 belgi)' };
  let phone = null;
  if (String(b.phone || '').trim()) {
    phone = normPhone(b.phone);
    if (!phone) return { error: 'Telefon raqam noto\'g\'ri. Masalan: 90 123 45 67' };
    const ex = await one(env, 'SELECT full_name FROM employees WHERE phone = ? AND id != ?', phone, selfId || 0);
    if (ex) return { error: `Bu raqam boshqa xodimda: ${ex.full_name}` };
  }
  const position = String(b.position || '').trim().slice(0, 80) || null;
  const department_id = b.department_id ? Number(b.department_id) : null;
  const schedule_id = b.schedule_id ? Number(b.schedule_id) : null;
  if (department_id && !(await one(env, 'SELECT id FROM departments WHERE id = ?', department_id))) return { error: 'Bo\'lim topilmadi' };
  if (schedule_id && !(await one(env, 'SELECT id FROM schedules WHERE id = ? AND active = 1', schedule_id))) return { error: 'Jadval topilmadi' };
  return { full_name, phone, position, department_id, schedule_id };
}

async function meta(env, me) {
  const [departments, schedules, admins, s] = await Promise.all([
    all(env, 'SELECT id, name FROM departments ORDER BY id'),
    all(env, `SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.schedule_id = s.id AND e.active = 1) AS n
      FROM schedules s WHERE s.active = 1 ORDER BY s.start_min, s.end_min`),
    all(env, 'SELECT telegram_id, full_name FROM admins ORDER BY added_at'),
    getSettings(env),
  ]);
  return {
    departments,
    schedules: schedules.map((x) => ({ id: x.id, label: `${hhmm(x.start_min)}–${hhmm(x.end_min)} · ${daysLabel(x.days)}`, n: x.n })),
    admins: admins.map((a) => ({ telegram_id: a.telegram_id, name: a.full_name || 'Admin', me: a.telegram_id === me.telegram_id })),
    settings: { zone: s.zoneName, lat: s.lat, lon: s.lon, radius: s.radius },
  };
}

async function dayJson(env, date, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = local(now).date;
  const [{ entries, offSchedule }, pending] = await Promise.all([
    dayData(env, date),
    one(env, "SELECT COUNT(*) AS n FROM requests WHERE status = 'pending'"),
  ]);
  const row = (emp, att, extra) => ({
    id: emp.id, name: emp.full_name, phone: fmtPhone(emp.phone), dept: emp.dept || '', position: emp.position || '',
    telegram: !!emp.telegram_id,
    in: att ? timeOf(att.check_in_at) : null,
    out: att?.check_out_at ? timeOf(att.check_out_at) : null,
    missed: !!att?.missed_checkout, late: att?.late_min || 0, early: att?.early_leave_min || 0,
    worked: att?.worked_min ?? null, ...extra,
  });
  const rows = entries.map((e) => row(e.emp, e.att, {
    schedule: `${hhmm(e.shift.startMin)}–${hhmm(e.shift.endMin)}`, start: e.shift.startMin,
    status: e.att ? (e.att.late_min > 0 ? 'late' : 'ok') : e.absenceReq ? 'excused' : now >= e.shift.startMs ? 'absent' : 'waiting',
    reason: e.absenceReq ? `${REQUEST_KINDS[e.absenceReq.kind].icon} ${REQUEST_KINDS[e.absenceReq.kind].short}: ${e.absenceReq.reason}` : null,
  }));
  for (const { emp, att } of offSchedule) rows.push(row(emp, att, { schedule: 'jadvaldan tashqari', start: 9999, status: 'extra', reason: null }));
  rows.sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
  const count = (st) => rows.filter((r) => st.includes(r.status)).length;
  const fromIso = iso(Date.parse(`${date}T00:00:00Z`) - 5 * 3_600_000);
  const toIso = iso(Date.parse(`${addDays(date, 1)}T00:00:00Z`) - 5 * 3_600_000);
  const attempts = await all(env, `SELECT e.full_name AS name, COUNT(*) AS n, GROUP_CONCAT(DISTINCT a.result) AS kinds
    FROM location_attempts a JOIN employees e ON e.id = a.employee_id
    WHERE a.at >= ? AND a.at < ? AND a.result NOT IN ('in','out','repeat') GROUP BY a.employee_id ORDER BY n DESC`, fromIso, toIso);
  return {
    date, today: local(now).date,
    stats: {
      planned: entries.length, came: count(['ok', 'late', 'extra']), late: count(['late']),
      absent: count(['absent']), excused: count(['excused']), waiting: count(['waiting']), pending: pending.n,
    },
    rows,
    attempts: attempts.map((a) => ({ name: a.name, n: a.n, kinds: a.kinds.split(',').map((k) => REJECT_LABEL[k] || k).join(', ') })),
  };
}
