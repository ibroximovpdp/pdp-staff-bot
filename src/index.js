// PDP Staff Telegram bot — Cloudflare Worker (webhook + har daqiqalik cron) va D1 baza.
// Kompyuter/server kerak emas: Telegram xabarlarni shu Worker manziliga yuboradi.
import { one, run, iso, nowMs, esc, shortName, getSession, timeOf } from './util.js';
import { send, answer, inline } from './tg.js';
import { handleWeb } from './web.js';
import { B, configure, setPanelMenu } from './ui.js';
import { APP_HTML } from './app.js';
import { empByTelegram } from './shifts.js';
import { askPhone, employeeHome, onContact, onEmployeeLocation, onEmployeeText, onEmployeeCallback, HELP_TEXT } from './employee.js';
import { adminHome, onAdminText, onAdminLocation, onAdminCallback } from './admin.js';
import { runCron } from './cron.js';

export default {
  async fetch(request, env) {
    configure(env);
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/app') {
      return new Response(APP_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/' || url.pathname.startsWith('/api/')) return handleWeb(request, env, url);
    if (request.method !== 'POST' || url.pathname !== '/telegram') return new Response('Not found', { status: 404 });
    if (!env.WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) {
      return new Response('Forbidden', { status: 403 });
    }
    const update = await request.json().catch(() => null);
    if (update) {
      try {
        await handleUpdate(env, update);
      } catch (e) {
        console.log(`update ${update.update_id} failed: ${e.stack || e}`);
        const chat = update.message?.chat?.id || update.callback_query?.from?.id;
        if (chat) await send(env, chat, '⚠️ Texnik xatolik yuz berdi. Bir daqiqadan keyin qayta urinib ko\'ring.');
      }
    }
    return new Response('ok'); // Telegram qayta yubormasligi uchun doim 200
  },

  async scheduled(_event, env, ctx) {
    configure(env);
    ctx.waitUntil(runCron(env, nowMs(env)));
  },
};

export async function handleUpdate(env, update) {
  const now = nowMs(env);
  const fresh = await run(env, 'INSERT OR IGNORE INTO updates_seen (update_id, at) VALUES (?, ?)', update.update_id, iso(now));
  if (!fresh.meta.changes) return; // Telegram takroriy yuborgan

  const msg = update.message;
  const cq = update.callback_query;
  const from = msg?.from || cq?.from;
  if (!from || from.is_bot) return;
  if (msg && msg.chat.type !== 'private') return;
  if (cq && cq.message && cq.message.chat.type !== 'private') return answer(env, cq.id);

  const uid = from.id;
  const [admin, emp, session] = await Promise.all([
    one(env, 'SELECT * FROM admins WHERE telegram_id = ?', uid),
    empByTelegram(env, uid),
    getSession(env, uid),
  ]);
  const ctx = { uid, now, admin: !!admin, emp, session };
  const adminMode = !!admin && (admin.mode !== 'employee' || !emp);

  if (admin && !admin.full_name) {
    await run(env, 'UPDATE admins SET full_name = ? WHERE telegram_id = ?', [from.first_name, from.last_name].filter(Boolean).join(' '), uid);
  }

  if (cq) {
    if (cq.data?.startsWith('ad:')) {
      if (!admin) return answer(env, cq.id, 'Ruxsat yo\'q', true);
      return onAdminCallback(env, cq, ctx);
    }
    if (!emp) return answer(env, cq.id, 'Avval /start bosing', true);
    return onEmployeeCallback(env, cq, ctx);
  }
  if (!msg) return;

  const text = (msg.text || '').trim();


  // rejim almashtirish (admin bir vaqtda xodim ham bo'lsa)
  if (admin && emp && text === B.A_EMPMODE) {
    await run(env, "UPDATE admins SET mode = 'employee' WHERE telegram_id = ?", uid);
    await setPanelMenu(env, uid, false); // xodim rejimida «Panel» tugmasi ko'rinmaydi
    return employeeHome(env, uid, emp, true, '👤 <b>Xodim rejimi</b>\nAdmin paneliga qaytish: pastdagi «🛠 Admin rejimi».');
  }
  if (admin && text === B.E_ADMMODE) {
    await run(env, "UPDATE admins SET mode = 'admin' WHERE telegram_id = ?", uid);
    await setPanelMenu(env, uid, true);
    return onAdminText(env, { text: '/start' }, { ...ctx, session: { state: null, data: {} } });
  }

  if (msg.contact) return onContact(env, msg, ctx);

  if (msg.web_app_data) {
    if (emp) return onEmployeeLocation(env, msg, ctx);
    return askPhone(env, uid);
  }

  if (msg.location) {
    if (adminMode) return onAdminLocation(env, msg, ctx);
    if (emp) return onEmployeeLocation(env, msg, ctx);
    return askPhone(env, uid);
  }

  if (text === '/help' && emp && !adminMode) return employeeHome(env, uid, emp, ctx.admin, HELP_TEXT);

  if (adminMode) {
    // admin chatida input yonidagi «Panel» menyu tugmasi — web panel Telegram ichida ochiladi
    if (text === '/start') await setPanelMenu(env, uid, true);
    return onAdminText(env, msg, ctx);
  }

  if (!emp) return askPhone(env, uid);

  if (text === '/start') {
    await setPanelMenu(env, uid, false);
    return employeeHome(env, uid, emp, ctx.admin, `👋 <b>Xush kelibsiz, ${esc(shortName(emp.full_name))}!</b>\n\nPastdagi tugmalardan foydalaning 👇`);
  }
  if (!msg.text) return employeeHome(env, uid, emp, ctx.admin, '👇 Pastdagi tugmalardan foydalaning.');
  return onEmployeeText(env, msg, ctx);
}

export { adminHome };
