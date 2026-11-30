import { getLanguageMeta } from '../../shared/languages.ts';
import { fetchMangaSeo } from '../routes/manga.ts';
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
    // Chapter reader pages are thin utility routes: truthful title, noindex.
    const readerMatch = cleanPath.match(/^\/manga\/([^/]+)\/read\/([^/]+)$/);
    if (readerMatch) {
      const mangaId = readerMatch[1];
      const chapterId = readerMatch[2];
      const canonical = `${cleanOrigin}${cleanPath}`;
      const title = `Reading Chapter — NOVA Manga Reader`;
      const desc = `Read this manga chapter inside NOVA with a vertical page reader, scanlation language switching, and saved progress.`;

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
      // Help the client boot the right chapter even before React hydrates.
      out = out.replace(
        '</head>',
        `  <meta name="nova-manga-id" content="${escapeHtmlAttr(mangaId)}" />\n  <meta name="nova-chapter-id" content="${escapeHtmlAttr(chapterId)}" />\n  </head>`
      );
      return out;
    }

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

    // Dynamic /manga/:id detail pages. `injectSeoIntoHtmlAsync` upgrades this
    // with the real MangaDex title/description/cover when the network allows;
    // the synchronous path still emits indexable, canonical-safe metadata.
    const mangaDetailMatch = cleanPath.match(/^\/manga\/([0-9a-f-]{36})$/i);
    if (mangaDetailMatch) {
      const mangaId = mangaDetailMatch[1];
      const canonical = `${cleanOrigin}${cleanPath}`;
      const title = `Manga Details — NOVA Manga & Manhwa`;
      const desc = `Read chapter lists, scanlation languages, ratings, and synopsis for this title on the NOVA manga and manhwa hub.`;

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
        );

      const sd = buildStructuredDataForPage(
        { pageType: 'tool', title, description: desc, canonicalUrl: canonical, path: cleanPath, lang: 'en' },
        cleanOrigin
      );
      out = out.replace(
        /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
        `<script type="application/ld+json">\n${safeJsonLd(sd)}\n    </script>`
      );
      out = upsertMeta(out, 'name', 'twitter:title', title);
      out = upsertMeta(out, 'name', 'twitter:description', desc);
      out = upsertMeta(out, 'property', 'og:image', resolveOgImage(undefined, cleanOrigin));
      out = upsertMeta(out, 'property', 'og:locale', 'en_US');
      out = upsertMeta(out, 'name', 'twitter:image', resolveOgImage(undefined, cleanOrigin));
      out = out.replace('</head>', `  <meta name="nova-manga-id" content="${escapeHtmlAttr(mangaId)}" />\n  </head>`);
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

/**
 * Async SSR entry point: same as {@link injectSeoIntoHtml} but upgrades
 * `/manga/:id` pages with the real MangaDex title, description, and cover
 * when the upstream responds in time. Falls back to the synchronous
 * metadata on any failure or timeout so SSR never blocks on MangaDex.
 */
export async function injectSeoIntoHtmlAsync(
  html: string,
  requestPath: string,
  siteOrigin: string
): Promise<string> {
  const cleanPath = requestPath.split('?')[0].replace(/\/+$/, '') || '/';
  const mangaMatch = cleanPath.match(/^\/manga\/([0-9a-f-]{36})$/i);
  if (!mangaMatch) return injectSeoIntoHtml(html, requestPath, siteOrigin);

  const out = injectSeoIntoHtml(html, requestPath, siteOrigin);
  const info = await Promise.race([
    fetchMangaSeo(mangaMatch[1]),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
  ]);
  if (!info) return out;

  const cleanOrigin = siteOrigin.replace(/\/+$/, '');
  const canonical = `${cleanOrigin}${cleanPath}`;
  const title = `${info.title} — NOVA Manga & Manhwa`;
  const desc = (info.description || '').replace(/\s+/g, ' ').trim().slice(0, 155);

  let upgraded = out
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(title)}</title>`)
    .replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtmlAttr(desc || title)}" />`
    )
    .replace(
      /<meta\s+property="og:title"[^>]*>/i,
      `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
    )
    .replace(
      /<meta\s+property="og:description"[^>]*>/i,
      `<meta property="og:description" content="${escapeHtmlAttr(desc || title)}" />`
    )
    .replace(
      /<meta\s+name="twitter:title"[^>]*>/i,
      `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`
    )
    .replace(
      /<meta\s+name="twitter:description"[^>]*>/i,
      `<meta name="twitter:description" content="${escapeHtmlAttr(desc || title)}" />`
    );

  if (info.coverUrl && /^https?:\/\//i.test(info.coverUrl)) {
    upgraded = upsertMeta(upgraded, 'property', 'og:image', info.coverUrl);
    upgraded = upsertMeta(upgraded, 'name', 'twitter:image', info.coverUrl);
    upgraded = upsertMeta(upgraded, 'property', 'og:image:alt', title);
    upgraded = upsertMeta(upgraded, 'name', 'twitter:image:alt', title);
  }

  // Replace the fallback JSON-LD headline/description with the real values.
  upgraded = upgraded.replace(
    /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    (block) => {
      try {
        const parsed = JSON.parse(block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, ''));
        const graph = parsed?.['@graph'];
        if (Array.isArray(graph)) {
          for (const node of graph) {
            if (node && typeof node === 'object') {
              if ('headline' in node) node.headline = title;
              if ('description' in node) node.description = desc || title;
              if ('name' in node && node['@type'] === 'SoftwareApplication') node.name = title;
            }
          }
          return `<script type="application/ld+json">\n${safeJsonLd(parsed)}\n    </script>`;
        }
      } catch {
        // Keep the original block when it cannot be parsed
      }
      return block;
    }
  );

  return upgraded;
}
