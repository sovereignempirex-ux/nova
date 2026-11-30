import { Router } from 'express';
import { hashIp } from '../middleware/hashIp.ts';
import { checkRateLimit } from '../gateway/reliability.ts';

export const mangaRouter = Router();

// ─── MangaDex upstream configuration ─────────────────────────────────────────
const MANGADEX_API = 'https://api.mangadex.org';
const MANGADEX_UPLOADS = 'https://uploads.mangadex.org';
const USER_AGENT = 'NOVA/1.0 (+https://nova.vanitasbot.my.id)';

const CACHE_TTL = {
  tags: 24 * 60 * 60 * 1000,
  discover: 60 * 1000,
  manga: 5 * 60 * 1000,
  chapters: 5 * 60 * 1000,
  chapter: 60 * 1000,
  atHome: 30 * 1000,
} as const;

const MAX_CHAPTER_PAGES = 4000;
// MangaDex rejects any `limit` above 100 for non-feed endpoints.
const CHAPTER_PAGE_LIMIT = 100;

// ─── Tiny in-memory TTL cache (MangaDex allows 5 requests/second) ────────────
const responseCache = new Map<string, { expiresAt: number; value: unknown }>();

function cacheGet<T>(key: string): T | null {
  const hit = responseCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function cacheSet(key: string, value: unknown, ttlMs: number): void {
  if (responseCache.size > 500) responseCache.clear();
  responseCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

async function mangaDex(path: string, params: URLSearchParams, ttlMs: number): Promise<any> {
  const query = params.toString();
  const cacheKey = `${path}?${query}`;
  const cached = cacheGet<unknown>(cacheKey);
  if (cached) return cached;

  const resp = await fetch(`${MANGADEX_API}${path}${query ? `?${query}` : ''}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) throw new Error(`MangaDex returned HTTP ${resp.status}.`);
  const data = await resp.json();
  cacheSet(cacheKey, data, ttlMs);
  return data;
}

// ─── Shared shape types consumed by the frontend ─────────────────────────────
export interface MangaSummary {
  id: string;
  title: string;
  altTitles: string[];
  description: string | null;
  coverUrl: string | null;
  status: string | null;
  year: number | null;
  originalLanguage: string | null;
  demographic: string | null;
  lastChapter: string | null;
  genres: string[];
}

export interface MangaChapter {
  id: string;
  chapter: string | null;
  volume: string | null;
  title: string | null;
  language: string;
  pages: number;
  publishAt: string | null;
  externalUrl: string | null;
}

// ─── Pure helpers (unit-tested) ──────────────────────────────────────────────

/** Prefer the English label, then any other localized value. */
export function pickLocalized(map: Record<string, string> | null | undefined): string | null {
  if (!map) return null;
  if (map.en && map.en.trim()) return map.en.trim();
  const first = Object.values(map).find((v) => typeof v === 'string' && v.trim().length > 0);
  return first ? first.trim() : null;
}

/** `https://uploads.mangadex.org/covers/{mangaId}/{fileName}.512.jpg` */
export function coverUrlFor(mangaId: string, relationships: Array<{ type: string; attributes?: { fileName?: string } }>): string | null {
  const cover = relationships.find((r) => r.type === 'cover_art' && r.attributes?.fileName);
  const fileName = cover?.attributes?.fileName;
  if (!fileName) return null;
  return `${MANGADEX_UPLOADS}/covers/${mangaId}/${fileName}.512.jpg`;
}

/** Full page URLs for one chapter, either original quality or data-saver. */
export function buildChapterPageUrls(baseUrl: string, hash: string, files: string[], saver = false): string[] {
  const root = `${baseUrl.replace(/\/+$/, '')}/${saver ? 'data-saver' : 'data'}/${hash}`;
  return files.map((file) => `${root}/${file}`);
}

export function normalizeMangaItem(item: any): MangaSummary {
  const attrs = item?.attributes ?? {};
  const relationships: Array<{ type: string; attributes?: Record<string, any> }> = item?.relationships ?? [];
  const title = pickLocalized(attrs.title) || 'Untitled';
  const altTitles: string[] = [];
  if (Array.isArray(attrs.altTitles)) {
    for (const alt of attrs.altTitles) {
      const localized = pickLocalized(alt);
      if (localized && localized !== title && !altTitles.includes(localized)) altTitles.push(localized);
    }
  }
  const genres: string[] = [];
  if (Array.isArray(attrs.tags)) {
    for (const tag of attrs.tags) {
      const name = pickLocalized(tag?.attributes?.name);
      if (name && !genres.includes(name)) genres.push(name);
    }
  }
  return {
    id: String(item?.id ?? ''),
    title,
    altTitles: altTitles.slice(0, 3),
    description: pickLocalized(attrs.description),
    coverUrl: coverUrlFor(String(item?.id ?? ''), relationships),
    status: attrs.status ?? null,
    year: typeof attrs.year === 'number' ? attrs.year : null,
    originalLanguage: attrs.originalLanguage ?? null,
    demographic: attrs.publicationDemographic ?? null,
    lastChapter: typeof attrs.lastChapter === 'string' ? attrs.lastChapter : null,
    genres,
  };
}

export function normalizeChapter(item: any): MangaChapter {
  const attrs = item?.attributes ?? {};
  return {
    id: String(item?.id ?? ''),
    chapter: typeof attrs.chapter === 'string' ? attrs.chapter : null,
    volume: typeof attrs.volume === 'string' ? attrs.volume : null,
    title: typeof attrs.title === 'string' && attrs.title.trim() ? attrs.title.trim() : null,
    language: typeof attrs.translatedLanguage === 'string' ? attrs.translatedLanguage : 'en',
    pages: typeof attrs.pages === 'number' ? attrs.pages : 0,
    publishAt: typeof attrs.publishAt === 'string' ? attrs.publishAt : null,
    externalUrl: typeof attrs.externalUrl === 'string' ? attrs.externalUrl : null,
  };
}

/** Manga id attached to a chapter payload for reader navigation. */
export function chapterMangaId(item: any): string | null {
  const relationships: Array<{ type: string; id?: string }> = item?.relationships ?? [];
  return relationships.find((r) => r.type === 'manga')?.id ?? null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

// ─── Tag catalog (genre/theme filter) ────────────────────────────────────────
interface TagCatalog {
  byName: Map<string, string>;
  tags: Array<{ id: string; name: string; group: string }>;
}

async function loadTags(): Promise<TagCatalog> {
  const data = await mangaDex('/manga/tag', new URLSearchParams(), CACHE_TTL.tags);
  const tags: Array<{ id: string; name: string; group: string }> = [];
  const byName = new Map<string, string>();
  for (const entry of data?.data ?? []) {
    const group = entry?.attributes?.group;
    if (group !== 'genre' && group !== 'theme') continue;
    const name = pickLocalized(entry?.attributes?.name);
    if (!name) continue;
    tags.push({ id: String(entry.id), name, group });
    if (!byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), String(entry.id));
  }
  tags.sort((a, b) => a.name.localeCompare(b.name));
  return { byName, tags };
}

// ─── Routes ──────────────────────────────────────────────────────────────────

/** GET /api/manga/tags — genre + theme tags for the filter dropdown. */
mangaRouter.get('/tags', async (_req, res) => {
  try {
    const catalog = await loadTags();
    res.json({ tags: catalog.tags });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load tags.' });
  }
});

/** GET /api/manga/discover — catalog search with filters, sorting, paging. */
mangaRouter.get('/discover', async (req, res) => {
  const rl = checkRateLimit(`manga_discover:${hashIp(req.ip)}`, 30, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ error: `Rate limit exceeded. Retry after ${rl.retryAfterSec}s.` });
    return;
  }

  try {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const rawType = typeof req.query.type === 'string' ? req.query.type : '';
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort : 'popular';
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : '';
    const rawGenres = typeof req.query.genres === 'string' ? req.query.genres : '';
    const page = Math.max(1, Math.min(500, Number(req.query.page) || 1));

    const type = (['manga', 'manhwa', 'manhua'] as const).includes(rawType as any) ? (rawType as 'manga' | 'manhwa' | 'manhua') : '';
    const sort = (['popular', 'latest', 'rating'] as const).includes(rawSort as any) ? (rawSort as 'popular' | 'latest' | 'rating') : 'popular';
    const status = (['ongoing', 'completed', 'hiatus', 'cancelled'] as const).includes(rawStatus as any) ? (rawStatus as string) : '';

    const params = new URLSearchParams();
    if (rawQuery) params.set('title', rawQuery);
    params.set('limit', '24');
    params.set('offset', String((page - 1) * 24));
    params.append('includes[]', 'cover_art');
    params.append('includes[]', 'author');
    params.append('contentRating[]', 'safe');
    params.append('contentRating[]', 'suggestive');

    const orderKey = sort === 'popular' ? 'followedCount' : sort === 'latest' ? 'latestUploadedChapter' : 'rating';
    params.append(`order[${orderKey}]`, 'desc');

    if (type === 'manga') params.append('originalLanguage[]', 'ja');
    if (type === 'manhwa') params.append('originalLanguage[]', 'ko');
    if (type === 'manhua') {
      params.append('originalLanguage[]', 'zh');
      params.append('originalLanguage[]', 'zh-hk');
    }
    if (status) params.append('status[]', status);

    const genreNames = rawGenres
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean)
      .slice(0, 5);
    if (genreNames.length > 0) {
      const catalog = await loadTags();
      for (const name of genreNames) {
        const tagId = catalog.byName.get(name.toLowerCase());
        if (tagId) params.append('includedTags[]', tagId);
      }
    }

    const data = await mangaDex('/manga', params, CACHE_TTL.discover);
    const items: any[] = Array.isArray(data?.data) ? data.data : [];
    const total = typeof data?.total === 'number' ? data.total : 0;
    const offset = typeof data?.offset === 'number' ? data.offset : 0;

    res.json({
      items: items.map(normalizeMangaItem),
      total,
      page,
      hasNextPage: offset + items.length < total,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load manga catalog.' });
  }
});

/** GET /api/manga/chapter/:chapterId — page images via the MangaDex at-home server. */
mangaRouter.get('/chapter/:chapterId', async (req, res) => {
  const chapterId = req.params.chapterId;
  if (!isValidId(chapterId)) {
    res.status(400).json({ error: 'Invalid chapter id.' });
    return;
  }

  try {
    const info = await mangaDex(
      `/chapter/${chapterId}`,
      new URLSearchParams([['includes[]', 'scanlation_group']]),
      CACHE_TTL.chapter
    );
    const item = info?.data;
    if (!item) {
      res.status(404).json({ error: 'Chapter not found.' });
      return;
    }

    const attrs = item.attributes ?? {};
    if (typeof attrs.externalUrl === 'string' && attrs.externalUrl) {
      // Chapter is hosted on an official external site — no pages to serve.
      res.json({
        chapter: normalizeChapter(item),
        mangaId: chapterMangaId(item),
        externalUrl: attrs.externalUrl,
        pages: [],
        pagesLite: [],
      });
      return;
    }

    const atHome = await mangaDex(`/at-home/server/${chapterId}`, new URLSearchParams(), CACHE_TTL.atHome);
    const hash = atHome?.chapter?.hash;
    const files: string[] = Array.isArray(atHome?.chapter?.data) ? atHome.chapter.data : [];
    const saverFiles: string[] = Array.isArray(atHome?.chapter?.dataSaver) ? atHome.chapter.dataSaver : [];
    if (!hash || files.length === 0) {
      res.status(502).json({ error: 'MangaDex returned no readable pages for this chapter.' });
      return;
    }

    const baseUrl = String(atHome.baseUrl || MANGADEX_UPLOADS);
    res.json({
      chapter: normalizeChapter(item),
      mangaId: chapterMangaId(item),
      externalUrl: null,
      pages: buildChapterPageUrls(baseUrl, hash, files),
      pagesLite: buildChapterPageUrls(baseUrl, hash, saverFiles, true),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load chapter pages.' });
  }
});

/** GET /api/manga/:id/chapters — ordered chapter list for one language set. */
mangaRouter.get('/:id/chapters', async (req, res) => {
  const mangaId = req.params.id;
  if (!isValidId(mangaId)) {
    res.status(400).json({ error: 'Invalid manga id.' });
    return;
  }

  try {
    const rawLangs = typeof req.query.langs === 'string' && req.query.langs.trim() ? req.query.langs : 'en';
    const languages = rawLangs
      .split(',')
      .map((l) => l.trim().toLowerCase())
      .filter((l) => /^[a-z]{2,3}(-[a-z]{2,4})?$/.test(l))
      .slice(0, 8);
    const langs = languages.length > 0 ? languages : ['en'];

    const collected: any[] = [];
    let offset = 0;
    while (offset < MAX_CHAPTER_PAGES) {
      const params = new URLSearchParams();
      // MangaDex validates `manga` as a plain string on /chapter (arrays 400).
      params.set('manga', mangaId);
      for (const lang of langs) params.append('translatedLanguage[]', lang);
      params.append('order[volume]', 'asc');
      params.append('order[chapter]', 'asc');
      params.set('limit', String(CHAPTER_PAGE_LIMIT));
      params.set('offset', String(offset));

      const data = await mangaDex('/chapter', params, CACHE_TTL.chapters);
      const batch: any[] = Array.isArray(data?.data) ? data.data : [];
      collected.push(...batch);
      const total = typeof data?.total === 'number' ? data.total : collected.length;
      if (batch.length === 0 || collected.length >= total) break;
      offset += CHAPTER_PAGE_LIMIT;
    }

    res.json({ chapters: collected.map(normalizeChapter), mangaId });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load chapters.' });
  }
});

/** GET /api/manga/:id — detail page payload (manga + statistics). */
mangaRouter.get('/:id', async (req, res) => {
  const mangaId = req.params.id;
  if (!isValidId(mangaId)) {
    res.status(400).json({ error: 'Invalid manga id.' });
    return;
  }

  try {
    const params = new URLSearchParams();
    params.append('includes[]', 'cover_art');
    params.append('includes[]', 'author');
    params.append('includes[]', 'artist');

    const detail = await mangaDex(`/manga/${mangaId}`, params, CACHE_TTL.manga);
    const item = detail?.data;
    if (!item) {
      res.status(404).json({ error: 'Manga not found.' });
      return;
    }

    const relationships: Array<{ type: string; attributes?: Record<string, any> }> = item.relationships ?? [];
    const authors = relationships.filter((r) => r.type === 'author').map((r) => r.attributes?.name).filter(Boolean);
    const artists = relationships.filter((r) => r.type === 'artist').map((r) => r.attributes?.name).filter(Boolean);

    let statistics: { rating: number | null; follows: number | null } = { rating: null, follows: null };
    try {
      const stats = await mangaDex(`/statistics/manga/${mangaId}`, new URLSearchParams(), CACHE_TTL.manga);
      const bayesian = stats?.statistics?.[mangaId]?.rating?.bayesian;
      const follows = stats?.statistics?.[mangaId]?.follows;
      statistics = {
        rating: typeof bayesian === 'number' ? Math.round(bayesian * 10) / 10 : null,
        follows: typeof follows === 'number' ? follows : null,
      };
    } catch {
      // Statistics are optional — never fail the detail page over them.
    }

    const attrs = item.attributes ?? {};
    res.json({
      manga: normalizeMangaItem(item),
      authors,
      artists,
      availableLanguages: Array.isArray(attrs.availableTranslatedLanguage) ? attrs.availableTranslatedLanguage : ['en'],
      statistics,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load manga details.' });
  }
});

// ─── SSR metadata helper ─────────────────────────────────────────────────────
export interface MangaSeoInfo {
  title: string;
  description: string | null;
  coverUrl: string | null;
}

/**
 * Server-side fetch used by SSR to emit a real title/description/canonical
 * for `/manga/:id`. Returns null when MangaDex cannot be reached so the SSR
 * layer can fall back to conservative noindex metadata.
 */
export async function fetchMangaSeo(mangaId: string): Promise<MangaSeoInfo | null> {
  if (!isValidId(mangaId)) return null;
  try {
    const params = new URLSearchParams();
    params.append('includes[]', 'cover_art');
    const data = await mangaDex(`/manga/${mangaId}`, params, CACHE_TTL.manga);
    const item = data?.data;
    if (!item) return null;
    const summary = normalizeMangaItem(item);
    return { title: summary.title, description: summary.description, coverUrl: summary.coverUrl };
  } catch {
    return null;
  }
}
