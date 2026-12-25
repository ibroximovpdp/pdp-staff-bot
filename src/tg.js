// Telegram Bot API: yupqa o'ram. Xatoda istisno tashlamaydi — natijani qaytaradi (ok:false).

const base = (env) => `${env.TG_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}`;

export async function tg(env, method, payload) {
  try {
    const r = await fetch(`${base(env)}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
    if (!j.ok && !/message is not modified/.test(j.description || '')) console.log(`tg ${method} failed: ${j.description}`);
    return j;
  } catch (e) {
    console.log(`tg ${method} error: ${e.message}`);
    return { ok: false, description: e.message };
  }
}

export const send = (env, chatId, text, markup, extra = {}) =>
  tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}), ...extra });

export const edit = (env, chatId, messageId, text, markup) =>
  tg(env, 'editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}) });

export const answer = (env, callbackId, text, alert = false) =>
  tg(env, 'answerCallbackQuery', { callback_query_id: callbackId, ...(text ? { text, show_alert: alert } : {}) });

export async function sendDocument(env, chatId, bytes, filename, caption) {
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  fd.append('caption', caption);
  fd.append('parse_mode', 'HTML');
  fd.append('document', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
  try {
    const r = await fetch(`${base(env)}/sendDocument`, { method: 'POST', body: fd });
    return await r.json();
  } catch (e) {
    return { ok: false, description: e.message };
  }
}

/** Inline tugmalar: [[['Matn','data'], ...], ...] */
export const inline = (rows) => ({ inline_keyboard: rows.map((r) => r.map(([text, data]) => ({ text, callback_data: data }))) });
