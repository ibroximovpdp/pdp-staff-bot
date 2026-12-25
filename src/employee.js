// Xodim tomoni: ro'yxatdan o'tish, «Ishga keldim / Ishni tugatdim», so'rovlar, jadval, davomat.
import {
  one, all, run, iso, nowMs, local, addDays, localToMs, hhmm, timeOf, ddmm, ddmmShort, duration, daysLabel,
  distanceM, fmtDistance, normPhone, fmtPhone, esc, shortName, getSettings, countFrom, getSession, setSession, clearSession,
} from './util.js';
import { send, edit, answer, inline } from './tg.js';
import { B, LINE, employeeKb, phoneKb, cancelKb } from './ui.js';
import {
  empByTelegram, shiftOn, shiftForCheckin, openAttendance, scheduleLabel, dateLabel, weekdayShort, REQUEST_KINDS,
} from './shifts.js';
import { notifyAdmins } from './notify.js';

const MIN = 60_000;
const LOCATION_MAX_AGE_S = 90;    // lokatsiya xabari shundan eski bo'lsa — qabul qilinmaydi
const DOUBLE_TAP_MIN = 10;        // faqat jonli lokatsiyada (qaysi tugma ekani noma'lum): «keldim»dan keyin shuncha daqiqa «tugatdim» hisoblanmaydi
const EARLY_CONFIRM_MIN = 10;     // smena tugashiga shundan ko'p qolgan bo'lsa tasdiq so'raladi

// ---------------------------------------------------------------- umumiy

export async function employeeHome(env, uid, emp, isAdmin, text) {
  const open = await openAttendance(env, emp.id);
  return send(env, uid, text, employeeKb(!!open, isAdmin));
}

export const askPhone = (env, uid) => send(env, uid, [
  '👋 <b>Assalomu alaykum!</b>',
  '',
  'Bu — <b>PDP University</b> xodimlarining davomat boti.',
  '',
  '🔐 Kirish uchun pastdagi <b>«📱 Telefon raqamimni yuborish»</b> tugmasini bosing.',
  '',
  '<i>Raqamingiz xodimlar ro\'yxati bilan solishtiriladi — ism-familiyangizni bot o\'zi aniqlaydi.</i>',
].join('\n'), phoneKb());

function profileCard(emp) {
  return [
    `👤 <b>${esc(emp.full_name)}</b>`,
    emp.position ? `💼 ${esc(emp.position)}` : null,
    emp.dept ? `🏢 ${esc(emp.dept)}` : null,
    emp.start_min != null ? `🗓 Ish vaqti: <b>${daysLabel(emp.days)}, ${scheduleLabel(emp)}</b>` : '🗓 Ish vaqti: <i>hali belgilanmagan</i>',
  ].filter(Boolean).join('\n');
}

export const HELP_TEXT = [
  '❓ <b>BOTDAN FOYDALANISH</b>',
  LINE,
  '📍 <b>ISHGA KELDIM</b> — PDP hududiga kelganingizda bosing. Kichik oyna ochilib, joylashuvingizni telefondan oladi va bot uni tekshiradi. Birinchi marta «Ruxsat berish» ni bosing.',
  '',
  '🏁 <b>ISHNI TUGATDIM</b> — ish tugaganda, hali PDP hududidaligingizda bosing.',
  '',
  '📝 <b>Rahbarga so\'rov</b> — kasal bo\'lsangiz, kechiksangiz yoki erta ketishingiz kerak bo\'lsa.',
  '',
  '🔔 Ish boshlanishidan <b>1 soat</b> va <b>10 daqiqa</b> oldin, tugashidan <b>10 daqiqa</b> oldin eslatib turaman.',
  LINE,
  '⚠️ <b>Muhim</b>',
  '• Telefoningizda joylashuv (GPS) yoqilgan bo\'lsin.',
  '• Faqat pastdagi katta tugmadan foydalaning — 📎 orqali yuborilgan yoki forward qilingan lokatsiya qabul qilinmaydi.',
  '• Telefon raqamingiz o\'zgarsa, rahbaringizga ayting.',
].join('\n');

// ---------------------------------------------------------------- ro'yxatdan o'tish

export async function onContact(env, msg, ctx) {
  const { uid } = ctx;
  const c = msg.contact;
  if (!c.user_id || c.user_id !== uid) {
    return send(env, uid, '⛔️ Faqat <b>o\'zingizning</b> raqamingizni yuboring — pastdagi tugmani bosing 👇', phoneKb());
  }
  const phone = normPhone(c.phone_number);
  if (ctx.emp) return employeeHome(env, uid, ctx.emp, ctx.admin, `✅ Siz allaqachon ro'yxatdan o'tgansiz, <b>${esc(shortName(ctx.emp.full_name))}</b>.`);

  const emp = phone ? await one(env, 'SELECT * FROM employees WHERE phone = ? AND active = 1', phone) : null;
  const tgName = esc([msg.from.first_name, msg.from.last_name].filter(Boolean).join(' '));
  const tgUser = msg.from.username ? ` (@${esc(msg.from.username)})` : '';
  if (!emp) {
    await notifyAdmins(env, [
      '🔔 <b>Ro\'yxatda yo\'q raqam bilan kirishga urinish</b>',
      `📞 ${fmtPhone(phone || c.phone_number)}`,
      `👤 Telegram: ${tgName}${tgUser}`,
      '',
      '<i>Agar bu xodim bo\'lsa: «👥 Xodimlar» → xodimni tanlab → «📞 Raqam».</i>',
    ].join('\n'));
    return send(env, uid, [
      '😔 <b>Raqamingiz xodimlar ro\'yxatida topilmadi</b>',
      '',
      `📞 ${fmtPhone(phone || c.phone_number)}`,
      '',
      'Rahbaringizga shu raqamni ayting — ro\'yxatga qo\'shilgach, qayta /start bosing.',
    ].join('\n'), phoneKb());
  }
  if (emp.telegram_id && emp.telegram_id !== uid) {
    await notifyAdmins(env, [
      '⚠️ <b>Shubhali urinish</b>',
      `«${esc(emp.full_name)}» raqami bilan <b>boshqa</b> Telegram akkauntdan kirishga urinishdi.`,
      `👤 Telegram: ${tgName}${tgUser}`,
      '',
      '<i>Agar xodim telefonini almashtirgan bo\'lsa: «👥 Xodimlar» → xodim → «🔓 Telegramni uzish».</i>',
    ].join('\n'));
    return send(env, uid, '⛔️ Bu raqam boshqa Telegram akkauntga bog\'langan. Rahbaringizga murojaat qiling.');
  }
  await run(env, 'UPDATE employees SET telegram_id = ?, telegram_username = ?, registered_at = ? WHERE id = ?',
    uid, msg.from.username || null, iso(ctx.now), emp.id);
  const full = await empByTelegram(env, uid);
  await notifyAdmins(env, `🆕 <b>${esc(full.full_name)}</b> botga ulandi · 📞 ${fmtPhone(full.phone)}`);
  return employeeHome(env, uid, full, ctx.admin, [
    `🎉 <b>Xush kelibsiz, ${esc(shortName(full.full_name))}!</b>`,
    'Siz muvaffaqiyatli ro\'yxatdan o\'tdingiz ✅',
    LINE,
    profileCard(full),
    LINE,
    '<b>Qanday ishlaydi?</b>',
    '1️⃣ Ishga kelganingizda pastdagi katta <b>📍 ISHGA KELDIM</b> tugmasini bosing.',
    '2️⃣ Ish tugaganda o\'sha joyda <b>🏁 ISHNI TUGATDIM</b> chiqadi — uni bosing.',
    '3️⃣ Kela olmasangiz — <b>📝 Rahbarga so\'rov</b> yuboring.',
    '',
    '🔔 Ish boshlanishidan 1 soat va 10 daqiqa oldin eslatib turaman.',
  ].join('\n'));
}

// ---------------------------------------------------------------- lokatsiya

function rejectText(kind, info) {
  switch (kind) {
    case 'forwarded': return '⛔️ <b>Forward qilingan lokatsiya qabul qilinmaydi.</b>\n\nPastdagi katta 📍 tugmani o\'zingiz bosing.';
    case 'venue': return '⛔️ <b>Manzil tanlash qabul qilinmaydi.</b>\n\nPastdagi katta 📍 tugmani bosing — telefoningiz joylashuvi avtomatik yuboriladi.';
    case 'stale': return '⛔️ <b>Bu lokatsiya eskirgan.</b>\n\nPastdagi 📍 tugmani qayta bosing.';
    case 'manual': return '⛔️ <b>Bunday lokatsiya qabul qilinmaydi.</b>\n\n📎 orqali yuborilgan lokatsiyani xaritadan tanlash mumkin. Faqat pastdagi katta <b>📍 ISHGA KELDIM</b> tugmasini bosing — joylashuv telefoningizdan avtomatik olinadi.';
    case 'invalid': return '⛔️ Joylashuv ma\'lumoti buzilgan. Pastdagi katta tugmani qayta bosing.';
    case 'inaccurate': return [
      `📡 <b>GPS aniqligi juda past</b> (±${Math.round(info.acc)} m)`,
      '',
      '• Telefonda joylashuv <b>«Aniq / High accuracy»</b> rejimida bo\'lsin',
      '• GPS va Wi‑Fi yoqilgan bo\'lsin',
      '• Bir necha soniya kutib, tugmani qayta bosing',
    ].join('\n');
    case 'outside': return [
      '🚫 <b>Siz PDP University hududida emassiz</b>',
      '',
      `📏 Hududgacha: <b>${fmtDistance(Math.max(0, info.dist - info.radius))}</b>`,
      `📍 Ruxsat etilgan radius: ${info.radius} m`,
      '',
      'PDP hududiga yetib kelgach, tugmani qayta bosing.',
    ].join('\n');
    default: return '⛔️ Lokatsiya qabul qilinmadi.';
  }
}

/** Lokatsiyani tekshiradi: {ok, kind, lat, lon, acc, dist, live, src}
 *  Qabul qilinadi: katta tugma ochadigan Mini App ma'lumoti (web_app_data) yoki jonli lokatsiya.
 *  📎 orqali qo'lda yuborilgan oddiy lokatsiya (xaritadan tanlash mumkin) — rad etiladi. */
export function checkLocation(msg, settings, now) {
  let lat, lon, acc = null, live = false, src, action = null;
  if (msg.web_app_data) {
    let d = null;
    try { d = JSON.parse(msg.web_app_data.data); } catch { /* noto'g'ri JSON */ }
    if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lon) || Math.abs(d.lat) > 90 || Math.abs(d.lon) > 180) {
      return { ok: false, kind: 'invalid', lat: null, lon: null, acc: null, dist: 0, live: false, radius: settings.radius };
    }
    ({ lat, lon } = d);
    acc = Number.isFinite(d.acc) ? d.acc : null;
    src = 'app';
    action = d.a === 'out' ? 'out' : d.a === 'in' ? 'in' : null; // qaysi tugma bosilgan
  } else {
    const loc = msg.location;
    lat = loc.latitude; lon = loc.longitude;
    acc = loc.horizontal_accuracy ?? null;
    live = !!loc.live_period;
    src = live ? 'live' : 'location';
  }
  const dist = distanceM(settings.lat, settings.lon, lat, lon);
  const base = { lat, lon, acc, dist, live, src, action, radius: settings.radius };
  if (msg.forward_origin || msg.forward_date || msg.forward_from) return { ...base, ok: false, kind: 'forwarded' };
  if (msg.venue) return { ...base, ok: false, kind: 'venue' };
  if (now - msg.date * 1000 > LOCATION_MAX_AGE_S * 1000) return { ...base, ok: false, kind: 'stale' };
  if (src === 'location' && settings.requireGps) return { ...base, ok: false, kind: 'manual' };
  if (acc != null && acc > settings.maxAccuracy) return { ...base, ok: false, kind: 'inaccurate' };
  if (dist > settings.radius) return { ...base, ok: false, kind: 'outside' };
  return { ...base, ok: true, kind: 'ok' };
}

const logAttempt = (env, uid, empId, now, c, result) =>
  run(env, 'INSERT INTO location_attempts (telegram_id, employee_id, at, lat, lon, accuracy, distance, live, result) VALUES (?,?,?,?,?,?,?,?,?)',
    uid, empId, iso(now), c.lat, c.lon, c.acc, Math.round(c.dist || 0), c.src === 'app' ? 2 : c.live ? 1 : 0, result);

export async function onEmployeeLocation(env, msg, ctx) {
  const { uid, emp, now } = ctx;
  const settings = await getSettings(env);
  const c = checkLocation(msg, settings, now);
  if (!c.ok) {
    await logAttempt(env, uid, emp.id, now, c, c.kind);
    return employeeHome(env, uid, emp, ctx.admin, rejectText(c.kind, { acc: c.acc, dist: c.dist, radius: settings.radius }));
  }
  const open = await openAttendance(env, emp.id);
  if (c.action === 'out' && !open) {
    await logAttempt(env, uid, emp.id, now, c, 'repeat');
    return employeeHome(env, uid, emp, ctx.admin, 'ℹ️ Siz hozir ishda emassiz.\nIshga kelganingizda 📍 <b>ISHGA KELDIM</b> tugmasini bosing.');
  }
  if (c.action === 'in' && open) {
    await logAttempt(env, uid, emp.id, now, c, 'repeat');
    return employeeHome(env, uid, emp, ctx.admin,
      `ℹ️ Siz <b>${timeOf(open.check_in_at)}</b> da ishga kelgansiz.\nIsh tugaganda 🏁 <b>ISHNI TUGATDIM</b> tugmasini bosing.`);
  }
  if (open) return checkOut(env, ctx, open, c, settings, false);
  return checkIn(env, ctx, c, settings);
}

async function checkIn(env, ctx, c, settings) {
  const { uid, emp, now } = ctx;
  const shift = shiftForCheckin(emp, now);
  const workDate = shift ? shift.date : local(now).date;
  const done = await one(env, 'SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?', emp.id, workDate);
  if (done) {
    await logAttempt(env, uid, emp.id, now, c, 'repeat');
    return employeeHome(env, uid, emp, ctx.admin,
      `ℹ️ Bugungi ishingiz allaqachon yakunlangan: <b>${timeOf(done.check_in_at)} – ${done.check_out_at ? timeOf(done.check_out_at) : '…'}</b>`);
  }
  const late = shift ? Math.max(0, Math.floor((now - shift.startMs) / MIN) - settings.grace) : 0;
  await run(env, `INSERT INTO attendance (employee_id, work_date, sched_start_min, sched_end_min, check_in_at, in_lat, in_lon, in_accuracy, in_distance, late_min)
                  VALUES (?,?,?,?,?,?,?,?,?,?)`,
    emp.id, workDate, shift ? shift.startMin : null, shift ? shift.endMin : null, iso(now), c.lat, c.lon, c.acc, Math.round(c.dist), late);
  await logAttempt(env, uid, emp.id, now, c, 'in');

  const lateReq = shift && late > 0
    ? await one(env, "SELECT id FROM requests WHERE employee_id = ? AND for_date = ? AND kind = 'late' AND status = 'approved'", emp.id, workDate)
    : null;
  let verdict;
  if (!shift) verdict = '🔹 Bugun jadvalingiz bo\'yicha ish kuni emas — kelganingiz qayd etildi.';
  else if (late === 0) verdict = '🟢 <b>O\'z vaqtida keldingiz!</b> Xayrli ish kuni 💪';
  else verdict = `🟠 <b>${duration(late)} kechikdingiz.</b>${lateReq ? ' (uzrli — so\'rovingiz tasdiqlangan)' : ''}\nXayrli ish kuni 💪`;

  // Hisobot allaqachon ketgan bo'lsa, kech kelganni adminlarga alohida xabar qilamiz.
  if (shift && late > 0) {
    const reported = await one(env, 'SELECT 1 AS x FROM reports WHERE work_date = ? AND start_min = ?', workDate, shift.startMin);
    if (reported) {
      await notifyAdmins(env, [
        `🕐 <b>Kech keldi</b>${lateReq ? ' (uzrli)' : ''}`,
        `👤 <b>${esc(emp.full_name)}</b>`,
        `🕗 ${timeOf(iso(now))} · 🟠 ${duration(late)} kechikish`,
        `📞 ${fmtPhone(emp.phone)}`,
      ].join('\n'));
    }
  }
  return send(env, uid, [
    '✅ <b>ISHINGIZ BOSHLANDI!</b>',
    LINE,
    `👤 ${esc(emp.full_name)}`,
    `🕗 Kelgan vaqt: <b>${timeOf(iso(now))}</b>`,
    shift ? `🗓 Ish vaqti: ${hhmm(shift.startMin)} – ${hhmm(shift.endMin)}` : null,
    `📍 ${esc(settings.zoneName)} · ${fmtDistance(c.dist)}`,
    LINE,
    verdict,
    '',
    '<i>Ish tugaganda pastdagi 🏁 ISHNI TUGATDIM tugmasini bosing.</i>',
  ].filter((x) => x !== null).join('\n'), employeeKb(true, ctx.admin));
}

async function checkOut(env, ctx, att, c, settings, confirmed) {
  const { uid, emp, now } = ctx;
  const sinceIn = (now - Date.parse(att.check_in_at)) / MIN;
  if (!c.action && sinceIn < DOUBLE_TAP_MIN) { // jonli lokatsiya: tasodifiy takror
    await logAttempt(env, uid, emp.id, now, c, 'repeat');
    return employeeHome(env, uid, emp, ctx.admin,
      `ℹ️ Siz <b>${timeOf(att.check_in_at)}</b> da ishga kelgansiz.\nIsh tugaganda 🏁 <b>ISHNI TUGATDIM</b> tugmasini bosing.`);
  }
  const endMs = att.sched_end_min != null ? shiftEndMs(att) : null;
  const earlyMin = endMs ? Math.max(0, Math.floor((endMs - now) / MIN)) : 0;
  if (!confirmed && earlyMin > EARLY_CONFIRM_MIN) {
    await setSession(env, uid, 'confirm_out', { att: att.id, c, at: now });
    return send(env, uid, [
      '⚠️ <b>Ish vaqti hali tugamagan</b>',
      '',
      `🗓 Ish vaqtingiz: <b>${hhmm(att.sched_end_min)}</b> gacha`,
      `⏳ Qolgan vaqt: <b>${duration(earlyMin)}</b>`,
      '',
      'Ishni hozir tugatasizmi? Erta ketganingiz haqida rahbarga xabar boradi.',
    ].join('\n'), inline([[['✅ Ha, ishni tugatdim', 'out:yes'], ['↩️ Yo\'q, ishlayapman', 'out:no']]]));
  }
  const worked = Math.round((now - Date.parse(att.check_in_at)) / MIN);
  const early = earlyMin > 0 ? earlyMin : 0;
  await run(env, `UPDATE attendance SET check_out_at = ?, out_lat = ?, out_lon = ?, out_accuracy = ?, out_distance = ?, early_leave_min = ?, worked_min = ?
                  WHERE id = ? AND check_out_at IS NULL`,
    iso(now), c.lat, c.lon, c.acc, Math.round(c.dist), early, worked, att.id);
  await logAttempt(env, uid, emp.id, now, c, 'out');
  if (early > EARLY_CONFIRM_MIN) {
    const earlyReq = await one(env, "SELECT id FROM requests WHERE employee_id = ? AND for_date = ? AND kind = 'early' AND status = 'approved'", emp.id, att.work_date);
    await notifyAdmins(env, [
      `🏃 <b>Erta ketdi</b>${earlyReq ? ' (uzrli — so\'rov tasdiqlangan)' : ''}`,
      `👤 <b>${esc(emp.full_name)}</b>`,
      `🕗 ${timeOf(att.check_in_at)} → 🏁 ${timeOf(iso(now))} (jadval: ${hhmm(att.sched_end_min)} gacha)`,
      `⏳ ${duration(early)} erta`,
      `📞 ${fmtPhone(emp.phone)}`,
    ].join('\n'));
  }
  return send(env, uid, [
    '🏁 <b>ISH KUNI YAKUNLANDI!</b>',
    LINE,
    `👤 ${esc(emp.full_name)}`,
    `🕗 Keldi: <b>${timeOf(att.check_in_at)}</b>`,
    `🏁 Ketdi: <b>${timeOf(iso(now))}</b>`,
    `⏱ Ishlagan vaqt: <b>${duration(worked)}</b>`,
    LINE,
    early > EARLY_CONFIRM_MIN ? `⚠️ ${duration(early)} erta ketdingiz — rahbarga xabar berildi.` : 'Rahmat! Yaxshi dam oling 🌙',
  ].join('\n'), employeeKb(false, ctx.admin));
}

export function shiftEndMs(att) {
  let end = localToMs(att.work_date, att.sched_end_min);
  if (att.sched_end_min <= att.sched_start_min) end += 1440 * MIN;
  return end;
}

// ---------------------------------------------------------------- matnli tugmalar

export async function onEmployeeText(env, msg, ctx) {
  const { uid, emp, session } = ctx;
  const text = (msg.text || '').trim();

  if (session.state === 'rq_reason' && text !== B.CANCEL) return saveRequest(env, ctx, text);

  switch (text) {
    case B.IN:
    case B.OUT:
      // Eski Telegram versiyasida Mini App ochilmasa, tugma oddiy matn yuboradi.
      return employeeHome(env, uid, emp, ctx.admin, '📱 Telegram ilovangizni <b>yangilang</b> va tugmani telefoningizdan qayta bosing.');
    case B.REQ: return requestMenu(env, uid);
    case B.MYSCH: return mySchedule(env, ctx);
    case B.MYATT: return myAttendance(env, ctx);
    case B.HELP: return employeeHome(env, uid, emp, ctx.admin, HELP_TEXT);
    case B.CANCEL:
      await clearSession(env, uid);
      return employeeHome(env, uid, emp, ctx.admin, '↩️ Bekor qilindi.');
    default:
      return employeeHome(env, uid, emp, ctx.admin, `👇 Pastdagi tugmalardan foydalaning, <b>${esc(shortName(emp.full_name))}</b>.`);
  }
}

// ---------------------------------------------------------------- so'rovlar

const requestMenuMarkup = () => inline([
  ...Object.entries(REQUEST_KINDS).map(([k, v]) => [[`${v.icon} ${v.label}`, `rq:k:${k}`]]),
  [['📋 Mening so\'rovlarim', 'rq:my']],
]);

const requestMenu = (env, uid) => send(env, uid, [
  '📝 <b>RAHBARGA SO\'ROV</b>',
  '',
  'Sababni tanlang 👇',
  '<i>So\'rov darhol rahbarga boradi, javobini shu yerda olasiz.</i>',
].join('\n'), requestMenuMarkup());

const STATUS = { pending: '⏳ Ko\'rib chiqilmoqda', approved: '✅ Tasdiqlangan', rejected: '❌ Rad etilgan' };

export async function onEmployeeCallback(env, cq, ctx) {
  const { uid, emp, now } = ctx;
  const data = cq.data;
  const msgId = cq.message?.message_id;

  if (data === 'out:yes' || data === 'out:no') {
    const s = ctx.session;
    if (data === 'out:no') {
      await clearSession(env, uid);
      await answer(env, cq.id);
      return edit(env, uid, msgId, '👍 Yaxshi, ishda davom eting! Ish tugaganda 🏁 tugmani bosing.');
    }
    if (s.state !== 'confirm_out' || now - s.data.at > 3 * 60_000) {
      await answer(env, cq.id, 'Vaqt o\'tib ketdi — 🏁 tugmani qayta bosing.', true);
      return edit(env, uid, msgId, '⌛️ Tasdiqlash vaqti o\'tdi. Pastdagi 🏁 <b>ISHNI TUGATDIM</b> tugmasini qayta bosing.');
    }
    const att = await one(env, 'SELECT * FROM attendance WHERE id = ? AND employee_id = ? AND check_out_at IS NULL', s.data.att, emp.id);
    await clearSession(env, uid);
    await answer(env, cq.id);
    if (!att) return edit(env, uid, msgId, 'ℹ️ Ish allaqachon yakunlangan.');
    await edit(env, uid, msgId, '✅ Tasdiqlandi.');
    return checkOut(env, ctx, att, s.data.c, await getSettings(env), true);
  }

  if (data === 'rq:menu') {
    await answer(env, cq.id);
    return edit(env, uid, msgId, '📝 <b>RAHBARGA SO\'ROV</b>\n\nSababni tanlang 👇', requestMenuMarkup());
  }

  if (data === 'rq:my') {
    await answer(env, cq.id);
    const rows = await all(env, 'SELECT * FROM requests WHERE employee_id = ? ORDER BY id DESC LIMIT 8', emp.id);
    const lines = ['📋 <b>MENING SO\'ROVLARIM</b>', LINE];
    if (!rows.length) lines.push('<i>Hali so\'rov yubormagansiz.</i>');
    for (const r of rows) {
      const k = REQUEST_KINDS[r.kind];
      lines.push(`${k.icon} <b>${k.short}</b> · ${ddmm(r.for_date)}\n${STATUS[r.status]}\n<i>${esc(r.reason)}</i>`, '');
    }
    return edit(env, uid, msgId, lines.join('\n'), inline([[['⬅️ Orqaga', 'rq:menu']]]));
  }

  let m = /^rq:k:(\w+)$/.exec(data);
  if (m && REQUEST_KINDS[m[1]]) {
    await answer(env, cq.id);
    const today = local(now).date;
    const days = [0, 1, 2].map((n) => addDays(today, n));
    const names = ['Bugun', 'Ertaga', 'Indinga'];
    const k = REQUEST_KINDS[m[1]];
    return edit(env, uid, msgId, `${k.icon} <b>${k.label}</b>\n\n📅 Qaysi kun uchun?`, inline([
      days.map((d, i) => [`${names[i]} · ${ddmmShort(d)}`, `rq:d:${m[1]}:${d}`]),
      [['⬅️ Orqaga', 'rq:menu']],
    ]));
  }

  m = /^rq:d:(\w+):(\d{4}-\d{2}-\d{2})$/.exec(data);
  if (m && REQUEST_KINDS[m[1]]) {
    await answer(env, cq.id);
    const today = local(now).date;
    if (m[2] < today) return edit(env, uid, msgId, '⌛️ Bu sana o\'tib ketgan. Qaytadan 📝 Rahbarga so\'rov bosing.');
    const k = REQUEST_KINDS[m[1]];
    await setSession(env, uid, 'rq_reason', { kind: m[1], date: m[2] });
    await edit(env, uid, msgId, `${k.icon} <b>${k.label}</b>\n📅 ${dateLabel(m[2])}`);
    return send(env, uid, '✍️ <b>Sababini qisqacha yozing</b>\n\n<i>Masalan: «Isitmam baland, shifokorga boraman»</i>', cancelKb());
  }

  return answer(env, cq.id);
}

async function saveRequest(env, ctx, text) {
  const { uid, emp, session, now } = ctx;
  const { kind, date } = session.data;
  if (text.length < 3) return send(env, uid, '✍️ Sababni biroz batafsilroq yozing (kamida 3 ta belgi).', cancelKb());
  if (text.length > 500) return send(env, uid, '✍️ Juda uzun. 500 belgigacha qisqartiring.', cancelKb());
  const dup = await one(env, "SELECT id, status FROM requests WHERE employee_id = ? AND for_date = ? AND kind = ? AND status != 'rejected'", emp.id, date, kind);
  await clearSession(env, uid);
  if (dup) return employeeHome(env, uid, emp, ctx.admin, `ℹ️ Bu kun uchun shunday so'rov allaqachon bor: ${STATUS[dup.status]}.`);
  const r = await run(env, 'INSERT INTO requests (employee_id, kind, for_date, reason, created_at) VALUES (?,?,?,?,?)',
    emp.id, kind, date, text, iso(now));
  const id = r.meta.last_row_id;
  const k = REQUEST_KINDS[kind];
  const sent = await notifyAdmins(env, requestAdminText({ id, kind, for_date: date, reason: text, status: 'pending' }, emp),
    inline([[['✅ Tasdiqlash', `ad:rq:ok:${id}`], ['❌ Rad etish', `ad:rq:no:${id}`]]]));
  for (const s of sent) {
    await run(env, 'INSERT OR IGNORE INTO request_messages (request_id, chat_id, message_id) VALUES (?,?,?)', id, s.chat_id, s.message_id);
  }
  return employeeHome(env, uid, emp, ctx.admin, [
    '📨 <b>So\'rovingiz rahbarga yuborildi!</b>',
    LINE,
    `${k.icon} ${k.label}`,
    `📅 ${dateLabel(date)}`,
    `💬 <i>${esc(text)}</i>`,
    LINE,
    '⏳ Javob kelishi bilan sizga xabar beraman.',
  ].join('\n'));
}

export function requestAdminText(r, emp) {
  const k = REQUEST_KINDS[r.kind];
  return [
    `📝 <b>YANGI SO'ROV #${r.id}</b>`,
    LINE,
    `👤 <b>${esc(emp.full_name)}</b>`,
    emp.position ? `💼 ${esc(emp.position)}${emp.dept ? ` · ${esc(emp.dept)}` : ''}` : null,
    `📞 ${fmtPhone(emp.phone)}`,
    '',
    `${k.icon} <b>${k.label}</b>`,
    `📅 ${dateLabel(r.for_date)}`,
    `💬 <i>${esc(r.reason)}</i>`,
  ].filter((x) => x !== null).join('\n');
}

// ---------------------------------------------------------------- jadval va davomat

async function mySchedule(env, ctx) {
  const { uid, emp, now } = ctx;
  const today = local(now).date;
  const lines = ['📅 <b>MENING JADVALIM</b>', LINE, profileCard(emp), LINE];
  if (emp.start_min == null) {
    lines.push('<i>Ish jadvalingiz hali belgilanmagan. Rahbaringizga murojaat qiling.</i>');
  } else {
    const reqs = await all(env, "SELECT for_date, kind FROM requests WHERE employee_id = ? AND status = 'approved' AND for_date >= ?", emp.id, today);
    const excused = new Map(reqs.filter((r) => REQUEST_KINDS[r.kind].absence).map((r) => [r.for_date, r.kind]));
    lines.push('<b>Shu hafta:</b>');
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, i);
      const sh = shiftOn(emp, d);
      const mark = i === 0 ? ' 👈 bugun' : '';
      const ex = excused.get(d);
      const body = ex ? `${REQUEST_KINDS[ex].icon} uzrli` : sh ? `<b>${hhmm(sh.startMin)} – ${hhmm(sh.endMin)}</b>` : '😴 dam olish';
      lines.push(`${weekdayShort(d)} ${ddmmShort(d)} — ${body}${mark}`);
    }
  }
  return employeeHome(env, uid, emp, ctx.admin, lines.join('\n'));
}

async function myAttendance(env, ctx) {
  const { uid, emp, now } = ctx;
  const today = local(now).date;
  const monthStart = `${today.slice(0, 8)}01`;
  const [atts, reqs] = await Promise.all([
    all(env, 'SELECT * FROM attendance WHERE employee_id = ? AND work_date >= ? ORDER BY work_date', emp.id, monthStart),
    all(env, "SELECT for_date, kind FROM requests WHERE employee_id = ? AND status = 'approved' AND for_date >= ?", emp.id, monthStart),
  ]);
  const from = countFrom(await getSettings(env), emp);
  const attBy = new Map(atts.map((a) => [a.work_date, a]));
  const exBy = new Map(reqs.filter((r) => REQUEST_KINDS[r.kind].absence).map((r) => [r.for_date, r.kind]));
  let came = 0, lateN = 0, lateSum = 0, absent = 0, excused = 0, worked = 0;
  const rows = [];
  for (let d = monthStart; d <= today; d = addDays(d, 1)) {
    const sh = d >= from ? shiftOn(emp, d) : null;
    const a = attBy.get(d);
    if (a) {
      came++; worked += a.worked_min || 0;
      if (a.late_min > 0) { lateN++; lateSum += a.late_min; }
      const out = a.check_out_at ? timeOf(a.check_out_at) : a.missed_checkout ? '❔' : '…';
      rows.push(`${weekdayShort(d)} ${ddmmShort(d)} — ✅ ${timeOf(a.check_in_at)}–${out}${a.late_min > 0 ? ` · 🟠 ${a.late_min} daq` : ''}`);
    } else if (sh) {
      if (exBy.has(d)) { excused++; rows.push(`${weekdayShort(d)} ${ddmmShort(d)} — 📝 uzrli`); }
      else if (d < today || now > sh.endMs) { absent++; rows.push(`${weekdayShort(d)} ${ddmmShort(d)} — ❌ kelmagan`); }
    }
  }
  const lines = [
    `📊 <b>MENING DAVOMATIM</b> · ${MONTHS[+today.slice(5, 7)]}`,
    LINE,
    `✅ Kelgan kunlar: <b>${came}</b>`,
    `🟠 Kechikishlar: <b>${lateN}</b>${lateSum ? ` (jami ${duration(lateSum)})` : ''}`,
    `❌ Kelmagan: <b>${absent}</b>   📝 Uzrli: <b>${excused}</b>`,
    `⏱ Ishlangan vaqt: <b>${duration(worked)}</b>`,
    LINE,
  ];
  if (rows.length) lines.push('<b>Oxirgi kunlar:</b>', ...rows.slice(-10));
  else lines.push('<i>Bu oy hali ma\'lumot yo\'q.</i>');
  return employeeHome(env, uid, emp, ctx.admin, lines.join('\n'));
}

export const MONTHS = ['', 'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
