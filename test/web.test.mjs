// Web admin panel testi: Telegram orqali kirish, API, huquqlar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { makeEnv, update, tash } from './harness.mjs';

const ADMIN = 100000001, STRANGER = 777;
const { env, calls } = makeEnv(tash('2026-12-17 09:00'));
const db = env.DB.raw;
const take = () => calls.splice(0);
let cookie = '';

async function req(method, path, body, { json = true, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = json ? 'application/json' : 'text/plain';
  if (auth && cookie) headers.cookie = cookie;
  headers['user-agent'] = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
  const r = await worker.fetch(new Request(`https://bot.test${path}`, { method, headers, body: body === undefined ? undefined : (json ? JSON.stringify(body) : body) }), env);
  return r;
}
const j = async (...a) => { const r = await req(...a); return { status: r.status, body: await r.json(), headers: r.headers }; };
const tgText = (from, text) => worker.fetch(new Request('https://bot.test/telegram', {
  method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 's3cret' },
  body: JSON.stringify(update({ message: { message_id: 1, date: 1, chat: { id: from, type: 'private' }, from: { id: from, first_name: 'Ali', last_name: 'Admin' }, text } })),
}), env);
const tgCb = (from, data) => worker.fetch(new Request('https://bot.test/telegram', {
  method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 's3cret' },
  body: JSON.stringify(update({ callback_query: { id: 'c', from: { id: from, first_name: 'Ali' }, data, message: { message_id: 5, chat: { id: from, type: 'private' } } } })),
}), env);

test('sahifa yopiq: kirish tugmasi yo\'q, hech qanday ma\'lumot ochilmaydi', async () => {
  const r = await req('GET', '/', undefined, { auth: false });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors https:\/\/web\.telegram\.org/);
  const html = await r.text();
  assert.match(html, /Yopiq sahifa/);
  assert.doesNotMatch(html, /Telegram orqali kirish|Admin panel<\/title>/);
  assert.equal((await req('GET', '/api/me', undefined, { auth: false })).status, 401);
  assert.equal((await req('GET', '/api/employees', undefined, { auth: false })).status, 401);
  assert.equal((await req('POST', '/api/login/start', {}, { auth: false })).status, 401); // saytdan kirish so'rovi yo'q
  assert.equal((await req('POST', '/api/login/poll', 'x', { json: false, auth: false })).status, 415);
});

test('botdagi «🖥 Web panel»: faqat adminga, bir martalik kompyuter havolasi', async () => {
  // oddiy xodim (admin emas) bu tugmani yozsa — panel berilmaydi
  db.prepare("UPDATE employees SET telegram_id = 4242, phone = '+998900000042' WHERE id = 20").run();
  await tgText(4242, '🖥 Web panel');
  const emp = take();
  assert.ok(!JSON.stringify(emp).includes('/?k='));
  assert.ok(!JSON.stringify(emp).includes('Panelni ochish'));

  await tgText(ADMIN, '🖥 Web panel');
  const m = take().find((c) => c.reply_markup?.inline_keyboard);
  assert.equal(m.reply_markup.inline_keyboard[0][0].web_app.url, 'https://bot.test/');
  const url = m.reply_markup.inline_keyboard[1][0].url;
  const k = /\?k=([a-f0-9]{32})$/.exec(url)[1];
  const ok = await j('POST', '/api/login/poll', { nonce: k }, { auth: false });
  assert.equal(ok.body.status, 'ok');
  const sc = ok.headers.get('set-cookie');
  assert.match(sc, /HttpOnly; Secure; SameSite=Lax/);
  cookie = sc.split(';')[0];
  assert.equal((await j('POST', '/api/login/poll', { nonce: k }, { auth: false })).body.status, 'used'); // ikkinchi marta ishlamaydi
  const me = await j('GET', '/api/me');
  assert.equal(me.body.telegram_id, ADMIN);

  // eskirgan havola
  await tgText(ADMIN, '🖥 Web panel');
  const k2 = /\?k=([a-f0-9]{32})$/.exec(take().find((c) => c.reply_markup?.inline_keyboard).reply_markup.inline_keyboard[1][0].url)[1];
  env.FAKE_NOW = tash('2026-12-17 09:20');
  assert.equal((await j('POST', '/api/login/poll', { nonce: k2 }, { auth: false })).body.status, 'expired');
});

test('«Panel» menyu tugmasi faqat admin rejimida', async () => {
  db.prepare('UPDATE employees SET telegram_id = ? WHERE id = 21').run(ADMIN); // admin ham xodim
  take();
  await tgText(ADMIN, '👤 Xodim rejimi');
  assert.equal(take().find((c) => c.method === 'setChatMenuButton').menu_button.type, 'default');
  await tgText(ADMIN, '🛠 Admin rejimi');
  assert.equal(take().find((c) => c.method === 'setChatMenuButton').menu_button.type, 'web_app');
  await tgText(4242, '/start'); // oddiy xodim
  assert.equal(take().find((c) => c.method === 'setChatMenuButton').menu_button.type, 'default');
  db.prepare('UPDATE employees SET telegram_id = NULL WHERE id = 21').run();
});

test('xodim qo\'shish, tahrirlash, bo\'shatish', async () => {
  const meta = (await j('GET', '/api/meta')).body;
  assert.equal(meta.departments.length, 2);
  let r = await j('POST', '/api/employees', { full_name: 'Valiyev Alisher', phone: '90 111 22 33', position: 'Texnik', department_id: 1, schedule_id: 5 });
  assert.equal(r.status, 200);
  assert.equal(r.body.phone, '+998901112233');
  assert.equal(r.body.code, 'EMP-0027');
  const id = r.body.id;
  r = await j('POST', '/api/employees', { full_name: 'Boshqa', phone: '+998901112233' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /boshqa xodimda/);
  r = await j('POST', '/api/employees', { full_name: 'X', phone: '' });
  assert.match(r.body.error, /Familiya/);

  db.prepare('UPDATE employees SET telegram_id = 999 WHERE id = ?').run(id);
  r = await j('PUT', `/api/employees/${id}`, { full_name: 'Valiyev Alisher', phone: '90 111 22 33', schedule_id: 6, department_id: 1 });
  assert.equal(r.body.telegram, true);
  assert.match(take().pop().text, /jadvalingiz yangilandi/);
  r = await j('PUT', `/api/employees/${id}`, { full_name: 'Valiyev Alisher', phone: '90 999 88 77', schedule_id: 6 });
  assert.equal(r.body.telegram, false); // raqam o'zgardi — eski akkaunt uzildi

  const list = (await j('GET', '/api/employees')).body;
  assert.equal(list.length, 27);
  assert.equal((await j('DELETE', `/api/employees/${id}`, {})).status, 200);
  assert.equal((await j('GET', '/api/employees')).body.length, 26);
});

test('bugungi holat va so\'rovni web\'dan tasdiqlash', async () => {
  env.FAKE_NOW = tash('2026-12-17 09:30');
  db.prepare("UPDATE employees SET phone = '+998901234567', telegram_id = 555 WHERE id = 16").run();
  db.prepare("INSERT INTO attendance (employee_id, work_date, sched_start_min, sched_end_min, check_in_at, late_min) VALUES (16, '2026-12-17', 480, 1020, '2026-12-17T03:07:00Z', 7)").run();
  db.prepare("INSERT INTO requests (employee_id, kind, for_date, reason, created_at) VALUES (23, 'sick', '2026-12-17', 'Kasalman', '2026-12-17T02:00:00Z')").run();
  db.prepare("UPDATE employees SET telegram_id = 556 WHERE id = 23").run();

  let day = (await j('GET', '/api/day')).body;
  assert.equal(day.stats.came, 1);
  assert.equal(day.stats.late, 1);
  assert.equal(day.stats.pending, 1);
  const sob = day.rows.find((r) => r.id === 16);
  assert.equal(sob.in, '08:07');
  assert.equal(sob.status, 'late');

  const reqs = (await j('GET', '/api/requests')).body;
  assert.equal(reqs.length, 1);
  take();
  assert.equal((await j('POST', `/api/requests/${reqs[0].id}/decide`, { status: 'approved' })).status, 200);
  assert.match(take().find((c) => c.chat_id === 556).text, /TASDIQLANDI/);
  assert.equal((await j('POST', `/api/requests/${reqs[0].id}/decide`, { status: 'rejected' })).status, 409);
  day = (await j('GET', '/api/day')).body;
  assert.equal(day.rows.find((r) => r.id === 23).status, 'excused');
});

test('oylik hisobot va Excel', async () => {
  const m = (await j('GET', '/api/month?ym=2026-12')).body;
  assert.equal(m.sum[0][0], 'Xodim');
  assert.ok(m.sum.some((r) => r[0] === 'Saidova Hilola'));
  const r = await req('GET', '/api/excel?ym=2026-12');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /PDP-davomat-2026-12\.xlsx/);
  assert.equal(new Uint8Array(await r.arrayBuffer())[0], 0x50);
});

test('jadval, hudud va adminlar', async () => {
  assert.equal((await j('POST', '/api/schedules', { start: '09:00', end: '18:00', days: 'Du-Sh' })).status, 200);
  let meta = (await j('GET', '/api/meta')).body;
  const s = meta.schedules.find((x) => x.label === '09:00–18:00 · Du–Sha');
  assert.ok(s);
  assert.equal((await j('DELETE', `/api/schedules/${s.id}`, {})).status, 200);
  assert.equal((await j('DELETE', '/api/schedules/5', {})).status, 409); // xodimlari bor

  assert.equal((await j('PUT', '/api/settings', { lat: '41.2344', lon: '69.2158', radius: 150 })).status, 200);
  assert.equal((await j('PUT', '/api/settings', { lat: 'x', lon: 1, radius: 150 })).status, 400);
  meta = (await j('GET', '/api/meta')).body;
  assert.equal(meta.settings.radius, 150);

  assert.equal((await j('POST', '/api/admins', { telegram_id: '123456' })).status, 200);
  assert.equal((await j('DELETE', `/api/admins/${ADMIN}`, {})).status, 400);
  assert.equal((await j('DELETE', '/api/admins/123456', {})).status, 200);
});

test('Telegram ichida avtomatik kirish (initData imzosi)', async () => {
  const { createHmac } = await import('node:crypto');
  const sign = (uid, authSec) => {
    const p = new URLSearchParams({ auth_date: String(authSec), query_id: 'q1', user: JSON.stringify({ id: uid, first_name: 'Ali' }) });
    const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(env.BOT_TOKEN).digest();
    p.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
    return p.toString();
  };
  const t = Math.floor(new Date(env.FAKE_NOW).getTime() / 1000);
  let r = await j('POST', '/api/login/tg', { initData: sign(ADMIN, t) }, { auth: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bearer = r.body.token;
  const me = await worker.fetch(new Request('https://bot.test/api/me', { headers: { authorization: 'Bearer ' + bearer } }), env);
  assert.equal((await me.json()).telegram_id, ADMIN);
  assert.equal((await j('POST', '/api/login/tg', { initData: sign(STRANGER, t) }, { auth: false })).status, 403); // admin emas
  // ro'yxatdan o'tgan oddiy xodim ham kira olmaydi
  assert.equal((await j('POST', '/api/login/tg', { initData: sign(4242, t) }, { auth: false })).status, 403);
  // admin o'chirilsa — uning sessiyasi darhol yopiladi
  db.prepare("INSERT INTO admins (telegram_id, full_name) VALUES (31337, 'Vaqtincha')").run();
  const tmp = (await j('POST', '/api/login/tg', { initData: sign(31337, t) }, { auth: false })).body.token;
  assert.equal((await j('DELETE', '/api/admins/31337', {})).status, 200);
  const gone = await worker.fetch(new Request('https://bot.test/api/me', { headers: { authorization: 'Bearer ' + tmp } }), env);
  assert.equal(gone.status, 401);
  take();
  assert.equal((await j('POST', '/api/login/tg', { initData: sign(ADMIN, t).replace('Ali', 'Vali') }, { auth: false })).status, 403); // soxtalashtirilgan
  assert.equal((await j('POST', '/api/login/tg', { initData: sign(ADMIN, t - 2 * 86400) }, { auth: false })).status, 403); // eskirgan

});

test('chiqish sessiyani bekor qiladi', async () => {
  const r = await j('POST', '/api/logout', {});
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await req('GET', '/api/me')).status, 401);
});
