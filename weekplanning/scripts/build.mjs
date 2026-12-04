// Zet de bestanden uit public/ als tekst in src/generated/assets.js, zodat de
// Worker ze zelf serveert (geen aparte asset-upload nodig). Draait automatisch
// bij `wrangler dev` en `wrangler deploy` (zie build.command in wrangler.jsonc).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/logic.js': ['logic.js', 'text/javascript; charset=utf-8'],
};
const out = {};
for (const [path, [file, type]] of Object.entries(files)) {
  out[path] = { type, body: readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8') };
}
mkdirSync(new URL('../src/generated/', import.meta.url), { recursive: true });
writeFileSync(new URL('../src/generated/assets.js', import.meta.url),
  '// Gegenereerd door scripts/build.mjs, niet met de hand aanpassen.\nexport default ' + JSON.stringify(out) + ';\n');
