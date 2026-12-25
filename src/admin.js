// Admin paneli: hisobotlar, so'rovlarni tasdiqlash, xodimlar, jadvallar, Excel, sozlamalar.
import {
  one, all, run, iso, local, addDays, hhmm, parseHHMM, timeOf, ddmm, duration, daysLabel, parseDaysSpec, parseDays,
  normPhone, fmtPhone, esc, shortName, getSettings, setSetting, countFrom, setSession, clearSession, dowOf, DAY_SHORT,
} from './util.js';
import { send, edit, answer, inline, sendDocument } from './tg.js';
import { tg } from './tg.js';
import { B, LINE, adminKb, cancelKb, locationKb, panelButton } from './ui.js';
import { EMP_SELECT, empById, shiftOn, dayReportText, dateLabel, REQUEST_KINDS } from './shifts.js';
import { requestAdminText, MONTHS } from './employee.js';
import { buildXlsx } from './xlsx.js';

const PAGE = 8;

export const adminHome = (env, uid, ctx, text) => send(env, uid, text, adminKb(!!ctx.emp));

// ================================================================ matnlar

export async function onAdminText(env, msg, ctx) {
  const { uid, session } = ctx;
  const text = (msg.text || '').trim();

  if (text === B.CANCEL || text === '/cancel') {
    await clearSession(env, uid);
    return adminHome(env, uid, ctx, '↩️ Bekor qilindi.');
  }
  if (session.state?.startsWith('ad_')) return onAdminState(env, ctx, text);

  switch (text) {
    case '/start':
    case '/admin':
      return adminHome(env, uid, ctx, [
        '🛠 <b>ADMIN PANELI</b>',
        LINE,
        '📊 <b>Bugungi holat</b> — kim keldi, kim kechikdi, kim kelmadi',
        '📝 <b>So\'rovlar</b> — xodimlarning kutilayotgan so\'rovlari',
        '👥 <b>Xodimlar</b> — ro\'yxat, telefon raqam, jadval',
        '➕ <b>Xodim qo\'shish</b> — yangi xodim',
        '🗓 <b>Jadvallar</b> — ish vaqtlari',
        '📥 <b>Excel hisobot</b> — oylik davomat',
        '⚙️ <b>Sozlamalar</b> — PDP hududi, adminlar',
        LINE,
        '🔔 Har smena boshlanib 15 daqiqa o\'tgach hisobot avtomatik keladi.',
      ].join('\n'));
    case B.A_PANEL: {
      // kompyuter uchun bir martalik havola (10 daqiqa, bir marta ishlaydi); sayt o'zi hech kimga kirish tugmasini ko'rsatmaydi
      const key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      await run(env, "INSERT INTO web_logins (nonce, status, telegram_id, created_at) VALUES (?, 'approved', ?, ?)", key, uid, iso(ctx.now));
      return send(env, uid, [
        '🖥 <b>Web panel</b>',
        LINE,
        '📱 <b>«Panelni ochish»</b> — shu yerda, Telegram ichida ochiladi.',
        '💻 <b>«Kompyuter brauzerida ochish»</b> — bir martalik havola, 10 daqiqa amal qiladi. Hech kimga bermang.',
      ].join('\n'), panelButton(key));
    }
    case B.A_TODAY:
      return adminHome(env, uid, ctx, await dayReportText(env, local(ctx.now).date, ctx.now));
    case B.A_REQS: return pendingRequests(env, uid);
    case B.A_EMPS: return send(env, uid, ...(await employeeList(env, 'a', 0)));
    case B.A_ADD:
      await setSession(env, uid, 'ad_add_phone', {});
      return send(env, uid, [
        '➕ <b>YANGI XODIM</b> · 1/5',
        '',
        '📞 Xodimning <b>telefon raqamini</b> yozing:',
        '<i>Masalan: 90 123 45 67 yoki +998901234567</i>',
        '',
        '❗️ Xodim botga aynan shu raqamli Telegram akkaunti orqali kiradi.',
      ].join('\n'), cancelKb());
    case B.A_SCH: return send(env, uid, ...(await scheduleList(env)));
    case B.A_XLS: {
      const today = local(ctx.now).date;
      const cur = today.slice(0, 7);
      const prev = addDays(`${cur}-01`, -1).slice(0, 7);
      return send(env, uid, '📥 <b>EXCEL HISOBOT</b>\n\nQaysi oy uchun?', inline([[
        [`${MONTHS[+cur.slice(5)]} ${cur.slice(0, 4)}`, `ad:xls:${cur}`],
        [`${MONTHS[+prev.slice(5)]} ${prev.slice(0, 4)}`, `ad:xls:${prev}`],
      ]]));
    }
    case B.A_SET: return send(env, uid, ...(await settingsView(env)));
    default:
      return adminHome(env, uid, ctx, '👇 Pastdagi menyudan tanlang.');
  }
}

async function onAdminState(env, ctx, text) {
  const { uid, session } = ctx;
  const d = session.data;
  switch (session.state) {
    case 'ad_add_phone': {
      const phone = normPhone(text);
      if (!phone) return send(env, uid, '❗️ Raqam noto\'g\'ri. Masalan: <code>90 123 45 67</code>', cancelKb());
      const ex = await one(env, 'SELECT full_name, active FROM employees WHERE phone = ?', phone);
      if (ex) return send(env, uid, `❗️ Bu raqam allaqachon bor: <b>${esc(ex.full_name)}</b>${ex.active ? '' : ' (o\'chirilgan)'}`, cancelKb());
      await setSession(env, uid, 'ad_add_name', { phone });
      return send(env, uid, `➕ <b>YANGI XODIM</b> · 2/5\n📞 ${fmtPhone(phone)}\n\n👤 <b>Familiya va ismini</b> yozing:\n<i>Masalan: Valiyev Alisher</i>`, cancelKb());
    }
    case 'ad_add_name': {
      const name = text.replace(/\s+/g, ' ');
      if (name.length < 3 || name.length > 80 || name.startsWith('/')) return send(env, uid, '❗️ Familiya va ismni to\'g\'ri yozing.', cancelKb());
      await setSession(env, uid, 'ad_add_pos', { ...d, name });
      return send(env, uid, `➕ <b>YANGI XODIM</b> · 3/5\n👤 ${esc(name)}\n\n💼 <b>Lavozimi</b>ni yozing:\n<i>Masalan: Farrosh, Texnik, Qo'riqchi</i>`, cancelKb([B.SKIP]));
    }
    case 'ad_add_pos': {
      const position = text === B.SKIP ? null : text.slice(0, 80);
      await setSession(env, uid, 'ad_add_dept', { ...d, position });
      const depts = await all(env, 'SELECT id, name FROM departments ORDER BY id');
      await send(env, uid, '✅ Qabul qilindi.', cancelKb());
      return send(env, uid, '➕ <b>YANGI XODIM</b> · 4/5\n\n🏢 <b>Bo\'limini</b> tanlang:', inline([
        ...depts.map((x) => [[x.name, `ad:add:d:${x.id}`]]), [['— Bo\'limsiz', 'ad:add:d:0']],
      ]));
    }
    case 'ad_phone': {
      const phone = normPhone(text);
      if (!phone) return send(env, uid, '❗️ Raqam noto\'g\'ri. Masalan: <code>90 123 45 67</code>', cancelKb());
      const ex = await one(env, 'SELECT id, full_name FROM employees WHERE phone = ? AND id != ?', phone, d.emp);
      if (ex) return send(env, uid, `❗️ Bu raqam boshqa xodimda: <b>${esc(ex.full_name)}</b>`, cancelKb());
      const cur = await one(env, 'SELECT phone, telegram_id FROM employees WHERE id = ?', d.emp);
      // Raqam o'zgarsa, eski Telegram bog'lanishi ham uziladi (yangi raqam egasi kirishi uchun).
      const unbind = cur.phone && cur.phone !== phone && cur.telegram_id;
      await run(env, `UPDATE employees SET phone = ?${unbind ? ', telegram_id = NULL, telegram_username = NULL, registered_at = NULL' : ''} WHERE id = ?`, phone, d.emp);
      await clearSession(env, uid);
      await adminHome(env, uid, ctx, `✅ Raqam saqlandi: <b>${fmtPhone(phone)}</b>${unbind ? '\n🔓 Eski Telegram bog\'lanishi uzildi — xodim qayta /start bosadi.' : ''}`);
      return send(env, uid, ...(await employeeCard(env, d.emp)));
    }
    case 'ad_sch_new': return createSchedule(env, ctx, text);
    case 'ad_zone': {
      const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
      if (!m) return send(env, uid, '❗️ Lokatsiya yuboring yoki koordinatani yozing: <code>41.234382, 69.21574</code>', locationKb());
      return saveZone(env, ctx, +m[1], +m[2]);
    }
    case 'ad_radius': {
      const r = Number(text);
      if (!Number.isInteger(r) || r < 30 || r > 2000) return send(env, uid, '❗️ 30 dan 2000 gacha butun son yozing (metr).', cancelKb());
      await setSetting(env, 'zone_radius_m', r);
      await clearSession(env, uid);
      await adminHome(env, uid, ctx, `✅ Radius: <b>${r} m</b>`);
      return send(env, uid, ...(await settingsView(env)));
    }
    case 'ad_admin_add': {
      const id = Number(text);
      if (!Number.isSafeInteger(id) || id <= 0) return send(env, uid, '❗️ Telegram ID — faqat raqam. Uni @userinfobot orqali bilish mumkin.', cancelKb());
      await run(env, 'INSERT OR IGNORE INTO admins (telegram_id) VALUES (?)', id);
      await clearSession(env, uid);
      await adminHome(env, uid, ctx, `✅ Admin qo'shildi: <code>${id}</code>\nU botga /start bosishi kerak.`);
      return send(env, uid, ...(await adminsView(env, uid)));
    }
    default:
      await clearSession(env, uid);
      return adminHome(env, uid, ctx, '↩️ Bekor qilindi.');
  }
}

export async function onAdminLocation(env, msg, ctx) {
  if (ctx.session.state !== 'ad_zone') return adminHome(env, ctx.uid, ctx, '👇 Pastdagi menyudan tanlang.');
  return saveZone(env, ctx, msg.location.latitude, msg.location.longitude);
}

async function saveZone(env, ctx, lat, lon) {
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return send(env, ctx.uid, '❗️ Koordinata noto\'g\'ri.', locationKb());
  await setSetting(env, 'zone_lat', lat.toFixed(6));
  await setSetting(env, 'zone_lon', lon.toFixed(6));
  await clearSession(env, ctx.uid);
  await adminHome(env, ctx.uid, ctx, `✅ PDP hududi markazi saqlandi: <code>${lat.toFixed(6)}, ${lon.toFixed(6)}</code>`);
  return send(env, ctx.uid, ...(await settingsView(env)));
}

// ================================================================ callback tugmalar

export async function onAdminCallback(env, cq, ctx) {
  const { uid } = ctx;
  const data = cq.data;
  const mid = cq.message?.message_id;
  const ok = (t, alert) => answer(env, cq.id, t, alert);
  let m;

  // --- so'rovni tasdiqlash / rad etish
  if ((m = /^ad:rq:(ok|no):(\d+)$/.exec(data))) {
    await run(env, 'UPDATE admins SET full_name = ? WHERE telegram_id = ?', adminName(cq.from), uid);
    const res = await decideRequest(env, +m[2], m[1] === 'ok' ? 'approved' : 'rejected', uid, ctx.now);
    if (res.error === 'not_found') return ok('So\'rov topilmadi', true);
    if (res.error === 'already') return ok('Bu so\'rov allaqachon ko\'rib chiqilgan', true);
    return ok(res.request.status === 'approved' ? '✅ Tasdiqlandi' : '❌ Rad etildi');
  }

  // --- web panelga kirishni tasdiqlash
  if (data === 'ad:rqs') { await ok(); return pendingRequests(env, uid); }

  // --- xodimlar ro'yxati
  if ((m = /^ad:el:([anu]):(\d+)$/.exec(data))) {
    await ok();
    return edit(env, uid, mid, ...(await employeeList(env, m[1], +m[2])));
  }
  if ((m = /^ad:emp:(\d+)$/.exec(data))) {
    await ok();
    return edit(env, uid, mid, ...(await employeeCard(env, +m[1])));
  }
  if ((m = /^ad:ep:(\d+)$/.exec(data))) {
    await ok();
    const e = await empById(env, +m[1]);
    await setSession(env, uid, 'ad_phone', { emp: e.id });
    return send(env, uid, `📞 <b>${esc(e.full_name)}</b>\nHozirgi raqam: ${fmtPhone(e.phone)}\n\nYangi raqamni yozing:\n<i>Masalan: 90 123 45 67</i>`, cancelKb());
  }
  if ((m = /^ad:es:(\d+)$/.exec(data))) {
    await ok();
    const sch = await all(env, 'SELECT * FROM schedules WHERE active = 1 ORDER BY start_min, end_min');
    return edit(env, uid, mid, '🗓 <b>Jadvalni tanlang:</b>', inline([
      ...sch.map((s) => [[`${hhmm(s.start_min)}–${hhmm(s.end_min)} · ${daysLabel(s.days)}`, `ad:ess:${m[1]}:${s.id}`]]),
      [['— Jadvalsiz', `ad:ess:${m[1]}:0`]], [['⬅️ Orqaga', `ad:emp:${m[1]}`]],
    ]));
  }
  if ((m = /^ad:ess:(\d+):(\d+)$/.exec(data))) {
    await run(env, 'UPDATE employees SET schedule_id = ? WHERE id = ?', +m[2] || null, +m[1]);
    await ok('✅ Jadval saqlandi');
    const e = await empById(env, +m[1]);
    if (e.telegram_id && e.start_min != null) {
      await send(env, e.telegram_id, `🗓 <b>Ish jadvalingiz yangilandi</b>\n\n${daysLabel(e.days)}, <b>${hhmm(e.start_min)} – ${hhmm(e.end_min)}</b>`);
    }
    return edit(env, uid, mid, ...(await employeeCard(env, +m[1])));
  }
  if ((m = /^ad:ed:(\d+)$/.exec(data))) {
    await ok();
    const depts = await all(env, 'SELECT id, name FROM departments ORDER BY id');
    return edit(env, uid, mid, '🏢 <b>Bo\'limni tanlang:</b>', inline([
      ...depts.map((x) => [[x.name, `ad:eds:${m[1]}:${x.id}`]]), [['— Bo\'limsiz', `ad:eds:${m[1]}:0`]], [['⬅️ Orqaga', `ad:emp:${m[1]}`]],
    ]));
  }
  if ((m = /^ad:eds:(\d+):(\d+)$/.exec(data))) {
    await run(env, 'UPDATE employees SET department_id = ? WHERE id = ?', +m[2] || null, +m[1]);
    await ok('✅ Saqlandi');
    return edit(env, uid, mid, ...(await employeeCard(env, +m[1])));
  }
  if ((m = /^ad:eu:(\d+)$/.exec(data))) {
    await ok();
    return edit(env, uid, mid, '🔓 <b>Telegram bog\'lanishini uzasizmi?</b>\n\nXodim yangi telefon/akkauntdan qayta /start bosib kirishi mumkin bo\'ladi.', inline([
      [['✅ Ha, uzish', `ad:euy:${m[1]}`], ['⬅️ Yo\'q', `ad:emp:${m[1]}`]],
    ]));
  }
  if ((m = /^ad:euy:(\d+)$/.exec(data))) {
    await run(env, 'UPDATE employees SET telegram_id = NULL, telegram_username = NULL, registered_at = NULL WHERE id = ?', +m[1]);
    await ok('🔓 Uzildi');
    return edit(env, uid, mid, ...(await employeeCard(env, +m[1])));
  }
  if ((m = /^ad:ex:(\d+)$/.exec(data))) {
    await ok();
    const e = await empById(env, +m[1]);
    return edit(env, uid, mid, `🗑 <b>${esc(e.full_name)}</b> ni ishdan bo'shatilgan deb belgilaysizmi?\n\nBot unga ishlamay qoladi. Davomat tarixi saqlanadi.`, inline([
      [['✅ Ha', `ad:exy:${m[1]}`], ['⬅️ Yo\'q', `ad:emp:${m[1]}`]],
    ]));
  }
  if ((m = /^ad:exy:(\d+)$/.exec(data))) {
    await run(env, 'UPDATE employees SET active = 0, telegram_id = NULL, phone = NULL WHERE id = ?', +m[1]);
    await ok('🗑 O\'chirildi');
    return edit(env, uid, mid, ...(await employeeList(env, 'a', 0)));
  }

  // --- yangi xodim: bo'lim va jadval
  if ((m = /^ad:add:d:(\d+)$/.exec(data))) {
    if (ctx.session.state !== 'ad_add_dept') return ok('Bu bosqich eskirgan', true);
    await ok();
    await setSession(env, uid, 'ad_add_sch', { ...ctx.session.data, dept: +m[1] || null });
    const sch = await all(env, 'SELECT * FROM schedules WHERE active = 1 ORDER BY start_min, end_min');
    return edit(env, uid, mid, '➕ <b>YANGI XODIM</b> · 5/5\n\n🗓 <b>Ish jadvalini</b> tanlang:', inline([
      ...sch.map((s) => [[`${hhmm(s.start_min)}–${hhmm(s.end_min)} · ${daysLabel(s.days)}`, `ad:add:s:${s.id}`]]),
      [['— Keyinroq belgilayman', 'ad:add:s:0']],
    ]));
  }
  if ((m = /^ad:add:s:(\d+)$/.exec(data))) {
    const s = ctx.session;
    if (s.state !== 'ad_add_sch') return ok('Bu bosqich eskirgan', true);
    const d = s.data;
    if (await one(env, 'SELECT id FROM employees WHERE phone = ?', d.phone)) {
      await clearSession(env, uid);
      return ok('Bu raqam allaqachon qo\'shilgan', true);
    }
    const max = await one(env, "SELECT MAX(CAST(substr(code, 5) AS INTEGER)) AS n FROM employees WHERE code LIKE 'EMP-%'");
    const code = `EMP-${String((max?.n || 0) + 1).padStart(4, '0')}`;
    const r = await run(env, 'INSERT INTO employees (code, full_name, phone, position, department_id, schedule_id, created_at) VALUES (?,?,?,?,?,?,?)',
      code, d.name, d.phone, d.position, d.dept, +m[1] || null, iso(ctx.now));
    await clearSession(env, uid);
    await ok('✅ Xodim qo\'shildi');
    await edit(env, uid, mid, '✅ <b>Xodim qo\'shildi!</b>');
    await adminHome(env, uid, ctx, [
      '🎉 Endi xodim botga kirib, <b>/start</b> → <b>📱 Telefon raqamimni yuborish</b> ni bossin.',
      '',
      `🔗 Bot: @${env.BOT_USERNAME || 'bot'}`,
    ].join('\n'));
    return send(env, uid, ...(await employeeCard(env, r.meta.last_row_id)));
  }

  // --- jadvallar
  if (data === 'ad:sch:list') { await ok(); return edit(env, uid, mid, ...(await scheduleList(env))); }
  if (data === 'ad:sch:new') {
    await ok();
    await setSession(env, uid, 'ad_sch_new', {});
    return send(env, uid, [
      '🗓 <b>YANGI JADVAL</b>',
      '',
      'Vaqt va kunlarni yozing:',
      '<code>08:00-17:00 Du-Ju</code>',
      '<code>09:00-18:00 Du-Sh</code>',
      '<code>20:00-08:00 Har kuni</code>  (tungi smena)',
      '<code>07:00-16:00 Du,Cho,Ju</code>',
    ].join('\n'), cancelKb());
  }
  if ((m = /^ad:sch:del:(\d+)$/.exec(data))) {
    const used = await one(env, 'SELECT COUNT(*) AS n FROM employees WHERE schedule_id = ? AND active = 1', +m[1]);
    if (used.n > 0) return ok(`Bu jadvalda ${used.n} ta xodim bor — avval ularni boshqa jadvalga o'tkazing`, true);
    await run(env, 'UPDATE schedules SET active = 0 WHERE id = ?', +m[1]);
    await ok('🗑 O\'chirildi');
    return edit(env, uid, mid, ...(await scheduleList(env)));
  }

  // --- excel
  if ((m = /^ad:xls:(\d{4}-\d{2})$/.exec(data))) {
    await ok('⏳ Tayyorlanmoqda…');
    const bytes = await monthXlsx(env, m[1], ctx.now);
    const name = `PDP-davomat-${m[1]}.xlsx`;
    const r = await sendDocument(env, uid, bytes, name, `📥 <b>Davomat · ${MONTHS[+m[1].slice(5)]} ${m[1].slice(0, 4)}</b>\n\n3 ta varaq: Davomat (kunma-kun), Jami (har xodim), So'rovlar.`);
    if (!r.ok) await send(env, uid, `❗️ Faylni yuborib bo'lmadi: ${esc(r.description || '')}`);
    return;
  }

  // --- sozlamalar
  if (data === 'ad:set') { await ok(); return edit(env, uid, mid, ...(await settingsView(env))); }
  if (data === 'ad:set:zone') {
    await ok();
    await setSession(env, uid, 'ad_zone', {});
    return send(env, uid, '📍 PDP hududi markazida turib <b>«📍 Joriy joylashuvni yuborish»</b> ni bosing,\nyoki koordinatani yozing: <code>41.234382, 69.21574</code>', locationKb());
  }
  if (data === 'ad:set:radius') {
    await ok();
    await setSession(env, uid, 'ad_radius', {});
    return send(env, uid, '📏 Yangi radiusni metrda yozing (30–2000):\n<i>Hozirgi tavsiya: 120</i>', cancelKb());
  }
  if (data === 'ad:adm') { await ok(); return edit(env, uid, mid, ...(await adminsView(env, uid))); }
  if (data === 'ad:adm:add') {
    await ok();
    await setSession(env, uid, 'ad_admin_add', {});
    return send(env, uid, '👮 Yangi adminning <b>Telegram ID</b> raqamini yozing:\n<i>ID ni @userinfobot orqali bilish mumkin.</i>', cancelKb());
  }
  if ((m = /^ad:adm:del:(\d+)$/.exec(data))) {
    const id = +m[1];
    if (id === uid) return ok('O\'zingizni o\'chira olmaysiz', true);
    const n = await one(env, 'SELECT COUNT(*) AS n FROM admins');
    if (n.n <= 1) return ok('Kamida bitta admin qolishi kerak', true);
    await run(env, 'DELETE FROM admins WHERE telegram_id = ?', id);
    // admin bo'lmay qolgan odam panelga kira olmasin: sessiyalari o'chadi, «Panel» tugmasi olinadi
    await run(env, 'DELETE FROM web_sessions WHERE telegram_id = ?', id);
    await tg(env, 'setChatMenuButton', { chat_id: id, menu_button: { type: 'default' } }).catch(() => {});
    await ok('🗑 O\'chirildi');
    return edit(env, uid, mid, ...(await adminsView(env, uid)));
  }

  return ok();
}

/** So'rov bo'yicha qaror (bot tugmasi va web panel uchun umumiy). */
export async function decideRequest(env, id, status, adminId, now) {
  const r = await one(env, 'SELECT * FROM requests WHERE id = ?', id);
  if (!r) return { error: 'not_found' };
  if (r.status !== 'pending') {
    await refreshRequestMessages(env, r);
    return { error: 'already', request: r };
  }
  await run(env, "UPDATE requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'", status, adminId, iso(now), r.id);
  const updated = await one(env, 'SELECT * FROM requests WHERE id = ?', r.id);
  await refreshRequestMessages(env, updated);
  const emp = await empById(env, r.employee_id);
  if (emp?.telegram_id) {
    const k = REQUEST_KINDS[r.kind];
    await send(env, emp.telegram_id, [
      status === 'approved' ? '✅ <b>SO\'ROVINGIZ TASDIQLANDI</b>' : '❌ <b>SO\'ROVINGIZ RAD ETILDI</b>',
      LINE,
      `${k.icon} ${k.label}`,
      `📅 ${dateLabel(r.for_date)}`,
      `💬 <i>${esc(r.reason)}</i>`,
      LINE,
      status === 'approved'
        ? (k.absence ? 'Sog\'-salomat bo\'ling! Shu kun uchun eslatma yuborilmaydi 🙏' : 'Rahbaringiz xabardor 👍')
        : 'Savollar bo\'lsa, rahbaringiz bilan gaplashing.',
    ].join('\n'));
  }
  return { request: updated };
}

const adminName = (from) => [from.first_name, from.last_name].filter(Boolean).join(' ') || String(from.id);

async function refreshRequestMessages(env, r) {
  const emp = await empById(env, r.employee_id);
  const admin = r.decided_by ? await one(env, 'SELECT full_name FROM admins WHERE telegram_id = ?', r.decided_by) : null;
  const tail = r.status === 'approved' ? `\n${LINE}\n✅ <b>Tasdiqlandi</b>` : r.status === 'rejected' ? `\n${LINE}\n❌ <b>Rad etildi</b>` : '';
  const who = r.decided_at ? ` · ${esc(admin?.full_name || '')} · ${timeOf(r.decided_at)}` : '';
  const text = requestAdminText(r, emp) + tail + (tail ? who : '');
  const msgs = await all(env, 'SELECT chat_id, message_id FROM request_messages WHERE request_id = ?', r.id);
  for (const x of msgs) await edit(env, x.chat_id, x.message_id, text);
}

async function pendingRequests(env, uid) {
  const rows = await all(env, `SELECT r.*, e.full_name, e.phone FROM requests r JOIN employees e ON e.id = r.employee_id
    WHERE r.status = 'pending' ORDER BY r.for_date, r.id LIMIT 10`);
  if (!rows.length) return send(env, uid, '📝 <b>SO\'ROVLAR</b>\n\n✨ Kutilayotgan so\'rov yo\'q.');
  await send(env, uid, `📝 <b>KUTILAYOTGAN SO'ROVLAR: ${rows.length}</b>`);
  for (const r of rows) {
    const emp = await empById(env, r.employee_id);
    const sent = await send(env, uid, requestAdminText(r, emp), inline([[['✅ Tasdiqlash', `ad:rq:ok:${r.id}`], ['❌ Rad etish', `ad:rq:no:${r.id}`]]]));
    if (sent.ok) await run(env, 'INSERT OR REPLACE INTO request_messages (request_id, chat_id, message_id) VALUES (?,?,?)', r.id, uid, sent.result.message_id);
  }
}

// ================================================================ xodimlar

const FILTERS = {
  a: { title: 'Barcha xodimlar', where: '' },
  n: { title: '📵 Telefon raqami yo\'qlar', where: 'AND e.phone IS NULL' },
  u: { title: '⚪️ Botga ulanmaganlar', where: 'AND e.telegram_id IS NULL' },
};

async function employeeList(env, f, page) {
  const flt = FILTERS[f];
  const rows = await all(env, `${EMP_SELECT} WHERE e.active = 1 ${flt.where} ORDER BY e.full_name`);
  const stats = await one(env, `SELECT COUNT(*) AS n, SUM(phone IS NULL) AS nophone, SUM(telegram_id IS NOT NULL) AS reg FROM employees WHERE active = 1`);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  page = Math.min(Math.max(0, page), pages - 1);
  const slice = rows.slice(page * PAGE, page * PAGE + PAGE);
  const icon = (e) => (e.telegram_id ? '✅' : e.phone ? '⚪️' : '📵');
  const text = [
    `👥 <b>${flt.title.toUpperCase()}</b>`,
    LINE,
    `Jami: <b>${stats.n}</b> · ✅ botda: <b>${stats.reg || 0}</b> · 📵 raqamsiz: <b>${stats.nophone || 0}</b>`,
    '',
    '✅ botga ulangan · ⚪️ raqam bor, hali kirmagan · 📵 raqam yo\'q',
    rows.length ? `\nSahifa ${page + 1}/${pages} — xodimni tanlang 👇` : '\n<i>Bu ro\'yxat bo\'sh.</i>',
  ].join('\n');
  const nav = [];
  if (page > 0) nav.push(['⬅️', `ad:el:${f}:${page - 1}`]);
  if (page < pages - 1) nav.push(['➡️', `ad:el:${f}:${page + 1}`]);
  const filters = Object.keys(FILTERS).filter((k) => k !== f).map((k) => [k === 'a' ? '👥 Barchasi' : k === 'n' ? '📵 Raqamsizlar' : '⚪️ Ulanmaganlar', `ad:el:${k}:0`]);
  return [text, inline([
    ...slice.map((e) => [[`${icon(e)} ${shortName(e.full_name)}${e.start_min != null ? ` · ${hhmm(e.start_min)}` : ''}`, `ad:emp:${e.id}`]]),
    ...(nav.length ? [nav] : []),
    filters,
  ])];
}

async function employeeCard(env, id) {
  const e = await empById(env, id);
  if (!e) return ['Xodim topilmadi.', undefined];
  const att = await one(env, 'SELECT * FROM attendance WHERE employee_id = ? ORDER BY id DESC LIMIT 1', id);
  const text = [
    `👤 <b>${esc(e.full_name)}</b>`,
    `🆔 ${esc(e.code || '—')}`,
    LINE,
    `📞 Telefon: <b>${fmtPhone(e.phone)}</b>`,
    `💼 Lavozim: ${esc(e.position || '—')}`,
    `🏢 Bo'lim: ${esc(e.dept || '—')}`,
    `🗓 Jadval: ${e.start_min != null ? `<b>${daysLabel(e.days)}, ${hhmm(e.start_min)}–${hhmm(e.end_min)}</b>` : '<i>belgilanmagan</i>'}`,
    `🤖 Bot: ${e.telegram_id ? `✅ ulangan${e.telegram_username ? ` (@${esc(e.telegram_username)})` : ''}` : e.phone ? '⚪️ hali kirmagan' : '📵 raqam kiritilmagan'}`,
    att ? `🕗 Oxirgi kelish: ${ddmm(att.work_date)} ${timeOf(att.check_in_at)}${att.check_out_at ? `–${timeOf(att.check_out_at)}` : ''}` : null,
    e.active ? null : '\n🗑 <b>Ishdan bo\'shatilgan</b>',
  ].filter((x) => x !== null).join('\n');
  if (!e.active) return [text, inline([[['⬅️ Ro\'yxat', 'ad:el:a:0']]])];
  return [text, inline([
    [['📞 Raqam', `ad:ep:${id}`], ['🗓 Jadval', `ad:es:${id}`], ['🏢 Bo\'lim', `ad:ed:${id}`]],
    [...(e.telegram_id ? [['🔓 Telegramni uzish', `ad:eu:${id}`]] : []), ['🗑 Bo\'shatish', `ad:ex:${id}`]],
    [['⬅️ Ro\'yxat', 'ad:el:a:0']],
  ])];
}

// ================================================================ jadvallar

async function scheduleList(env) {
  const rows = await all(env, `SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.schedule_id = s.id AND e.active = 1) AS n
    FROM schedules s WHERE s.active = 1 ORDER BY s.start_min, s.end_min`);
  const none = await one(env, 'SELECT COUNT(*) AS n FROM employees WHERE active = 1 AND schedule_id IS NULL');
  const text = [
    '🗓 <b>ISH JADVALLARI</b>',
    LINE,
    ...rows.map((s) => `🕗 <b>${hhmm(s.start_min)}–${hhmm(s.end_min)}</b> · ${daysLabel(s.days)} — ${s.n} kishi`),
    none.n ? `\n⚠️ Jadvalsiz xodimlar: <b>${none.n}</b> (eslatma va hisobot ularga ishlamaydi)` : '',
    '',
    '<i>Xodimga jadval berish: 👥 Xodimlar → xodim → 🗓 Jadval</i>',
  ].join('\n');
  return [text, inline([
    [['➕ Yangi jadval', 'ad:sch:new']],
    ...rows.filter((s) => !s.n).map((s) => [[`🗑 ${hhmm(s.start_min)}–${hhmm(s.end_min)} · ${daysLabel(s.days)}`, `ad:sch:del:${s.id}`]]),
  ])];
}

async function createSchedule(env, ctx, text) {
  const { uid } = ctx;
  const m = /^\s*(\d{1,2}[:.]\d{2})\s*[-–—]\s*(\d{1,2}[:.]\d{2})\s+(.+)$/.exec(text);
  const start = m && parseHHMM(m[1]);
  const end = m && parseHHMM(m[2]);
  const days = m && parseDaysSpec(m[3]);
  if (!m || start == null || end == null || !days || start === end) {
    return send(env, uid, '❗️ Tushunmadim. Masalan: <code>08:00-17:00 Du-Ju</code>', cancelKb());
  }
  const name = `${daysLabel(days)} ${hhmm(start)}–${hhmm(end)}`;
  const ex = await one(env, 'SELECT id, active FROM schedules WHERE name = ?', name);
  if (ex) await run(env, 'UPDATE schedules SET active = 1 WHERE id = ?', ex.id);
  else await run(env, 'INSERT INTO schedules (name, start_min, end_min, days) VALUES (?,?,?,?)', name, start, end, days);
  await clearSession(env, uid);
  await adminHome(env, uid, ctx, `✅ Jadval saqlandi: <b>${esc(name)}</b>${end < start ? '\n🌙 Tungi smena — ertasi kuni tugaydi.' : ''}`);
  return send(env, uid, ...(await scheduleList(env)));
}

// ================================================================ sozlamalar

async function settingsView(env) {
  const s = await getSettings(env);
  const admins = await one(env, 'SELECT COUNT(*) AS n FROM admins');
  return [[
    '⚙️ <b>SOZLAMALAR</b>',
    LINE,
    `📍 Hudud: <b>${esc(s.zoneName)}</b>`,
    `🌐 Markaz: <code>${s.lat}, ${s.lon}</code>`,
    `📏 Radius: <b>${s.radius} m</b>`,
    `📡 GPS aniqligi chegarasi: ±${s.maxAccuracy} m`,
    `🔔 Hisobot: smena boshlanib <b>${s.reportDelay}</b> daqiqadan keyin`,
    `👮 Adminlar: <b>${admins.n}</b>`,
    '',
    `🗺 <a href="https://maps.google.com/?q=${s.lat},${s.lon}">Xaritada ko'rish</a>`,
  ].join('\n'), inline([
    [['📍 Hudud markazi', 'ad:set:zone'], ['📏 Radius', 'ad:set:radius']],
    [['👮 Adminlar', 'ad:adm']],
  ])];
}

async function adminsView(env, uid) {
  const rows = await all(env, 'SELECT * FROM admins ORDER BY added_at');
  return [[
    '👮 <b>ADMINLAR</b>',
    LINE,
    ...rows.map((a) => `• ${esc(a.full_name || 'Admin')} — <code>${a.telegram_id}</code>${a.telegram_id === uid ? ' (siz)' : ''}`),
  ].join('\n'), inline([
    [['➕ Admin qo\'shish', 'ad:adm:add']],
    ...rows.filter((a) => a.telegram_id !== uid).map((a) => [[`🗑 ${a.full_name || a.telegram_id}`, `ad:adm:del:${a.telegram_id}`]]),
    [['⬅️ Sozlamalar', 'ad:set']],
  ])];
}

// ================================================================ Excel

/** Oylik davomat jadvallari: {daily, sum, rq} — har biri sarlavha + qatorlar. */
export async function monthData(env, ym, now) {
  const first = `${ym}-01`;
  const today = local(now).date;
  const nextMonth = addDays(`${addDays(first, 32).slice(0, 7)}-01`, 0);
  const last = addDays(nextMonth, -1) < today ? addDays(nextMonth, -1) : today;
  const settings = await getSettings(env);
  const [emps, atts, reqs] = await Promise.all([
    all(env, `${EMP_SELECT} ORDER BY e.full_name`),
    all(env, 'SELECT * FROM attendance WHERE work_date >= ? AND work_date < ?', first, nextMonth),
    all(env, 'SELECT * FROM requests WHERE for_date >= ? AND for_date < ? ORDER BY for_date, id', first, nextMonth),
  ]);
  const attKey = new Map(atts.map((a) => [`${a.employee_id}|${a.work_date}`, a]));
  const approved = new Map();
  for (const r of reqs) if (r.status === 'approved') approved.set(`${r.employee_id}|${r.for_date}|${r.kind}`, r);
  const absenceOf = (empId, d) => ['sick', 'family', 'other'].map((k) => approved.get(`${empId}|${d}|${k}`)).find(Boolean);
  const empById2 = new Map(emps.map((e) => [e.id, e]));

  const daily = [['Sana', 'Kun', 'Xodim', 'Telefon', "Bo'lim", 'Lavozim', 'Jadval', 'Keldi', 'Ketdi', 'Kechikish (daq)', 'Erta ketish (daq)', 'Ishlagan (soat)', 'Holat']];
  const totals = new Map();
  const tot = (e) => totals.get(e.id) || totals.set(e.id, { e, plan: 0, came: 0, lateN: 0, lateMin: 0, absent: 0, excused: 0, earlyN: 0, worked: 0, missed: 0 }).get(e.id);

  for (let d = first; d <= last; d = addDays(d, 1)) {
    for (const e of emps) {
      const a = attKey.get(`${e.id}|${d}`);
      const sh = e.active && d >= countFrom(settings, e) ? shiftOn(e, d) : null;
      if (!a && !sh) continue;
      if (!a && sh && d === today && now < sh.endMs) continue; // bugungi smena hali tugamagan
      const t = tot(e);
      if (sh) t.plan++;
      let status;
      if (a) {
        t.came++; t.worked += a.worked_min || 0;
        if (a.late_min > 0) { t.lateN++; t.lateMin += a.late_min; }
        if (a.early_leave_min > 10) t.earlyN++;
        if (a.missed_checkout) t.missed++;
        const lateEx = approved.get(`${e.id}|${d}|late`);
        status = a.sched_start_min == null ? 'Jadvaldan tashqari'
          : a.late_min > 0 ? `Kech keldi${lateEx ? ' (uzrli)' : ''}` : "O'z vaqtida";
        if (a.missed_checkout) status += ' · ketish belgilanmagan';
        else if (a.early_leave_min > 10) status += ` · erta ketdi${approved.get(`${e.id}|${d}|early`) ? ' (uzrli)' : ''}`;
      } else {
        const ex = absenceOf(e.id, d);
        if (ex) { t.excused++; status = `Uzrli: ${REQUEST_KINDS[ex.kind].short}`; } else { t.absent++; status = 'Kelmadi'; }
      }
      const sched = a?.sched_start_min != null ? `${hhmm(a.sched_start_min)}-${hhmm(a.sched_end_min)}` : sh ? `${hhmm(sh.startMin)}-${hhmm(sh.endMin)}` : '';
      daily.push([ddmm(d), DAY_SHORT[dowOf(d)], e.full_name, fmtPhone(e.phone), e.dept || '', e.position || '', sched,
        a ? timeOf(a.check_in_at) : '', a?.check_out_at ? timeOf(a.check_out_at) : '',
        a ? a.late_min : '', a ? a.early_leave_min : '', a?.worked_min != null ? Math.round(a.worked_min / 6) / 10 : '', status]);
    }
  }

  const sum = [['Xodim', 'Telefon', "Bo'lim", 'Lavozim', 'Ish kunlari (jadval)', 'Keldi', 'Kechikdi (marta)', 'Kechikish (daq)', 'Kelmadi', 'Uzrli', 'Erta ketdi (marta)', 'Ketish belgilanmagan', 'Ishlagan (soat)']];
  for (const t of [...totals.values()].sort((a, b) => a.e.full_name.localeCompare(b.e.full_name))) {
    sum.push([t.e.full_name, fmtPhone(t.e.phone), t.e.dept || '', t.e.position || '', t.plan, t.came, t.lateN, t.lateMin, t.absent, t.excused, t.earlyN, t.missed, Math.round(t.worked / 6) / 10]);
  }
  const STATUS = { pending: 'Kutilmoqda', approved: 'Tasdiqlangan', rejected: 'Rad etilgan' };
  const rq = [['#', 'Sana', 'Xodim', 'Telefon', 'Turi', 'Sabab', 'Holat', 'Yuborilgan']];
  for (const r of reqs) {
    const e = empById2.get(r.employee_id);
    rq.push([r.id, ddmm(r.for_date), e?.full_name || '', fmtPhone(e?.phone), REQUEST_KINDS[r.kind]?.short || r.kind, r.reason, STATUS[r.status], `${ddmm(local(Date.parse(r.created_at)).date)} ${timeOf(r.created_at)}`]);
  }
  return { daily, sum, rq };
}

export async function monthXlsx(env, ym, now) {
  const { daily, sum, rq } = await monthData(env, ym, now);
  return buildXlsx([
    { name: 'Davomat', rows: daily, widths: [11, 5, 34, 18, 16, 20, 12, 8, 8, 10, 10, 10, 30] },
    { name: 'Jami', rows: sum, widths: [34, 18, 16, 20, 12, 8, 10, 10, 9, 8, 10, 12, 10] },
    { name: "So'rovlar", rows: rq, widths: [5, 11, 34, 18, 14, 50, 14, 17] },
  ]);
}

