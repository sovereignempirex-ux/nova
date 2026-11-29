#!/usr/bin/env node
/**
 * Post-build step that runs only on Vercel (wired up in `vercel.json`).
 *
 * The HTML shell is renamed from `dist/index.html` to `dist/shell.html` so the
 * CDN can never answer `/` with a static document and skip server-side SEO
 * injection. Every HTML request therefore falls through to the Express
 * Function, which injects the title, canonical URL, hreflang alternates,
 * OpenGraph/Twitter card and JSON-LD exactly like the self-hosted server does.
 *
 * Local workflows are untouched: `npm run build` on its own still produces
 * `dist/index.html` for `npm start`, and `server/app.ts` looks for both names.
 */
import { access, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(projectRoot, 'dist', 'index.html');
const target = path.join(projectRoot, 'dist', 'shell.html');

try {
  await access(source);
} catch {
  console.error('[vercel] dist/index.html is missing — run `npm run build` first.');
  process.exit(1);
}

await rename(source, target);
console.log('[vercel] dist/index.html -> dist/shell.html (SSR HTML shell)');
