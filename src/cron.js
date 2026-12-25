// Har daqiqada: eslatmalar, smena hisoboti (boshlanishdan 15 daqiqa keyin), unutilgan «tugatdim»larni yopish.
import { all, run, iso, local, addDays, hhmm, ddmm, esc, shortName, getSettings, localToMs } from './util.js';
import { send } from './tg.js';
import { LINE, employeeKb } from './ui.js';
import { activeEmployees, shiftOn, dayData, shiftReportText, REQUEST_KINDS } from './shifts.js';
import { adminIds } from './notify.js';

const MIN = 60_000;
const MAX_SENDS = 40;            // bepul tarifda bitta ishga tushishda 50 ta tashqi so'rov chegarasi
const MISSED_CHECKOUT_AFTER = 4 * 60 * MIN;

export async function runCron(env, now) {
  const budget = { left: MAX_SENDS };
  const out = async (chat, text, markup) => {
    if (budget.left <= 0) return false;
    budget.left--;
    await send(env, chat, text, markup);
    return true;
  };
  const settings = await getSettings(env);
  const today = local(now).date;
  const dates = [addDays(today, -1), today, addDays(today, 1)];

  const [emps, atts, reqs, sentRows, reportRows, admins] = await Promise.all([
    activeEmployees(env),
    all(env, 'SELECT * FROM attendance WHERE work_date >= ?', dates[0]),
    all(env, "SELECT employee_id, for_date, kind FROM requests WHERE status = 'approved' AND for_date >= ?", dates[0]),
    all(env, 'SELECT employee_id, work_date, kind FROM notifications WHERE work_date >= ?', dates[0]),
    all(env, 'SELECT work_date, start_min FROM reports WHERE work_date >= ?', dates[0]),
    adminIds(env),
  ]);
  const attBy = new Map(atts.map((a) => [`${a.employee_id}|${a.work_date}`, a]));
  const absent = new Set(reqs.filter((r) => REQUEST_KINDS[r.kind]?.absence).map((r) => `${r.employee_id}|${r.for_date}`));
  const sent = new Set(sentRows.map((r) => `${r.employee_id}|${r.work_date}|${r.kind}`));
  const reported = new Set(reportRows.map((r) => `${r.work_date}|${r.start_min}`));

  const mark = (empId, date, kind) => run(env, 'INSERT OR IGNORE INTO notifications (employee_id, work_date, kind, sent_at) VALUES (?,?,?,?)', empId, date, kind, iso(now));
  const reportsDue = new Map();

  for (const emp of emps) {
    for (const d of dates) {
      const sh = shiftOn(emp, d);
      if (!sh) continue;
      const key = `${emp.id}|${d}`;
      const att = attBy.get(key);
      const excused = absent.has(key);
      const name = esc(shortName(emp.full_name));
      const t = now;

      // hisobot: smena boshlanib reportDelay daqiqa o'tgach (25 daqiqalik oyna — cron o'tkazib yuborsa ham ketadi)
      const repAt = sh.startMs + settings.reportDelay * MIN;
      if (t >= repAt && t < repAt + 25 * MIN && !reported.has(`${d}|${sh.startMin}`)) reportsDue.set(`${d}|${sh.startMin}`, { d, start: sh.startMin });

      if (!emp.telegram_id) continue;
      const due = (kind, from, to) => t >= from && t < to && !sent.has(`${key}|${kind}`);

      if (!att && !excused && due('pre60', sh.startMs - 60 * MIN, sh.startMs - 30 * MIN)) {
        if (await out(emp.telegram_id, [
          `⏰ <b>${name}, 1 soatdan keyin ishingiz boshlanadi!</b>`,
          '',
          `🗓 Ish vaqti: <b>${hhmm(sh.startMin)} – ${hhmm(sh.endMin)}</b>`,
          '',
          'Yo\'lda ehtiyot bo\'ling 🚶‍♀️',
          '<i>Kela olmasangiz — 📝 Rahbarga so\'rov yuboring.</i>',
        ].join('\n'), employeeKb(false, admins.includes(emp.telegram_id)))) await mark(emp.id, d, 'pre60');
      }
      if (!att && !excused && due('pre10', sh.startMs - 10 * MIN, sh.startMs)) {
        if (await out(emp.telegram_id, [
          `🔔 <b>10 daqiqadan keyin ish boshlanadi!</b>`,
          '',
          `PDP ga yetib kelgach, pastdagi katta <b>📍 ISHGA KELDIM</b> tugmasini bosishni unutmang 👇`,
        ].join('\n'), employeeKb(false, admins.includes(emp.telegram_id)))) await mark(emp.id, d, 'pre10');
      }
      if (!att && !excused && due('late15', sh.startMs + 15 * MIN, sh.startMs + 60 * MIN)) {
        if (await out(emp.telegram_id, [
          `❗️ <b>${name}, ish ${hhmm(sh.startMin)} da boshlangan</b>`,
          '',
          'Siz hali <b>📍 ISHGA KELDIM</b> tugmasini bosmadingiz.',
          'Agar ishda bo\'lsangiz — hoziroq bosing 👇',
        ].join('\n'), employeeKb(false, admins.includes(emp.telegram_id)))) await mark(emp.id, d, 'late15');
      }
      if (att && !att.check_out_at && !att.missed_checkout && due('end10', sh.endMs - 10 * MIN, sh.endMs)) {
        if (await out(emp.telegram_id, [
          `🏁 <b>10 daqiqadan keyin ish tugaydi</b>`,
          '',
          `Ketishdan oldin, PDP hududida turib <b>🏁 ISHNI TUGATDIM</b> tugmasini bosishni unutmang 👇`,
        ].join('\n'), employeeKb(true, admins.includes(emp.telegram_id)))) await mark(emp.id, d, 'end10');
      }
    }
  }

  // Smena hisobotlari adminlarga
  for (const { d, start } of reportsDue.values()) {
    if (budget.left < admins.length) break;
    const { entries } = await dayData(env, d);
    const list = entries.filter((e) => e.shift.startMin === start);
    if (!list.length) continue;
    await run(env, 'INSERT OR IGNORE INTO reports (work_date, start_min, sent_at) VALUES (?,?,?)', d, start, iso(now));
    const text = shiftReportText(list, d, now);
    for (const a of admins) await out(a, text);
  }

  // «Ishni tugatdim» bosilmagan smenalarni yopish (smena tugagach 4 soat)
  const open = await all(env, 'SELECT * FROM attendance WHERE check_out_at IS NULL AND missed_checkout = 0');
  for (const a of open) {
    let end;
    if (a.sched_end_min != null) {
      end = localToMs(a.work_date, a.sched_end_min);
      if (a.sched_end_min <= a.sched_start_min) end += 1440 * MIN;
    } else {
      end = Date.parse(a.check_in_at) + 12 * 60 * MIN; // jadvalsiz: 12 soat
    }
    if (now > end + MISSED_CHECKOUT_AFTER) {
      await run(env, 'UPDATE attendance SET missed_checkout = 1 WHERE id = ? AND check_out_at IS NULL', a.id);
      const emp = emps.find((e) => e.id === a.employee_id);
      if (emp?.telegram_id) {
        await out(emp.telegram_id, [
          `❔ <b>${ddmm(a.work_date)} — «ISHNI TUGATDIM» bosilmadi</b>`,
          LINE,
          'Ketish vaqtingiz qayd etilmadi — bu hisobotda ko\'rinadi.',
          'Keyingi safar ish tugaganda 🏁 tugmani bosishni unutmang 🙏',
        ].join('\n'), employeeKb(false, admins.includes(emp.telegram_id)));
      }
    }
  }

  // Tozalash: eski Telegram update ID'lari va sessiyalar
  if (local(now).min === 3 * 60) {
    await run(env, 'DELETE FROM updates_seen WHERE at < ?', iso(now - 2 * 1440 * MIN));
    await run(env, 'DELETE FROM sessions WHERE updated_at < ?', iso(now - 1440 * MIN));
    await run(env, 'DELETE FROM web_logins WHERE created_at < ?', iso(now - 1440 * MIN));
    await run(env, 'DELETE FROM web_sessions WHERE expires_at < ?', iso(now));
  }
}
