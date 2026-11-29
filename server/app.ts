import express from 'express';
import type { RequestHandler } from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chatRouter } from './routes/chat.ts';
import { imagesRouter } from './routes/images.ts';
import { searchRouter } from './routes/search.ts';
import { downloaderRouter } from './routes/downloader.ts';
import { animeRouter } from './routes/anime.ts';
import { supabaseRouter } from './routes/supabase.ts';
import { gatewayPublicRouter } from './routes/gatewayPublic.ts';
import { adminGatewayRouter } from './routes/adminGateway.ts';
import { seoPublicRouter } from './routes/seoPublic.ts';
import { adminSeoRouter } from './routes/adminSeo.ts';
import {
  generateRobotsTxt,
  generateSitemapIndexXml,
  generateSubSitemapXml,
} from './seo/sitemapGenerator.ts';
import { findActiveRedirect, runSeoAuditAndAutomation } from './seo/seoEngine.ts';
import { injectSeoIntoHtml } from './seo/ssrMeta.ts';
import { NOVA_VIDEO_CSP_HEADER } from '../shared/videoSource.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const SITE_ORIGIN = (process.env.APP_URL || 'https://nova.vanitasbot.my.id').replace(/\/+$/, '');

/**
 * Dev-only Vite integration, supplied by `server.ts`.
 *
 * It lives behind this interface (instead of a literal `import('vite')` in
 * this module) so the Vercel Function bundler never traces Vite into the
 * serverless bundle — the function only ever serves the built `dist/` shell.
 */
export interface DevIntegration {
  middlewares: RequestHandler;
  transformIndexHtml: (url: string, html: string) => Promise<string>;
  fixStacktrace: (err: Error) => void;
}

export interface CreateAppOptions {
  dev?: DevIntegration;
}

/**
 * Locate the Vite-built HTML shell.
 *
 * The shell is published as `dist/shell.html` on Vercel (renamed after the
 * build so the CDN cannot serve it for `/` and skip SSR meta injection) and
 * as `dist/index.html` for a long-running Node process. The path also differs
 * between a project-root process and a bundled Function, so every plausible
 * candidate is probed instead of assuming one layout.
 */
async function readHtmlShell(): Promise<string | null> {
  const names = ['shell.html', 'index.html'];
  const roots = [
    path.resolve(PROJECT_ROOT, 'dist'),
    path.resolve(__dirname, 'dist'),
    path.resolve(__dirname, '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  for (const root of roots) {
    for (const name of names) {
      try {
        return await fs.readFile(path.resolve(root, name), 'utf-8');
      } catch {
        // Try the next candidate.
      }
    }
  }
  return null;
}

/**
 * Build the NOVA Express application without binding a port.
 *
 * Shared by the standalone Node entrypoint (`server.ts`) and the Vercel
 * Function entrypoint (`api/index.ts`), so both run identical routing,
 * security headers, and SEO behaviour.
 */
export async function createApp(options: CreateAppOptions = {}): Promise<express.Express> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '15mb' }));

  // Baseline security headers (preserve iframe embedding for preview & official video embeds)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Health probe
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'nova', timestamp: new Date().toISOString() });
  });

  /**
   * Scheduled SEO audit trigger.
   *
   * Called by the Vercel Cron defined in `vercel.json` (and usable by any
   * external scheduler). It is locked to `CRON_SECRET` so the job cannot be
   * fired by third parties; without that variable configured the endpoint
   * always answers 401.
   */
  app.get('/api/internal/seo-cron', (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      // Schedule stays idle until CRON_SECRET is configured. Answer 200 so
      // Vercel Cron does not report a failure for a deliberately disabled job.
      res.status(200).json({ ok: true, skipped: 'CRON_SECRET is not configured' });
      return;
    }
    const authorization = req.headers.authorization ?? '';
    if (authorization !== `Bearer ${secret}`) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    try {
      const report = runSeoAuditAndAutomation();
      res.status(200).json({ ok: true, report });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  // Dynamic SEO crawl artifacts (always ahead of static/vite middleware)
  app.get('/robots.txt', (_req, res) => {
    res.status(200).type('text/plain; charset=utf-8').send(generateRobotsTxt());
  });

  app.get('/sitemap.xml', (_req, res) => {
    res.status(200).type('application/xml; charset=utf-8').send(generateSitemapIndexXml());
  });

  app.get('/sitemaps/:kind.xml', (req, res) => {
    const kind = req.params.kind;
    if (kind !== 'core' && kind !== 'tools' && kind !== 'models' && kind !== 'guides' && kind !== 'intl') {
      res.status(404).type('text/plain').send('Sitemap segment not found');
      return;
    }
    res.status(200).type('application/xml; charset=utf-8').send(generateSubSitemapXml(kind));
  });

  // Active SEO redirect middleware for moved/removed pages
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) {
      next();
      return;
    }
    const rule = findActiveRedirect(req.path);
    if (rule) {
      res.redirect(rule.statusCode, rule.targetPath);
      return;
    }
    next();
  });

  // Core NOVA API modules (routed through API Gateway)
  app.use('/api/chat', chatRouter);
  app.use('/api/images', imagesRouter);
  app.use('/api/search', searchRouter);
  app.use('/api/downloader', downloaderRouter);
  app.use('/api/anime', animeRouter);
  app.use('/api/supabase', supabaseRouter);

  // Centralized Gateway & Admin Routes
  app.use('/api/gateway', gatewayPublicRouter);
  app.use('/api/admin/gateway', adminGatewayRouter);

  // SEO Engine Public & Admin Routes
  app.use('/api/seo', seoPublicRouter);
  app.use('/api/admin/seo', adminSeoRouter);

  if (options.dev) {
    // Development: Vite middleware + on-the-fly index.html transform.
    const dev = options.dev;
    app.use(dev.middlewares);

    app.get(/.*/, async (req, res, next) => {
      try {
        const url = req.originalUrl;
        const templatePath = path.resolve(PROJECT_ROOT, 'index.html');
        let html = await fs.readFile(templatePath, 'utf-8');
        html = await dev.transformIndexHtml(url, html);
        html = injectSeoIntoHtml(html, url, SITE_ORIGIN);
        res.status(200).set({
          'Content-Type': 'text/html',
          'Content-Security-Policy': NOVA_VIDEO_CSP_HEADER,
        }).end(html);
      } catch (err) {
        dev.fixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    // Production (long-running Node or Vercel Function): serve the built
    // bundle, then fall back to SSR meta injection for every HTML route.
    const distDir = path.resolve(PROJECT_ROOT, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get(/.*/, async (req, res) => {
      const rawHtml = await readHtmlShell();
      if (!rawHtml) {
        res
          .status(500)
          .type('text/plain; charset=utf-8')
          .send('Production bundle not found. Run npm run build first.');
        return;
      }
      const html = injectSeoIntoHtml(rawHtml, req.originalUrl, SITE_ORIGIN);
      res.status(200).set({ 'Content-Security-Policy': NOVA_VIDEO_CSP_HEADER }).type('html').send(html);
    });
  }

  return app;
}
