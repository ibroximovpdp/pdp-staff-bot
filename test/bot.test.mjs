// To'liq oqim testi: haqiqiy Worker kodi + soxta Telegram + SQLite (D1 o'rniga).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import worker from '../src/index.js';
import { runCron } from '../src/cron.js';
import { shiftOn, shiftForCheckin } from '../src/shifts.js';
import { parseDaysSpec, daysLabel, normPhone } from '../src/util.js';
import { B } from '../src/ui.js';
import { makeEnv, update, tash } from './harness.mjs';

const ADMIN = 100000001, ADMIN2 = 100000002, EMP_TG = 555001, STRANGER = 777;
const PDP = { latitude: 41.234382, longitude: 69.21574 };
const NEAR = { latitude: 41.2346, longitude: 69.2159 }; // ~30 m
const FAR = { latitude: 41.30, longitude: 69.24 };     // ~7 km

const { env, calls } = makeEnv(tash('2026-12-17 06:30')); // Payshanba
const at = (s) => { env.FAKE_NOW = tash(s); };
const nowSec = () => Math.floor(Date.parse(env.FAKE_NOW) / 1000);
const user = (id) => ({ id, is_bot: false, first_name: `U${id}`, username: `u${id}` });

async function post(upd, secret = 's3cret') {
  const r = await worker.fetch(new Request('https://bot.test/telegram', {
    method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify(upd),
  }), env);
  return r.status;
}
const msg = (from, extra) => post(update({ message: { message_id: 1, date: nowSec(), chat: { id: from, type: 'private' }, from: user(from), ...extra } }));
const text = (from, t) => msg(from, { text: t });
// katta tugma → Mini App → sendData
const loc = (from, l, extra = {}, acc = 15, a = 'in') => msg(from, { web_app_data: { button_text: a === 'out' ? B.OUT : B.IN, data: JSON.stringify({ v: 1, a, lat: l.latitude, lon: l.longitude, acc, src: 'tg' }) }, ...extra });
const out = (from, l) => loc(from, l, {}, 15, 'out');
const cb = (from, data) => post(update({ callback_query: { id: `cq${Math.random()}`, from: user(from), data, message: { message_id: 42, chat: { id: from, type: 'private' } } } }));
const take = () => calls.splice(0);
const to = (list, chat) => list.filter((c) => c.chat_id === chat);
const lastText = (list, chat) => to(list, chat).filter((c) => c.text).pop()?.text || '';
const db = env.DB.raw;

test('webhook maxfiy kalitsiz rad etiladi', async () => {
  assert.equal(await post(update({ message: {} }), 'wrong'), 403);
});

test('notanish odam: telefon so\'raladi', async () => {
  take();
  await text(STRANGER, '/start');
  const c = take();
  assert.match(lastText(c, STRANGER), /Telefon raqamimni yuborish/);
  assert.equal(to(c, STRANGER)[0].reply_markup.keyboard[0][0].request_contact, true);
});

test('birovning kontakti qabul qilinmaydi', async () => {
  await msg(STRANGER, { contact: { phone_number: '+998901234567', user_id: 999 } });
  assert.match(lastText(take(), STRANGER), /o'zingizning/);
});

test('ro\'yxatda yo\'q raqam: rad + adminlarga xabar', async () => {
  await msg(STRANGER, { contact: { phone_number: '+998935550000', user_id: STRANGER } });
  const c = take();
  assert.match(lastText(c, STRANGER), /topilmadi/);
  assert.match(lastText(c, ADMIN), /Ro'yxatda yo'q raqam/);
  assert.match(lastText(c, ADMIN2), /93 555 00 00/);
});

test('admin xodimga raqam kiritadi', async () => {
  await cb(ADMIN, 'ad:ep:16');
  await text(ADMIN, '90 123 45 67');
  const c = take();
  assert.match(c.map((x) => x.text).join('\n'), /Raqam saqlandi: <b>\+998 90 123 45 67/);
  assert.equal(db.prepare('SELECT phone FROM employees WHERE id = 16').get().phone, '+998901234567');
});

test('xodim o\'z raqami bilan kiradi — ism bazadan', async () => {
  await msg(EMP_TG, { contact: { phone_number: '998901234567', user_id: EMP_TG } });
  const c = take();
  const t = lastText(c, EMP_TG);
  assert.match(t, /Xush kelibsiz, Saidova Hilola/);
  assert.match(t, /Du–Ju, 08:00 – 17:00/);
  const kb = to(c, EMP_TG).pop().reply_markup.keyboard;
  assert.equal(kb[0][0].text, B.IN);
  assert.equal(kb[0][0].web_app.url, 'https://bot.test/app?a=in');
  assert.match(lastText(c, ADMIN), /botga ulandi/);
});

test('boshqa akkaunt shu raqam bilan kira olmaydi', async () => {
  await msg(888, { contact: { phone_number: '+998901234567', user_id: 888 } });
  const c = take();
  assert.match(lastText(c, 888), /boshqa Telegram akkauntga/);
  assert.match(lastText(c, ADMIN), /Shubhali urinish/);
});

test('eslatma: 1 soat oldin (bir marta) va 10 daqiqa oldin', async () => {
  at('2026-12-17 07:00');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.match(lastText(take(), EMP_TG), /1 soatdan keyin ishingiz boshlanadi/);
  at('2026-12-17 07:01');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.equal(to(take(), EMP_TG).length, 0);
  at('2026-12-17 07:50');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.match(lastText(take(), EMP_TG), /10 daqiqadan keyin ish boshlanadi/);
});

test('aldash urinishlari rad etiladi', async () => {
  at('2026-12-17 07:58');
  await msg(EMP_TG, { location: { ...NEAR, horizontal_accuracy: 10 } }); // 📎 orqali qo'lda
  assert.match(lastText(take(), EMP_TG), /Bunday lokatsiya qabul qilinmaydi/);
  await msg(EMP_TG, { web_app_data: { button_text: B.IN, data: '{"lat":"x"}' } });
  assert.match(lastText(take(), EMP_TG), /buzilgan/);
  await loc(EMP_TG, NEAR, { forward_origin: { type: 'user' } });
  assert.match(lastText(take(), EMP_TG), /Forward/);
  await loc(EMP_TG, NEAR, { date: nowSec() - 600 });
  assert.match(lastText(take(), EMP_TG), /eskirgan/);
  await loc(EMP_TG, NEAR, {}, 900);
  assert.match(lastText(take(), EMP_TG), /GPS aniqligi juda past/);
  await loc(EMP_TG, FAR);
  assert.match(lastText(take(), EMP_TG), /hududida emassiz/);
  await msg(EMP_TG, { location: { ...NEAR, horizontal_accuracy: 15 }, venue: { title: 'x' } });
  assert.match(lastText(take(), EMP_TG), /Manzil tanlash/);
  await text(EMP_TG, '/start'); // katta tugma Mini App'ni ochadi
  assert.equal(to(take(), EMP_TG).pop().reply_markup.keyboard[0][0].web_app.url, 'https://bot.test/app?a=in');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM attendance').get().n, 0);
});

test('ISHGA KELDIM: 7 daqiqa kechikish, tugma TUGATDIM ga almashadi', async () => {
  at('2026-12-17 08:07');
  await loc(EMP_TG, NEAR);
  const c = take();
  const t = lastText(c, EMP_TG);
  assert.match(t, /ISHINGIZ BOSHLANDI/);
  assert.match(t, /08:07/);
  assert.match(t, /7 daqiqa kechikdingiz/);
  assert.equal(to(c, EMP_TG).pop().reply_markup.keyboard[0][0].text, B.OUT);
  const a = db.prepare('SELECT * FROM attendance').get();
  assert.equal(a.late_min, 7);
  assert.equal(a.work_date, '2026-12-17');
});

test('ikki marta bosish — ish tugatilmaydi', async () => {
  at('2026-12-17 08:10');
  await loc(EMP_TG, NEAR);
  assert.match(lastText(take(), EMP_TG), /08:07<\/b> da ishga kelgansiz/);
});

test('15 daqiqadan keyin adminlarga hisobot', async () => {
  at('2026-12-17 08:15');
  await runCron(env, Date.parse(env.FAKE_NOW));
  const c = take();
  for (const a of [ADMIN, ADMIN2]) {
    const t = lastText(c, a);
    assert.match(t, /HISOBOT · 08:00 smenasi/);
    assert.match(t, /Keldi: 1<\/b> \/ 3/);
    assert.match(t, /Saidova Hilola/);
    assert.match(t, /08:07/);
    assert.match(t, /7 daq<\/b> kechikdi/);
    assert.match(t, /\+998 90 123 45 67/);
    assert.match(t, /Kelmadi: 2/);
    assert.match(t, /Valiyeva Parvina/);
  }
  // 06:00/06:30/07:00 smenalari hisoboti ham (oynasi o'tib ketgan bo'lsa yo'q), qayta yuborilmaydi
  at('2026-12-17 08:16');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.equal(to(take(), ADMIN).filter((x) => /08:00 smenasi/.test(x.text)).length, 0);
});

test('ish tugashidan 10 daqiqa oldin eslatma va oddiy yakunlash', async () => {
  at('2026-12-17 16:50');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.match(lastText(take(), EMP_TG), /10 daqiqadan keyin ish tugaydi/);
  at('2026-12-17 17:01');
  await out(EMP_TG, NEAR);
  const c = take();
  const t = lastText(c, EMP_TG);
  assert.match(t, /ISH KUNI YAKUNLANDI/);
  assert.match(t, /8 soat 54 daqiqa/);
  assert.equal(to(c, EMP_TG).pop().reply_markup.keyboard[0][0].text, B.IN);
  assert.equal(to(c, ADMIN).length, 0);
});

test('bugun yana bosilsa — allaqachon yakunlangan', async () => {
  at('2026-12-17 17:30');
  await loc(EMP_TG, NEAR);
  assert.match(lastText(take(), EMP_TG), /allaqachon yakunlangan/);
});

test('rahbarga so\'rov → admin tasdiqlaydi → ertaga eslatma yo\'q', async () => {
  await text(EMP_TG, B.REQ);
  let c = take();
  assert.match(lastText(c, EMP_TG), /RAHBARGA SO'ROV/);
  await cb(EMP_TG, 'rq:k:sick');
  await cb(EMP_TG, 'rq:d:sick:2026-12-18');
  await text(EMP_TG, 'Isitmam baland, shifokorga boraman');
  c = take();
  assert.match(lastText(c, EMP_TG), /rahbarga yuborildi/);
  const adm = to(c, ADMIN).pop();
  assert.match(adm.text, /YANGI SO'ROV #1/);
  assert.match(adm.text, /Isitmam baland/);
  assert.equal(adm.reply_markup.inline_keyboard[0][0].callback_data, 'ad:rq:ok:1');

  await cb(ADMIN, 'ad:rq:ok:1');
  c = take();
  assert.match(lastText(c, EMP_TG), /TASDIQLANDI/);
  assert.equal(c.filter((x) => x.method === 'editMessageText' && /Tasdiqlandi/.test(x.text)).length, 2); // ikkala admin xabari
  await cb(ADMIN2, 'ad:rq:no:1'); // ikkinchi admin kech bosdi
  assert.equal(db.prepare('SELECT status FROM requests WHERE id = 1').get().status, 'approved');
  take();

  at('2026-12-18 07:00');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.equal(to(take(), EMP_TG).length, 0);
  at('2026-12-18 08:15');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.match(lastText(take(), ADMIN), /Uzrli: 1[\s\S]*Saidova Hilola<\/b> — 🤒 Kasal/);
});

test('erta ketish: tasdiq so\'raladi, adminga xabar', async () => {
  at('2026-12-21 07:59'); // Dushanba
  await loc(EMP_TG, NEAR);
  assert.match(lastText(take(), EMP_TG), /O'z vaqtida keldingiz/);
  at('2026-12-21 12:00');
  await out(EMP_TG, NEAR);
  let c = take();
  assert.match(lastText(c, EMP_TG), /Ish vaqti hali tugamagan/);
  await cb(EMP_TG, 'out:no');
  assert.match(lastText(take(), EMP_TG), /davom eting/);
  await out(EMP_TG, NEAR);
  take();
  await cb(EMP_TG, 'out:yes');
  c = take();
  assert.match(lastText(c, EMP_TG), /ISH KUNI YAKUNLANDI[\s\S]*5 soat erta ketdingiz/);
  assert.match(lastText(c, ADMIN), /Erta ketdi/);
});

test('xohlagan payt tugatish mumkin (2 daqiqadan keyin ham), ishda bo\'lmasa TUGATDIM ishga kiritmaydi', async () => {
  at('2026-12-21 13:00');
  await out(EMP_TG, NEAR); // yakunlangan kun, ochiq smena yo'q
  assert.match(lastText(take(), EMP_TG), /hozir ishda emassiz/);
  at('2026-12-26 09:00'); // Shanba — jadvalda yo'q, baribir kelishi mumkin
  await loc(EMP_TG, NEAR);
  assert.match(lastText(take(), EMP_TG), /ISHINGIZ BOSHLANDI/);
  at('2026-12-26 09:02');
  await out(EMP_TG, NEAR);
  assert.match(lastText(take(), EMP_TG), /ISH KUNI YAKUNLANDI/);
});

test('kech kelish (hisobotdan keyin) adminlarga alohida', async () => {
  at('2026-12-22 08:15');
  await runCron(env, Date.parse(env.FAKE_NOW));
  take();
  at('2026-12-22 08:42');
  await loc(EMP_TG, NEAR);
  const c = take();
  assert.match(lastText(c, ADMIN), /Kech keldi[\s\S]*42 daqiqa/);
});

test('«tugatdim» unutilsa 4 soatdan keyin yopiladi', async () => {
  at('2026-12-22 21:01');
  await runCron(env, Date.parse(env.FAKE_NOW));
  assert.match(lastText(take(), EMP_TG), /ISHNI TUGATDIM» bosilmadi/);
  assert.equal(db.prepare("SELECT missed_checkout FROM attendance WHERE work_date = '2026-12-22'").get().missed_checkout, 1);
  at('2026-12-23 07:58');
  await loc(EMP_TG, NEAR);
  assert.match(lastText(take(), EMP_TG), /ISHINGIZ BOSHLANDI/);
});

test('jonli lokatsiya ham qabul qilinadi; Mini App sahifasi ochiladi', async () => {
  at('2026-12-23 21:05'); // kechagi ochiq smena cron'da yopiladi
  await runCron(env, Date.parse(env.FAKE_NOW));
  take();
  at('2026-12-24 07:55');
  await msg(EMP_TG, { location: { ...NEAR, live_period: 900 } });
  assert.match(lastText(take(), EMP_TG), /ISHINGIZ BOSHLANDI/);
  const r = await worker.fetch(new Request('https://bot.test/app?a=in'), env);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /LocationManager/);
});

test('admin: yangi xodim qo\'shish (5 bosqich)', async () => {
  await text(ADMIN, B.A_ADD);
  await text(ADMIN, '+998 97 777 66 55');
  await text(ADMIN, 'Valiyev Alisher');
  await text(ADMIN, B.SKIP);
  await cb(ADMIN, 'ad:add:d:2');
  await cb(ADMIN, 'ad:add:s:5');
  const c = take();
  assert.match(c.map((x) => x.text).join('\n'), /Valiyev Alisher[\s\S]*EMP-0027[\s\S]*\+998 97 777 66 55/);
  const e = db.prepare("SELECT * FROM employees WHERE phone = '+998977776655'").get();
  assert.equal(e.department_id, 2);
  assert.equal(e.schedule_id, 5);
});

test('admin: bugungi holat, ro\'yxat, jadval qo\'shish', async () => {
  at('2026-12-23 09:00');
  await text(ADMIN, B.A_TODAY);
  let t = lastText(take(), ADMIN);
  assert.match(t, /BUGUNGI HOLAT/);
  assert.match(t, /Saidova Hilola/);
  await text(ADMIN, B.A_EMPS);
  t = take().pop();
  assert.match(t.text, /Jami: <b>27/);
  await cb(ADMIN, 'ad:el:n:0');
  assert.match(take().pop().text, /RAQAMI YO'QLAR/);
  await cb(ADMIN, 'ad:sch:new');
  await text(ADMIN, '20:00-08:00 Har kuni');
  assert.match(take().map((x) => x.text).join('\n'), /Tungi smena/);
});

test('Excel hisobot — haqiqiy .xlsx fayl', async () => {
  await cb(ADMIN, 'ad:xls:2026-12');
  const doc = take().find((x) => x.method === 'sendDocument');
  assert.ok(doc);
  assert.equal(doc.filename, 'PDP-davomat-2026-12.xlsx');
  assert.equal(doc.document[0], 0x50); // PK
  if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, doc.document);
});

test('takroriy update e\'tiborsiz qoldiriladi', async () => {
  const u = update({ message: { message_id: 1, date: nowSec(), chat: { id: EMP_TG, type: 'private' }, from: user(EMP_TG), text: B.HELP } });
  await post(u); await post(u);
  assert.equal(to(take(), EMP_TG).length, 1);
});

test('admin ham xodim bo\'lsa — rejim almashadi', async () => {
  db.prepare('UPDATE employees SET telegram_id = ? WHERE id = 1').run(ADMIN);
  await text(ADMIN, '/start');
  let c = take();
  assert.ok(to(c, ADMIN).pop().reply_markup.keyboard.flat().some((b) => b.text === B.A_EMPMODE));
  await text(ADMIN, B.A_EMPMODE);
  c = take();
  assert.equal(to(c, ADMIN).pop().reply_markup.keyboard[0][0].text, B.IN);
  await text(ADMIN, B.E_ADMMODE);
  assert.match(lastText(take(), ADMIN), /ADMIN PANELI/);
});

test('tungi smena: 02:00 dagi kelish kechagi smenaga tegishli', () => {
  const emp = { start_min: 20 * 60, end_min: 8 * 60, days: '1,2,3,4,5,6,7' };
  const sh = shiftForCheckin(emp, Date.parse(tash('2026-12-18 02:00')));
  assert.equal(sh.date, '2026-12-17');
  assert.equal(shiftOn(emp, '2026-12-17').endMs - shiftOn(emp, '2026-12-17').startMs, 12 * 3600_000);
});

test('yordamchi funksiyalar', () => {
  assert.equal(parseDaysSpec('Du-Ju'), '1,2,3,4,5');
  assert.equal(parseDaysSpec('du-sh'), '1,2,3,4,5,6');
  assert.equal(parseDaysSpec("Du,Cho,Ju"), '1,3,5');
  assert.equal(parseDaysSpec('Har kuni'), '1,2,3,4,5,6,7');
  assert.equal(daysLabel('1,2,3,4,5'), 'Du–Ju');
  assert.equal(daysLabel('1,3,5'), 'Du, Cho, Ju');
  assert.equal(normPhone('90 123 45 67'), '+998901234567');
  assert.equal(normPhone('+998 (90) 123-45-67'), '+998901234567');
  assert.equal(normPhone('12'), null);
});
