import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { Readable } from 'node:stream';
import { hashIp } from '../middleware/hashIp.ts';
import { checkRateLimit } from '../gateway/reliability.ts';
import { safeFetchPublicUrl, validatePublicHttpUrl } from '../services/urlSafety.ts';

export const animeRouter = Router();

// ─── Supabase helper (service-role, server-side only) ────────────────────────
function getSupabase() {
  const url = process.env.SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';
  if (!url || !key) throw new Error('Supabase env vars SUPABASE_URL / SUPABASE_SERVICE_KEY are not configured.');
  return createClient(url, key);
}

// ─── Admin auth helper ────────────────────────────────────────────────────────
const ADMIN_EMAIL = 'sovereign.empirex@gmail.com';
function checkAdminSecret(req: import('express').Request): boolean {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) return false;
  return req.headers['x-admin-secret'] === secret;
}

// ─── Allowed source types ─────────────────────────────────────────────────────
const ALLOWED_SOURCE_TYPES = new Set(['mp4', 'webm', 'hls', 'youtube', 'vimeo', 'dailymotion', 'embed']);
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtu.be')) {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      return seg && YOUTUBE_ID_RE.test(seg) ? seg : null;
    }
    const v = u.searchParams.get('v');
    if (v && YOUTUBE_ID_RE.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
      return YOUTUBE_ID_RE.test(parts[1]) ? parts[1] : null;
    }
  } catch { /* invalid URL */ }
  return null;
}

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

async function queryAniList<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const resp = await fetch(ANILIST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'NOVA-Vanitas/1.0',
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(12000),
  });

  if (!resp.ok) {
    throw new Error(`AniList API returned HTTP ${resp.status}`);
  }

  const json = (await resp.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors?.length) {
    throw new Error(json.errors[0].message);
  }
  if (!json.data) {
    throw new Error('Empty response from AniList');
  }
  return json.data;
}

animeRouter.get('/discover', async (req, res) => {
  const sortParam = typeof req.query.sort === 'string' ? req.query.sort : 'TRENDING_DESC';
  const search = typeof req.query.q === 'string' && req.query.q.trim().length > 0 ? req.query.q.trim() : undefined;
  const genre = typeof req.query.genre === 'string' && req.query.genre !== 'ALL' ? req.query.genre : undefined;
  const format = typeof req.query.format === 'string' && req.query.format !== 'ALL' ? req.query.format : undefined;
  const page = Math.max(1, Number(req.query.page) || 1);

  const allowedSorts = new Set(['TRENDING_DESC', 'POPULARITY_DESC', 'SCORE_DESC', 'FAVOURITES_DESC']);
  const sort = allowedSorts.has(sortParam) ? sortParam : 'TRENDING_DESC';

  const query = `
    query ($page: Int, $perPage: Int, $sort: [MediaSort], $search: String, $genre: String, $format: MediaFormat) {
      Page(page: $page, perPage: $perPage) {
        pageInfo {
          total
          currentPage
          lastPage
          hasNextPage
        }
        media(type: ANIME, isAdult: false, sort: $sort, search: $search, genre: $genre, format: $format) {
          id
          title {
            romaji
            english
            native
          }
          coverImage {
            large
            extraLarge
            color
          }
          bannerImage
          format
          status
          episodes
          duration
          season
          seasonYear
          averageScore
          popularity
          genres
          studios(isMain: true) {
            nodes {
              id
              name
            }
          }
          description(asHtml: false)
        }
      }
    }
  `;

  try {
    const data = await queryAniList<{ Page: unknown }>(query, {
      page,
      perPage: 18,
      sort: [search ? 'SEARCH_MATCH' : sort],
      search,
      genre,
      format,
    });
    res.json(data.Page);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to fetch anime catalog from AniList.',
    });
  }
});

animeRouter.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid anime ID.' });
    return;
  }

  const query = `
    query ($id: Int) {
      Media(id: $id, type: ANIME, isAdult: false) {
        id
        title {
          romaji
          english
          native
        }
        coverImage {
          large
          extraLarge
          color
        }
        bannerImage
        format
        status
        episodes
        duration
        season
        seasonYear
        startDate { year month day }
        endDate { year month day }
        averageScore
        meanScore
        popularity
        favourites
        source
        genres
        description(asHtml: false)
        siteUrl
        externalLinks {
          url
          site
          type
        }
        trailer {
          id
          site
        }
        studios(isMain: true) {
          nodes {
            id
            name
          }
        }
        characters(sort: [ROLE, RELEVANCE], perPage: 10) {
          edges {
            role
            node {
              id
              name { full }
              image { medium }
            }
            voiceActors(language: JAPANESE, sort: RELEVANCE) {
              id
              name { full }
            }
          }
        }
        relations {
          edges {
            relationType
            node {
              id
              title { romaji english }
              format
              status
              episodes
              season
              seasonYear
              type
              coverImage { medium }
            }
          }
        }
        recommendations(sort: RATING_DESC, perPage: 6) {
          nodes {
            mediaRecommendation {
              id
              title { romaji english }
              format
              averageScore
              episodes
              coverImage { large }
            }
          }
        }
      }
    }
  `;

  try {
    const data = await queryAniList<{ Media: unknown }>(query, { id });
    if (!data.Media) {
      res.status(404).json({ error: 'Anime not found.' });
      return;
    }
    res.json({ anime: data.Media });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to fetch anime details.',
    });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// VIDEO SOURCES — Public endpoints
// ═════════════════════════════════════════════════════════════════════════════

/**
 * GET /api/anime/:animeId/sources/:episodeNumber
 * Returns enabled video sources + their subtitles for one episode.
 * Optional query param: season=<seasonAnimeId>
 */
animeRouter.get('/:animeId/sources/:episodeNumber', async (req, res) => {
  const animeId = Number(req.params.animeId);
  const episodeNumber = Number(req.params.episodeNumber);
  const seasonAnimeId = req.query.season ? Number(req.query.season) : null;

  if (!Number.isInteger(animeId) || animeId <= 0) {
    res.status(400).json({ error: 'Invalid anime ID.' });
    return;
  }
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    res.status(400).json({ error: 'Invalid episode number.' });
    return;
  }

  try {
    const sb = getSupabase();

    let query = sb
      .from('anime_video_sources')
      .select('*')
      .eq('anime_id', animeId)
      .eq('episode_number', episodeNumber)
      .eq('enabled', true)
      .order('priority', { ascending: false });

    if (seasonAnimeId && Number.isInteger(seasonAnimeId) && seasonAnimeId > 0) {
      query = query.or(`season_anime_id.eq.${seasonAnimeId},season_anime_id.is.null`);
    }

    const { data: sources, error: srcErr } = await query;
    if (srcErr) throw new Error(srcErr.message);

    if (!sources || sources.length === 0) {
      res.json({ sources: [], subtitles: {} });
      return;
    }

    const sourceIds = sources.map((s: { id: string }) => s.id);
    const { data: subs, error: subErr } = await sb
      .from('anime_subtitles')
      .select('*')
      .in('source_id', sourceIds);
    if (subErr) throw new Error(subErr.message);

    const subtitlesBySource: Record<string, unknown[]> = {};
    for (const sub of (subs ?? [])) {
      const sid = (sub as { source_id: string }).source_id;
      if (!subtitlesBySource[sid]) subtitlesBySource[sid] = [];
      subtitlesBySource[sid].push(sub);
    }

    res.json({ sources, subtitles: subtitlesBySource });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to fetch video sources.' });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// EPISODE DOWNLOAD — streams a direct MP4/WebM source as an attachment
// ═════════════════════════════════════════════════════════════════════════════

const MAX_EPISODE_DOWNLOAD_BYTES = 500 * 1024 * 1024; // 500 MB episode ceiling

/**
 * GET /api/anime/:animeId/download/:episodeNumber?source=<sourceId>
 *
 * Only enabled direct-file sources (mp4/webm) registered for that exact
 * episode are downloadable; the upstream URL still passes the shared SSRF
 * checks before a single byte is streamed to the viewer.
 */
animeRouter.get('/:animeId/download/:episodeNumber', async (req, res) => {
  const animeId = Number(req.params.animeId);
  const episodeNumber = Number(req.params.episodeNumber);
  const sourceId = typeof req.query.source === 'string' ? req.query.source : '';

  if (!Number.isInteger(animeId) || animeId <= 0) {
    res.status(400).json({ error: 'Invalid anime ID.' });
    return;
  }
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    res.status(400).json({ error: 'Invalid episode number.' });
    return;
  }
  if (!sourceId) {
    res.status(400).json({ error: 'Missing source id.' });
    return;
  }

  const rl = checkRateLimit(`anime_dl:${hashIp(req.ip)}`, 10, 60_000);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ error: `Rate limit exceeded. Retry after ${rl.retryAfterSec}s.` });
    return;
  }

  try {
    const sb = getSupabase();
    const { data: source, error } = await sb
      .from('anime_video_sources')
      .select('*')
      .eq('id', sourceId)
      .eq('anime_id', animeId)
      .eq('episode_number', episodeNumber)
      .eq('enabled', true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!source) {
      res.status(404).json({ error: 'Video source not found for this episode.' });
      return;
    }

    const record = source as { source_type: string; url: string; quality?: string | null };
    if (record.source_type !== 'mp4' && record.source_type !== 'webm') {
      res.status(400).json({ error: 'Only direct MP4/WebM sources can be downloaded.' });
      return;
    }

    const check = await validatePublicHttpUrl(record.url);
    if (!check.ok) {
      res.status(400).json({ error: check.reason });
      return;
    }

    const upstream = await safeFetchPublicUrl(check.parsed.toString(), {
      method: 'GET',
      headers: { 'User-Agent': 'NOVA-Anime/1.0' },
      signal: AbortSignal.timeout(60_000),
    });
    if (!upstream.ok || !upstream.body) {
      res.status(502).json({ error: `Upstream server returned HTTP ${upstream.status}.` });
      return;
    }

    const contentType = (upstream.headers.get('content-type') || 'application/octet-stream')
      .split(';')[0]
      .trim();
    if (contentType.startsWith('text/html')) {
      res.status(422).json({ error: 'Source returned an HTML page instead of a video file.' });
      return;
    }

    const lenHeader = upstream.headers.get('content-length');
    const len = lenHeader ? Number(lenHeader) : 0;
    if (len > MAX_EPISODE_DOWNLOAD_BYTES) {
      res.status(413).json({ error: 'Episode exceeds the 500 MB download limit.' });
      return;
    }

    const ext = record.source_type === 'webm' ? 'webm' : 'mp4';
    const quality = (record.quality || '').replace(/[^A-Za-z0-9p]/g, '');
    const filename = `NOVA-Anime${animeId}-E${episodeNumber}${quality ? `-${quality}` : ''}.${ext}`;

    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    if (len > 0) {
      res.setHeader('Content-Length', String(len));
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
    let transferred = 0;

    nodeStream.on('data', (chunk: Buffer) => {
      transferred += chunk.length;
      if (transferred > MAX_EPISODE_DOWNLOAD_BYTES) {
        nodeStream.destroy(new Error('Stream exceeded the 500 MB download limit'));
      }
    });

    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Download stream interrupted.' });
      } else {
        res.end();
      }
    });

    nodeStream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to start the download.' });
    }
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// VIDEO SOURCES — Admin endpoints
// ═════════════════════════════════════════════════════════════════════════════

/**
 * GET /api/anime/admin/sources
 * List all sources (admin only). Optional filter: ?anime_id=X
 */
animeRouter.get('/admin/sources', async (req, res) => {
  if (!checkAdminSecret(req)) {
    res.status(401).json({ error: 'Unauthorized. Provide x-admin-secret header.' });
    return;
  }
  try {
    const sb = getSupabase();
    let q = sb
      .from('anime_video_sources')
      .select('*, anime_subtitles(*)')
      .order('anime_id')
      .order('episode_number')
      .order('priority', { ascending: false });

    if (req.query.anime_id) {
      const aid = Number(req.query.anime_id);
      if (Number.isInteger(aid) && aid > 0) q = q.eq('anime_id', aid);
    }

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    res.json({ sources: data ?? [] });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to list sources.' });
  }
});

/**
 * POST /api/anime/admin/sources
 * Add a video source for an episode (admin only).
 */
animeRouter.post('/admin/sources', async (req, res) => {
  if (!checkAdminSecret(req)) {
    res.status(401).json({ error: 'Unauthorized. Provide x-admin-secret header.' });
    return;
  }

  const {
    anime_id,
    season_anime_id,
    episode_number,
    source_type,
    url: rawUrl,
    language = 'ja',
    quality,
    priority = 0,
    enabled = true,
  } = req.body as Record<string, unknown>;

  const animeId = Number(anime_id);
  const episodeNum = Number(episode_number);

  if (!Number.isInteger(animeId) || animeId <= 0) {
    res.status(400).json({ error: 'anime_id must be a positive integer.' });
    return;
  }
  if (!Number.isInteger(episodeNum) || episodeNum < 1) {
    res.status(400).json({ error: 'episode_number must be >= 1.' });
    return;
  }
  if (typeof source_type !== 'string' || !ALLOWED_SOURCE_TYPES.has(source_type)) {
    res.status(400).json({ error: `source_type must be one of: ${[...ALLOWED_SOURCE_TYPES].join(', ')}.` });
    return;
  }
  if (typeof rawUrl !== 'string' || !rawUrl.trim().startsWith('https://')) {
    res.status(400).json({ error: 'url must be an https:// URL.' });
    return;
  }

  let storedUrl = rawUrl.trim();
  if (source_type === 'youtube') {
    const ytId = extractYouTubeId(storedUrl);
    if (!ytId) {
      res.status(400).json({ error: 'Could not extract a valid YouTube video ID from the provided URL.' });
      return;
    }
    storedUrl = ytId;
  }

  try {
    const sb = getSupabase();
    const { data, error } = await sb
      .from('anime_video_sources')
      .insert({
        anime_id: animeId,
        season_anime_id: season_anime_id ? Number(season_anime_id) : null,
        episode_number: episodeNum,
        source_type,
        url: storedUrl,
        language: typeof language === 'string' ? language.slice(0, 10) : 'ja',
        quality: typeof quality === 'string' ? quality.slice(0, 20) : null,
        priority: Number(priority) || 0,
        enabled: Boolean(enabled),
        added_by: ADMIN_EMAIL,
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    res.status(201).json({ source: data });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to insert source.' });
  }
});

/**
 * PATCH /api/anime/admin/sources/:id
 * Update a source (admin only). Accepts: enabled, priority, url, quality, verified, error_message.
 */
animeRouter.patch('/admin/sources/:id', async (req, res) => {
  if (!checkAdminSecret(req)) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }

  const { id } = req.params;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    res.status(400).json({ error: 'Invalid source ID.' });
    return;
  }

  const allowed = ['enabled', 'priority', 'url', 'quality', 'verified', 'error_message'];
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  for (const key of allowed) {
    if (key in req.body) {
      patch[key] = (req.body as Record<string, unknown>)[key];
    }
  }

  if (typeof patch.url === 'string' && !patch.url.startsWith('https://')) {
    res.status(400).json({ error: 'url must be an https:// URL.' });
    return;
  }

  try {
    const sb = getSupabase();
    const { data, error } = await sb
      .from('anime_video_sources')
      .update(patch)
      .eq('id', id)
      .select()
      .single();

    if (error) throw new Error(error.message);
    res.json({ source: data });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to update source.' });
  }
});

/**
 * DELETE /api/anime/admin/sources/:id
 * Delete a source (admin only).
 */
animeRouter.delete('/admin/sources/:id', async (req, res) => {
  if (!checkAdminSecret(req)) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }

  const { id } = req.params;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    res.status(400).json({ error: 'Invalid source ID.' });
    return;
  }

  try {
    const sb = getSupabase();
    const { error } = await sb.from('anime_video_sources').delete().eq('id', id);
    if (error) throw new Error(error.message);
    res.json({ ok: true });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to delete source.' });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// USER PROGRESS — Unauthenticated-safe, server-side persistence
// ═════════════════════════════════════════════════════════════════════════════

/**
 * POST /api/anime/progress
 * Save episode watch progress for a logged-in user.
 * Body: { user_id, anime_id, season_anime_id?, episode_number, position_seconds, duration_seconds?, completed? }
 */
animeRouter.post('/progress', async (req, res) => {
  const { user_id, anime_id, season_anime_id, episode_number, position_seconds, duration_seconds, completed } =
    req.body as Record<string, unknown>;

  if (typeof user_id !== 'string' || !user_id.trim()) {
    res.status(400).json({ error: 'user_id required.' });
    return;
  }
  const animeId = Number(anime_id);
  const episodeNum = Number(episode_number);
  if (!Number.isInteger(animeId) || animeId <= 0) {
    res.status(400).json({ error: 'anime_id must be a positive integer.' });
    return;
  }
  if (!Number.isInteger(episodeNum) || episodeNum < 1) {
    res.status(400).json({ error: 'episode_number must be >= 1.' });
    return;
  }

  try {
    const sb = getSupabase();
    const record = {
      user_id: user_id.trim().slice(0, 128),
      anime_id: animeId,
      season_anime_id: season_anime_id ? Number(season_anime_id) : null,
      episode_number: episodeNum,
      position_seconds: Number(position_seconds) || 0,
      duration_seconds: duration_seconds ? Number(duration_seconds) : null,
      completed: Boolean(completed),
      updated_at: new Date().toISOString(),
    };

    const { error } = await sb
      .from('user_episode_progress')
      .upsert(record, { onConflict: 'user_id,anime_id,season_anime_id,episode_number' });

    if (error) throw new Error(error.message);
    res.json({ ok: true });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to save progress.' });
  }
});
