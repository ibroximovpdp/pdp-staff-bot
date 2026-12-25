// panel/index.html → src/panel.js (Worker ichiga satr sifatida joylanadi)
import { readFileSync, writeFileSync } from 'node:fs';
const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8');
writeFileSync(new URL('../src/panel.js', import.meta.url),
  `// AVTOMATIK YARATILADI: panel/index.html dan (npm run build). Qo'lda tahrirlamang.\nexport const PANEL_HTML = ${JSON.stringify(html)};\n`);
console.log(`panel.js: ${html.length} belgi`);
