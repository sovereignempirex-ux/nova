import { getLanguageMeta } from '../../shared/languages.ts';
import { getHreflangAlternates, getSeoPageByPath } from './seoEngine.ts';
import { buildStructuredDataForPage } from './seoAudit.ts';

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeJsonLd(data: unknown): string {
  // Prevent closing script tag injection
  return JSON.stringify(data, null, 2).replace(/<\//g, '<\\/');
}

/**
 * Absolute social-share image for a page.
 * Pages may define their own `ogImage`; otherwise NOVA falls back to the
 * branded 1376x768 asset served from the site root.
 */
function resolveOgImage(page: { ogImage?: string } | undefined, siteOrigin: string): string {
  const raw = page?.ogImage?.trim();
  if (raw) {
    if (/^https?:\/\//i.test(raw)) return raw;
    return `${siteOrigin.replace(/\/+$/, '')}${raw.startsWith('/') ? '' : '/'}${raw}`;
  }
  return `${siteOrigin.replace(/\/+$/, '')}/og-image.jpg`;
}

/**
 * Insert or replace a `<meta>` tag identified by attribute + key.
 * Appends before `</head>` when the tag does not exist yet, so pages whose
 * source template omits a field still emit a complete social card.
 */
function upsertMeta(html: string, attr: 'name' | 'property', key: string, value: string): string {
  const tag = `<meta ${attr}="${key}" content="${escapeHtmlAttr(value)}" />`;
  const pattern = new RegExp(`<meta\\s+${attr}="${key.replace(/[:]/g, '\\:')}"[^>]*>`, 'i');
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace('</head>', `  ${tag}\n  </head>`);
}

export function injectSeoIntoHtml(html: string, requestPath: string, siteOrigin: string): string {
  const cleanPath = requestPath.split('?')[0].replace(/\/+$/, '') || '/';
  const cleanOrigin = siteOrigin.replace(/\/+$/, '');

  // Admin & internal control consoles must always be noindex
  if (cleanPath === '/admin' || cleanPath === '/seo-admin') {
    const adminMeta = `<meta name="robots" content="noindex,nofollow" />`;
    return html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>NOVA Admin Console</title>`)
      .replace('</head>', `  ${adminMeta}\n  </head>`);
  }

  const page = getSeoPageByPath(cleanPath);

  if (!page) {
    // Episode watch pages are thin utility routes: give them a truthful
    // title but keep them out of the search index.
    const watchMatch = cleanPath.match(/^\/anime\/(\d+)\/watch\/(\d+)$/);
    if (watchMatch) {
      const animeId = watchMatch[1];
      const episode = watchMatch[2];
      const canonical = `${cleanOrigin}${cleanPath}`;
      const title = `Watch Episode ${episode} — Anime #${animeId} | NOVA`;
      const desc = `Stream episode ${episode} inside NOVA with resumable progress, subtitles, and one-tap next-episode navigation.`;

      let out = html
        .replace(/<html[^>]*>/i, '<html lang="en" dir="ltr" class="dark">')
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(title)}</title>`)
        .replace(
          /<meta\s+name="description"[^>]*>/i,
          `<meta name="description" content="${escapeHtmlAttr(desc)}" />`
        )
        .replace(
          /<link\s+rel="canonical"[^>]*>/i,
          `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`
        )
        .replace(
          /<meta\s+property="og:url"[^>]*>/i,
          `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`
        );

      if (!/<meta\s+name="robots"/i.test(out)) {
        out = out.replace('</head>', `  <meta name="robots" content="noindex,nofollow" />\n  </head>`);
      }
      return out;
    }

    // Handle dynamic /anime/:id cleanly with canonical & basic metadata
    if (cleanPath.startsWith('/anime/')) {
      const animeId = cleanPath.replace('/anime/', '');
      const canonical = `${cleanOrigin}${cleanPath}`;
      const title = `Anime Details #${animeId} | NOVA Anime Hub`;
      const desc = `Explore live AniList synopsis, episodes, score, studio, and trailer metadata for Anime #${animeId} on NOVA.`;
      const sd = buildStructuredDataForPage(
        {
          pageType: 'anime',
          title,
          description: desc,
          canonicalUrl: canonical,
          path: cleanPath,
          lang: 'en',
        },
        cleanOrigin
      );

      let out = html
        .replace(/<html[^>]*>/i, '<html lang="en" dir="ltr" class="dark">')
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(title)}</title>`)
        .replace(
          /<meta\s+name="description"[^>]*>/i,
          `<meta name="description" content="${escapeHtmlAttr(desc)}" />`
        )
        .replace(
          /<link\s+rel="canonical"[^>]*>/i,
          `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`
        )
        .replace(
          /<meta\s+property="og:url"[^>]*>/i,
          `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`
        )
        .replace(
          /<meta\s+property="og:title"[^>]*>/i,
          `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
        )
        .replace(
          /<meta\s+property="og:description"[^>]*>/i,
          `<meta property="og:description" content="${escapeHtmlAttr(desc)}" />`
        )
        .replace(
          /<meta\s+name="twitter:title"[^>]*>/i,
          `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`
        )
        .replace(
          /<meta\s+name="twitter:description"[^>]*>/i,
          `<meta name="twitter:description" content="${escapeHtmlAttr(desc)}" />`
        )
        .replace(
          /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
          `<script type="application/ld+json">\n${safeJsonLd(sd)}\n    </script>`
        );

      out = upsertMeta(out, 'property', 'og:image', resolveOgImage(undefined, cleanOrigin));
      out = upsertMeta(out, 'property', 'og:image:alt', title);
      out = upsertMeta(out, 'property', 'og:locale', 'en_US');
      out = upsertMeta(out, 'name', 'twitter:image', resolveOgImage(undefined, cleanOrigin));
      out = upsertMeta(out, 'name', 'twitter:image:alt', title);
      return out;
    }
    return html;
  }

  const langMeta = getLanguageMeta(page.lang);
  const alternates = getHreflangAlternates(page);
  const hreflangTags = alternates
    .map(
      (alt) =>
        `<link rel="alternate" hreflang="${escapeHtmlAttr(alt.hreflang)}" href="${escapeHtmlAttr(alt.href)}" />`
    )
    .join('\n    ');

  const robotsTag = `<meta name="robots" content="${escapeHtmlAttr(page.robots || 'index,follow')}" />`;

  let out = html
    .replace(
      /<html[^>]*>/i,
      `<html lang="${escapeHtmlAttr(langMeta.hreflang)}" dir="${langMeta.dir}" class="dark">`
    )
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(page.title)}</title>`)
    .replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtmlAttr(page.description)}" />`
    )
    .replace(
      /<link\s+rel="canonical"[^>]*>/i,
      `<link rel="canonical" href="${escapeHtmlAttr(page.canonicalUrl)}" />`
    )
    .replace(
      /<meta\s+property="og:url"[^>]*>/i,
      `<meta property="og:url" content="${escapeHtmlAttr(page.canonicalUrl)}" />`
    )
    .replace(
      /<meta\s+property="og:title"[^>]*>/i,
      `<meta property="og:title" content="${escapeHtmlAttr(page.title)}" />`
    )
    .replace(
      /<meta\s+property="og:description"[^>]*>/i,
      `<meta property="og:description" content="${escapeHtmlAttr(page.description)}" />`
    )
    .replace(
      /<meta\s+name="twitter:title"[^>]*>/i,
      `<meta name="twitter:title" content="${escapeHtmlAttr(page.title)}" />`
    )
    .replace(
      /<meta\s+name="twitter:description"[^>]*>/i,
      `<meta name="twitter:description" content="${escapeHtmlAttr(page.description)}" />`
    )
    .replace(
      /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
      `<script type="application/ld+json">\n${safeJsonLd(page.structuredData)}\n    </script>`
    );

  const injectedHeadExtras = [robotsTag, hreflangTags].filter(Boolean).join('\n    ');
  if (injectedHeadExtras) {
    out = out.replace('</head>', `    ${injectedHeadExtras}\n  </head>`);
  }

  // Social sharing card: image + locale + alt text (kept consistent with title)
  const ogImage = resolveOgImage(page, cleanOrigin);
  const ogLocale = page.lang === 'ar' ? 'ar_AR' : page.lang === 'fr' ? 'fr_FR' : 'en_US';
  out = upsertMeta(out, 'property', 'og:image', ogImage);
  out = upsertMeta(out, 'property', 'og:image:alt', page.title);
  out = upsertMeta(out, 'property', 'og:locale', ogLocale);
  out = upsertMeta(out, 'name', 'twitter:image', ogImage);
  out = upsertMeta(out, 'name', 'twitter:image:alt', page.title);

  return out;
}
