// Jadval → aniq smenalar, xodim/davomat so'rovlari va hisobot matnlari.
import { all, one, iso, local, addDays, dowOf, localToMs, parseDays, hhmm, timeOf, ddmm, esc, fmtPhone, DAY_SHORT, DAY_LONG } from './util.js';

const MIN = 60_000;

export const EMP_SELECT = `SELECT e.*, s.name AS sch_name, s.start_min, s.end_min, s.days, d.name AS dept
  FROM employees e
  LEFT JOIN schedules s ON s.id = e.schedule_id AND s.active = 1
  LEFT JOIN departments d ON d.id = e.department_id`;

export const empByTelegram = (env, uid) => one(env, `${EMP_SELECT} WHERE e.telegram_id = ? AND e.active = 1`, uid);
export const empById = (env, id) => one(env, `${EMP_SELECT} WHERE e.id = ?`, id);
export const activeEmployees = (env) => all(env, `${EMP_SELECT} WHERE e.active = 1 ORDER BY e.full_name`);

export const REQUEST_KINDS = {
  sick:   { icon: '🤒', label: 'Kasalman, kela olmayman', short: 'Kasal', absence: true },
  family: { icon: '👨‍👩‍👧', label: 'Oilaviy sabab, kela olmayman', short: 'Oilaviy sabab', absence: true },
  late:   { icon: '⏰', label: 'Kechikib kelaman', short: 'Kechikadi' },
  early:  { icon: '🏃', label: 'Ertaroq ketishim kerak', short: 'Erta ketadi' },
  other:  { icon: '✍️', label: 'Boshqa sabab, kela olmayman', short: 'Boshqa sabab', absence: true },
};

/** Xodimning shu sanadagi smenasi (yoki null). end <= start bo'lsa smena ertasi kuni tugaydi. */
export function shiftOn(emp, date) {
  if (emp.start_min == null || !parseDays(emp.days).includes(dowOf(date))) return null;
  const startMs = localToMs(date, emp.start_min);
  let endMs = localToMs(date, emp.end_min);
  if (emp.end_min <= emp.start_min) endMs += 1440 * MIN;
  return { date, startMin: emp.start_min, endMin: emp.end_min, startMs, endMs };
}

/** «Ishga keldim» qaysi smenaga tegishli: boshlanishidan 3 soat oldindan tugashigacha. */
export function shiftForCheckin(emp, now) {
  const today = local(now).date;
  let best = null;
  for (const d of [addDays(today, -1), today, addDays(today, 1)]) {
    const sh = shiftOn(emp, d);
    if (sh && now >= sh.startMs - 180 * MIN && now <= sh.endMs && (!best || sh.startMs > best.startMs)) best = sh;
  }
  return best;
}

export const openAttendance = (env, empId) =>
  one(env, 'SELECT * FROM attendance WHERE employee_id = ? AND check_out_at IS NULL AND missed_checkout = 0 ORDER BY id DESC LIMIT 1', empId);

export const scheduleLabel = (emp) =>
  emp.start_min == null ? 'belgilanmagan' : `${hhmm(emp.start_min)} – ${hhmm(emp.end_min)}`;

export function dateLabel(date) {
  return `${ddmm(date)} (${DAY_LONG[dowOf(date)]})`;
}

/** Bir kun bo'yicha: smenasi bor xodimlar, davomat, tasdiqlangan so'rovlar. */
export async function dayData(env, date) {
  const [emps, atts, reqs] = await Promise.all([
    activeEmployees(env),
    all(env, 'SELECT * FROM attendance WHERE work_date = ?', date),
    all(env, "SELECT * FROM requests WHERE for_date = ? AND status = 'approved'", date),
  ]);
  const attBy = new Map(atts.map((a) => [a.employee_id, a]));
  const reqBy = new Map();
  for (const r of reqs) (reqBy.get(r.employee_id) || reqBy.set(r.employee_id, []).get(r.employee_id)).push(r);
  const entries = [];
  const offSchedule = [];
  for (const emp of emps) {
    const shift = shiftOn(emp, date);
    const att = attBy.get(emp.id) || null;
    const rq = reqBy.get(emp.id) || [];
    const absenceReq = rq.find((r) => REQUEST_KINDS[r.kind]?.absence) || null;
    const lateReq = rq.find((r) => r.kind === 'late') || null;
    const earlyReq = rq.find((r) => r.kind === 'early') || null;
    if (shift) entries.push({ emp, shift, att, absenceReq, lateReq, earlyReq });
    else if (att) offSchedule.push({ emp, att });
  }
  return { entries, offSchedule };
}

const nameLine = (i, emp) => `${i}. <b>${esc(emp.full_name)}</b>`;
const phoneLine = (emp) => `📞 ${fmtPhone(emp.phone)}${emp.telegram_id ? '' : ' · <i>botga ulanmagan</i>'}`;

function cameLine(i, e) {
  const late = e.att.late_min;
  const tag = late > 0
    ? `🟠 <b>${late} daq</b> kechikdi${e.lateReq ? ' (uzrli)' : ''}`
    : '🟢 o\'z vaqtida';
  const out = e.att.check_out_at ? ` → 🏁 ${timeOf(e.att.check_out_at)}` : '';
  return `${nameLine(i, e.emp)}\n    🕗 <b>${timeOf(e.att.check_in_at)}</b>${out} · ${tag}\n    ${phoneLine(e.emp)}`;
}

/** Bitta smena guruhi (bir xil boshlanish vaqti) hisoboti. */
export function groupBlock(list, nowMs, { header = true } = {}) {
  const s = list[0].shift;
  const started = nowMs >= s.startMs;
  const came = list.filter((e) => e.att).sort((a, b) => a.att.check_in_at.localeCompare(b.att.check_in_at));
  const excused = list.filter((e) => !e.att && e.absenceReq);
  const absent = list.filter((e) => !e.att && !e.absenceReq);
  const lines = [];
  if (header) lines.push(`🕗 <b>${hhmm(s.startMin)} smenasi</b> (${hhmm(s.startMin)}–${hhmm(s.endMin)}) · ${list.length} kishi`);
  lines.push('', `✅ <b>Keldi: ${came.length}</b> / ${list.length}`);
  came.forEach((e, i) => lines.push(cameLine(i + 1, e)));
  if (absent.length) {
    lines.push('', started ? `❌ <b>Kelmadi: ${absent.length}</b>` : `⏳ <b>Hali kelmagan: ${absent.length}</b>`);
    absent.forEach((e, i) => lines.push(`${nameLine(i + 1, e.emp)}\n    ${phoneLine(e.emp)}`));
  }
  if (excused.length) {
    lines.push('', `📝 <b>Uzrli: ${excused.length}</b>`);
    excused.forEach((e, i) => {
      const k = REQUEST_KINDS[e.absenceReq.kind];
      lines.push(`${nameLine(i + 1, e.emp)} — ${k.icon} ${k.short}\n    ${phoneLine(e.emp)}`);
    });
  }
  return lines.join('\n');
}

/** Smena boshlanib 15 daqiqa o'tgach adminlarga ketadigan hisobot. */
export function shiftReportText(list, date, nowMs) {
  const s = list[0].shift;
  const came = list.filter((e) => e.att).length;
  const late = list.filter((e) => e.att && e.att.late_min > 0).length;
  const absent = list.filter((e) => !e.att && !e.absenceReq).length;
  return [
    `📊 <b>HISOBOT · ${hhmm(s.startMin)} smenasi</b>`,
    `📅 ${dateLabel(date)} · holat ${hhmm(local(nowMs).min)} da`,
    `👥 ${list.length} kishi: ✅ ${came} keldi · 🟠 ${late} kechikdi · ❌ ${absent} kelmadi`,
    '━━━━━━━━━━━━━━━',
    groupBlock(list, nowMs, { header: false }).trimStart(),
  ].join('\n');
}

/** Butun kun bo'yicha to'liq holat (admin «📊 Bugungi holat»). */
export async function dayReportText(env, date, nowMs) {
  const { entries, offSchedule } = await dayData(env, date);
  const groups = new Map();
  for (const e of entries) (groups.get(e.shift.startMin) || groups.set(e.shift.startMin, []).get(e.shift.startMin)).push(e);
  const started = entries.filter((e) => nowMs >= e.shift.startMs);
  const came = entries.filter((e) => e.att).length;
  const late = entries.filter((e) => e.att && e.att.late_min > 0).length;
  const absent = started.filter((e) => !e.att && !e.absenceReq).length;
  const excused = entries.filter((e) => !e.att && e.absenceReq).length;
  const out = [
    `📊 <b>BUGUNGI HOLAT</b>`,
    `📅 ${dateLabel(date)} · ${hhmm(local(nowMs).min)}`,
    '',
    `👥 Bugun ishlashi kerak: <b>${entries.length}</b>`,
    `✅ Keldi: <b>${came}</b>   🟠 Kechikdi: <b>${late}</b>`,
    `❌ Kelmadi: <b>${absent}</b>   📝 Uzrli: <b>${excused}</b>`,
  ];
  if (!entries.length) out.push('', '<i>Bugun jadval bo\'yicha ishlaydigan xodim yo\'q.</i>');
  for (const start of [...groups.keys()].sort((a, b) => a - b)) {
    out.push('━━━━━━━━━━━━━━━', groupBlock(groups.get(start), nowMs));
  }
  if (offSchedule.length) {
    out.push('━━━━━━━━━━━━━━━', `🔹 <b>Jadvaldan tashqari keldi: ${offSchedule.length}</b>`);
    offSchedule.forEach(({ emp, att }, i) => out.push(
      `${nameLine(i + 1, emp)}\n    🕗 ${timeOf(att.check_in_at)}${att.check_out_at ? ` → 🏁 ${timeOf(att.check_out_at)}` : ''}\n    ${phoneLine(emp)}`));
  }
  const fromMs = localToMs(date, 0), toMs = localToMs(date, 1440);
  const sus = await all(env, `SELECT e.full_name, COUNT(*) AS n, GROUP_CONCAT(DISTINCT a.result) AS kinds
      FROM location_attempts a JOIN employees e ON e.id = a.employee_id
      WHERE a.at >= ? AND a.at < ? AND a.result NOT IN ('in','out')
      GROUP BY a.employee_id ORDER BY n DESC LIMIT 15`, iso(fromMs), iso(toMs));
  if (sus.length) {
    out.push('━━━━━━━━━━━━━━━', '⚠️ <b>Rad etilgan lokatsiya urinishlari</b>');
    sus.forEach((r) => out.push(`• ${esc(r.full_name)} — ${r.n} marta (${r.kinds.split(',').map((k) => REJECT_LABEL[k] || k).join(', ')})`));
  }
  return out.join('\n');
}

export const REJECT_LABEL = {
  outside: 'hududdan tashqarida', forwarded: 'forward qilingan', stale: 'eski lokatsiya',
  manual: '📎 orqali qo\'lda yuborilgan', invalid: 'buzilgan ma\'lumot', inaccurate: 'GPS aniqligi past', venue: 'manzil tanlangan',
};

export const weekdayShort = (date) => DAY_SHORT[dowOf(date)];
