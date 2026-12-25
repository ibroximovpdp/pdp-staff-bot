// Telegram Mini App: katta tugma bosilganda ochiladi, joylashuvni telefonning o'zidan oladi
// (Telegram LocationManager; bo'lmasa brauzer geolokatsiyasi) va bot'ga sendData orqali yuboradi.
// Xaritadan nuqta tanlash imkoniyati yo'q.

export const APP_HTML = `<!doctype html>
<html lang="uz"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>PDP Staff</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
  :root { --bg: var(--tg-theme-bg-color, #fff); --fg: var(--tg-theme-text-color, #111); --muted: var(--tg-theme-hint-color, #888);
          --btn: var(--tg-theme-button-color, #2ea44f); --btnfg: var(--tg-theme-button-text-color, #fff); }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg);
               font: 16px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  main { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
         padding: 32px 24px; text-align: center; gap: 14px; }
  .icon { width: 112px; height: 112px; border-radius: 50%; display: grid; place-items: center; font-size: 52px;
          background: color-mix(in srgb, var(--btn) 14%, transparent); }
  .pulse { animation: pulse 1.4s ease-in-out infinite; }
  @keyframes pulse { 0%,100% { transform: scale(1); opacity: 1 } 50% { transform: scale(.92); opacity: .7 } }
  h1 { font-size: 22px; margin: 6px 0 0; }
  p { margin: 0; color: var(--muted); max-width: 320px; }
  button { margin-top: 10px; border: 0; border-radius: 12px; padding: 14px 22px; font-size: 16px; font-weight: 600;
           background: var(--btn); color: var(--btnfg); width: 100%; max-width: 320px; }
  .hidden { display: none; }
</style>
</head><body>
<main>
  <div id="icon" class="icon pulse">📍</div>
  <h1 id="title">Joylashuv aniqlanmoqda…</h1>
  <p id="text">Bir necha soniya kuting. Telefon joylashuvni so'rasa — «Ruxsat berish» ni bosing.</p>
  <button id="retry" class="hidden">🔄 Qayta urinish</button>
  <button id="settings" class="hidden">⚙️ Ruxsat berish (sozlamalar)</button>
</main>
<script>
  const tg = window.Telegram && window.Telegram.WebApp;
  const $ = (id) => document.getElementById(id);
  const action = new URLSearchParams(location.search).get('a') === 'out' ? 'out' : 'in';
  function show(icon, title, text, opts = {}) {
    $('icon').textContent = icon; $('icon').classList.toggle('pulse', !!opts.pulse);
    $('title').textContent = title; $('text').textContent = text;
    $('retry').classList.toggle('hidden', !opts.retry); $('settings').classList.toggle('hidden', !opts.settings);
  }
  function sendResult(lat, lon, acc, src) {
    show('✅', 'Joylashuv olindi', 'Bot tekshirmoqda — natija chatda chiqadi.');
    try { tg.HapticFeedback && tg.HapticFeedback.notificationOccurred('success'); } catch (e) {}
    const payload = JSON.stringify({ v: 1, a: action, lat, lon, acc: acc == null ? null : Math.round(acc), src });
    setTimeout(() => tg.sendData(payload), 350);
  }
  function denied(canSettings) {
    show('🚫', 'Joylashuvga ruxsat berilmagan', 'Davomat uchun Telegram\\'ga joylashuvdan foydalanishga ruxsat bering, so\\'ng qayta urining.', { retry: true, settings: canSettings });
  }
  function browserGeo() {
    if (!navigator.geolocation) return show('⚠️', 'Joylashuv aniqlanmadi', 'Telegram ilovangizni yangilang yoki telefondan oching.', { retry: true });
    navigator.geolocation.getCurrentPosition(
      (p) => sendResult(p.coords.latitude, p.coords.longitude, p.coords.accuracy, 'browser'),
      (e) => e.code === 1 ? denied(false) : show('📡', 'Joylashuv aniqlanmadi', 'GPS ni yoqing, ochiqroq joyga chiqing va qayta urining.', { retry: true }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  function start() {
    show('📍', 'Joylashuv aniqlanmoqda…', 'Bir necha soniya kuting.', { pulse: true });
    const lm = tg && tg.isVersionAtLeast && tg.isVersionAtLeast('8.0') ? tg.LocationManager : null;
    if (!lm) return browserGeo();
    const go = () => {
      if (!lm.isLocationAvailable) return show('📡', 'Joylashuv mavjud emas', 'Telefoningizda joylashuv (GPS) yoqilganini tekshiring va qayta urining.', { retry: true });
      if (lm.isAccessRequested && !lm.isAccessGranted) return denied(true);
      lm.getLocation((d) => {
        if (!d) return denied(true);
        sendResult(d.latitude, d.longitude, d.horizontal_accuracy, 'tg');
      });
    };
    lm.isInited ? go() : lm.init(go);
  }
  $('retry').onclick = start;
  $('settings').onclick = () => { try { tg.LocationManager.openSettings(); } catch (e) {} };
  if (tg) { tg.ready(); tg.expand(); }
  if (!tg || tg.platform === 'unknown') show('📱', 'Telegram orqali oching', 'Bu sahifa faqat PDP Staff boti ichida ishlaydi.');
  else start();
</script>
</body></html>`;
