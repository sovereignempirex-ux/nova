import { createApp } from './server/app.ts';
import type { DevIntegration } from './server/app.ts';
import { runSeoAuditAndAutomation } from './server/seo/seoEngine.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

async function createDevIntegration(): Promise<DevIntegration> {
  // The dynamic import is intentionally kept in this long-running entrypoint
  // (and out of `server/app.ts`) so the Vercel Function never bundles Vite.
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'custom',
  });
  return {
    middlewares: vite.middlewares as unknown as DevIntegration['middlewares'],
    transformIndexHtml: (url, html) => vite.transformIndexHtml(url, html),
    fixStacktrace: (err) => vite.ssrFixStacktrace(err),
  };
}

async function startServer() {
  const dev = isProd ? undefined : await createDevIntegration();
  const app = await createApp({ dev });

  // Periodic background SEO verification job (every 6 hours locally).
  // Only runs in the long-lived Node process; on Vercel the same job is
  // scheduled daily by the `crons` entry in `vercel.json` (Hobby plans allow
  // at most one run per day).
  const sixHoursMs = 6 * 60 * 60 * 1000;
  const timer = setInterval(() => {
    try {
      runSeoAuditAndAutomation();
    } catch {
      // Never crash server loop on background check
    }
  }, sixHoursMs);
  timer.unref();

  app.listen(PORT, HOST, () => {
    console.log(`NOVA server running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NOVA server:', err);
  process.exit(1);
});
