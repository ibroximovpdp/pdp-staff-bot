import { all } from './util.js';
import { send } from './tg.js';

export const adminIds = async (env) => (await all(env, 'SELECT telegram_id FROM admins')).map((r) => r.telegram_id);

/** Barcha adminlarga yuboradi; yuborilgan xabarlar ro'yxatini qaytaradi. */
export async function notifyAdmins(env, text, markup) {
  const out = [];
  for (const id of await adminIds(env)) {
    const r = await send(env, id, text, markup);
    if (r.ok) out.push({ chat_id: id, message_id: r.result.message_id });
  }
  return out;
}
