import { tg } from './tg.js';
// Tugmalar va doimiy klaviaturalar.

export const B = {
  // xodim
  IN: '📍  ISHGA KELDIM',
  OUT: '🏁  ISHNI TUGATDIM',
  REQ: "📝 Rahbarga so'rov",
  MYSCH: '📅 Mening jadvalim',
  MYATT: '📊 Mening davomatim',
  HELP: '❓ Yordam',
  CANCEL: '❌ Bekor qilish',
  PHONE: '📱 Telefon raqamimni yuborish',
  // admin
  A_TODAY: '📊 Bugungi holat',
  A_REQS: "📝 So'rovlar",
  A_EMPS: '👥 Xodimlar',
  A_ADD: "➕ Xodim qo'shish",
  A_SCH: '🗓 Jadvallar',
  A_XLS: '📥 Excel hisobot',
  A_SET: '⚙️ Sozlamalar',
  A_PANEL: '🖥 Web panel',
  A_EMPMODE: '👤 Xodim rejimi',
  E_ADMMODE: '🛠 Admin rejimi',
  SKIP: "⏭ O'tkazib yuborish",
  SEND_LOC: '📍 Joriy joylashuvni yuborish',
};

let APP_URL = '';
/** Har so'rov boshida chaqiriladi: Mini App manzili (APP_URL) env'dan olinadi. */
export function configure(env) { APP_URL = env.APP_URL || ''; }
/** Web panelni Telegram ichida ochadigan inline tugma (inline/menyu tugmasi initData beradi — avtomatik kirish). */
/** Chat menyusidagi «Panel» tugmasi: faqat admin rejimida; xodimlarda oddiy menyu. */
export const setPanelMenu = (env, chatId, on) => tg(env, 'setChatMenuButton', {
  chat_id: chatId,
  menu_button: on && APP_URL ? { type: 'web_app', text: 'Panel', web_app: { url: `${APP_URL}/` } } : { type: 'default' },
}).catch(() => {});
export const panelButton = (browserKey) => ({ inline_keyboard: [
  [{ text: '🖥 Panelni ochish', web_app: { url: `${APP_URL}/` } }],
  ...(browserKey ? [[{ text: '💻 Kompyuter brauzerida ochish', url: `${APP_URL}/?k=${browserKey}` }]] : []),
] });

/** Xodimning asosiy klaviaturasi: katta tugma Mini App'ni ochadi (joylashuvni telefondan oladi), holatga qarab almashadi. */
export function employeeKb(isOpen, isAdmin = false) {
  const loc = (a) => (APP_URL ? { web_app: { url: `${APP_URL}/app?a=${a}` } } : { request_location: true });
  const main = isOpen
    ? { text: B.OUT, ...loc('out'), style: 'danger' }
    : { text: B.IN, ...loc('in'), style: 'success' };
  const rows = [[main], [{ text: B.REQ }, { text: B.MYSCH }], [{ text: B.MYATT }, { text: B.HELP }]];
  if (isAdmin) rows.push([{ text: B.E_ADMMODE }]);
  return {
    keyboard: rows,
    resize_keyboard: false, // katta tugmalar
    is_persistent: true,
    input_field_placeholder: isOpen ? 'Ish tugaganda 🏁 tugmasini bosing' : 'Ishga kelganda 📍 tugmasini bosing',
  };
}

export const phoneKb = () => ({
  keyboard: [[{ text: B.PHONE, request_contact: true, style: 'primary' }]],
  resize_keyboard: false,
  is_persistent: true,
  input_field_placeholder: 'Pastdagi tugmani bosing 👇',
});

export const cancelKb = (extra = []) => ({
  keyboard: [...extra.map((t) => [{ text: t }]), [{ text: B.CANCEL }]],
  resize_keyboard: true,
  is_persistent: true,
});

export const removeKb = () => ({ remove_keyboard: true });

export function adminKb(isAlsoEmployee) {
  const rows = [
    [{ text: B.A_TODAY }, { text: B.A_REQS }],
    [{ text: B.A_EMPS }, { text: B.A_ADD }],
    [{ text: B.A_SCH }, { text: B.A_XLS }],
    [{ text: B.A_SET }, { text: B.A_PANEL }],
  ];
  if (isAlsoEmployee) rows[3].push({ text: B.A_EMPMODE });
  return { keyboard: rows, resize_keyboard: true, is_persistent: true, input_field_placeholder: 'Admin paneli' };
}

export const locationKb = () => ({
  keyboard: [[{ text: B.SEND_LOC, request_location: true }], [{ text: B.CANCEL }]],
  resize_keyboard: true,
});

export const LINE = '━━━━━━━━━━━━━━━';
