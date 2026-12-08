import { readFile } from 'node:fs/promises';
export async function load(url, ctx, next) {
  if (url.endsWith('.html')) {
    const src = await readFile(new URL(url), 'utf8');
    return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(src) };
  }
  return next(url, ctx);
}
