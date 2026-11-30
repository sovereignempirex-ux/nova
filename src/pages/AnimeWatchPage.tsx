import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Film,
  List,
  Loader2,
  Play,
  SkipForward,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { NovaVideoPlayer, type NovaPlayableVideo } from '../components/NovaVideoPlayer';
import { usePageMeta } from '../hooks/usePageMeta';

// ─── Types ────────────────────────────────────────────────────────────────────

interface VideoSource {
  id: string;
  anime_id: number;
  season_anime_id: number | null;
  episode_number: number;
  source_type: 'mp4' | 'webm' | 'hls' | 'youtube' | 'vimeo' | 'dailymotion' | 'embed';
  url: string;
  language: string;
  quality: string | null;
  priority: number;
  enabled: boolean;
  verified: boolean;
}

interface SubtitleTrack {
  id: string;
  source_id: string;
  language: string;
  label: string;
  url: string;
  format: 'vtt' | 'srt';
  is_default: boolean;
}

interface EpisodeProgress {
  position: number;
  duration: number;
  completed: boolean;
}

interface OfficialLink {
  url: string;
  site: string | null;
  type: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function progressKey(animeId: string, episode: number): string {
  return `nova-watch-progress:${animeId}:${episode}`;
}

function loadProgress(animeId: string, episode: number): EpisodeProgress | null {
  try {
    const raw = localStorage.getItem(progressKey(animeId, episode));
    if (!raw) return null;
    return JSON.parse(raw) as EpisodeProgress;
  } catch {
    return null;
  }
}

function saveProgress(animeId: string, episode: number, data: EpisodeProgress): void {
  try {
    localStorage.setItem(progressKey(animeId, episode), JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

function sourceToPlayable(source: VideoSource): NovaPlayableVideo {
  let providerHint: 'youtube' | 'vimeo' | 'dailymotion' | undefined;
  let url = source.url;

  if (source.source_type === 'youtube') {
    providerHint = 'youtube';
    // url is already the YT video ID as stored by the admin route
  } else if (source.source_type === 'vimeo') {
    providerHint = 'vimeo';
  } else if (source.source_type === 'dailymotion') {
    providerHint = 'dailymotion';
  }

  return {
    id: source.id,
    title: `Episode ${source.episode_number}`,
    url,
    providerHint,
  };
}

/**
 * Official destinations shown when no in-platform source exists.
 * Prefers AniList's STREAMING links, then falls back to other non-social
 * official links (site, store, info) so the viewer always gets a legal path.
 */
function pickOfficialLinks(links: OfficialLink[]): OfficialLink[] {
  const streaming = links.filter((l) => l.type === 'STREAMING');
  const pool =
    streaming.length > 0
      ? streaming
      : links.filter((l) => l.type !== 'SOCIAL' && l.type !== 'CREATOR' && l.type !== 'MUSIC');
  return pool.slice(0, 5);
}

// ─── Component ────────────────────────────────────────────────────────────────

export const AnimeWatchPage: React.FC = () => {
  const { id: animeId = '', episode: episodeParam = '1' } = useParams<{ id: string; episode: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const episodeNumber = Math.max(1, parseInt(episodeParam, 10) || 1);
  const seasonAnimeId = searchParams.get('season') ? Number(searchParams.get('season')) : null;
  const effectiveSeasonId = seasonAnimeId ?? Number(animeId);

  // ── State ──────────────────────────────────────────────────────────────────
  const [sources, setSources] = useState<VideoSource[]>([]);
  const [subtitles, setSubtitles] = useState<Record<string, SubtitleTrack[]>>({});
  const [sourcesLoading, setSourcesLoading] = useState(true);
  const [sourcesError, setSourcesError] = useState<string | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);

  const [episodeTotal, setEpisodeTotal] = useState<number | null>(null);
  const [animeTitleDisplay, setAnimeTitleDisplay] = useState('Anime');
  const [officialLinks, setOfficialLinks] = useState<OfficialLink[]>([]);
  const [episodeListOpen, setEpisodeListOpen] = useState(false);

  // Countdown for auto-next
  const [autoNextCountdown, setAutoNextCountdown] = useState<number | null>(null);
  const countdownRef = useRef<number | null>(null);

  // Restore progress
  const [restoredPosition, setRestoredPosition] = useState<number | null>(null);
  const progressSaveRef = useRef<number | null>(null);

  usePageMeta(
    `Episode ${episodeNumber} — ${animeTitleDisplay} — NOVA Anime`,
    `Watch ${animeTitleDisplay} Episode ${episodeNumber} on NOVA.`,
    `/anime/${animeId}/watch/${episodeNumber}`
  );

  // ── Fetch video sources ────────────────────────────────────────────────────
  useEffect(() => {
    if (!animeId) return;
    setSourcesLoading(true);
    setSourcesError(null);
    setSources([]);
    setSelectedSourceId(null);

    const params = new URLSearchParams();
    if (seasonAnimeId) params.set('season', String(seasonAnimeId));

    fetch(`/api/anime/${encodeURIComponent(animeId)}/sources/${episodeNumber}${params.toString() ? '?' + params.toString() : ''}`)
      .then(async (r) => {
        const data = await r.json() as { sources?: VideoSource[]; subtitles?: Record<string, SubtitleTrack[]>; error?: string };
        if (!r.ok) throw new Error(data.error || 'Failed to load sources.');
        return data;
      })
      .then((data) => {
        const srcs = data.sources ?? [];
        setSources(srcs);
        setSubtitles(data.subtitles ?? {});
        if (srcs.length > 0) setSelectedSourceId(srcs[0].id);

        // Restore saved position
        const prog = loadProgress(animeId, episodeNumber);
        if (prog && prog.position > 5 && !prog.completed) {
          setRestoredPosition(prog.position);
        }
      })
      .catch((err) => setSourcesError(err instanceof Error ? err.message : 'Failed to load sources.'))
      .finally(() => setSourcesLoading(false));
  }, [animeId, episodeNumber, seasonAnimeId]);

  // ── Fetch anime info (title + episode count) ───────────────────────────────
  useEffect(() => {
    if (!animeId) return;
    const targetId = effectiveSeasonId;
    fetch(`/api/anime/${encodeURIComponent(String(targetId))}`)
      .then(async (r) => {
        const d = await r.json() as {
          anime?: {
            title?: { english?: string | null; romaji?: string };
            episodes?: number | null;
            externalLinks?: OfficialLink[] | null;
          };
        };
        if (r.ok && d.anime) {
          setAnimeTitleDisplay(d.anime.title?.english || d.anime.title?.romaji || 'Anime');
          setEpisodeTotal(d.anime.episodes ?? null);
          setOfficialLinks(pickOfficialLinks(d.anime.externalLinks ?? []));
        }
      })
      .catch(() => { /* soft fail */ });
  }, [animeId, effectiveSeasonId]);

  // ── Auto-next countdown cleanup ────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (countdownRef.current) window.clearInterval(countdownRef.current);
      if (progressSaveRef.current) window.clearInterval(progressSaveRef.current);
    };
  }, []);

  // ── Save progress to server if logged in ──────────────────────────────────
  const persistServerProgress = useCallback(
    (position: number, duration: number, completed: boolean) => {
      if (!user) return;
      void fetch('/api/anime/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user.uid,
          anime_id: Number(animeId),
          season_anime_id: seasonAnimeId,
          episode_number: episodeNumber,
          position_seconds: position,
          duration_seconds: duration,
          completed,
        }),
      }).catch(() => { /* silent */ });
    },
    [user, animeId, seasonAnimeId, episodeNumber]
  );

  // ── Handle time updates from player (called via progress-bar or events) ───
  // We simulate this via a periodic check; the NovaVideoPlayer doesn't expose
  // onTimeUpdate prop directly, so we hook into the DOM video element events
  // through a MutationObserver technique. For now we save every 10s via our
  // own polling approach triggered by the page visibility.
  //
  // A simpler approach: add an invisible timeupdate listener on the video element.
  const videoContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (progressSaveRef.current) window.clearInterval(progressSaveRef.current);
    progressSaveRef.current = window.setInterval(() => {
      const video = videoContainerRef.current?.querySelector('video');
      if (!video || !video.duration || video.paused) return;
      const position = video.currentTime;
      const duration = video.duration;
      const completed = duration > 0 && position / duration > 0.9;
      const prog: EpisodeProgress = { position, duration, completed };
      saveProgress(animeId, episodeNumber, prog);
      persistServerProgress(position, duration, completed);
    }, 10000);
    return () => {
      if (progressSaveRef.current) window.clearInterval(progressSaveRef.current);
    };
  }, [animeId, episodeNumber, persistServerProgress]);

  // ── Auto-next when video ends ──────────────────────────────────────────────
  const hasNextEpisode = episodeTotal !== null ? episodeNumber < episodeTotal : episodeNumber < 9999;

  const startAutoNextCountdown = useCallback(() => {
    if (!hasNextEpisode) return;
    setAutoNextCountdown(5);
    if (countdownRef.current) window.clearInterval(countdownRef.current);
    countdownRef.current = window.setInterval(() => {
      setAutoNextCountdown((prev) => {
        if (prev === null || prev <= 1) {
          window.clearInterval(countdownRef.current!);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  }, [hasNextEpisode]);

  // When countdown reaches null after starting (i.e. completed), navigate
  const autoNextFiredRef = useRef(false);
  useEffect(() => {
    if (autoNextCountdown === null && autoNextFiredRef.current) {
      autoNextFiredRef.current = false;
      navigateEpisode(episodeNumber + 1);
    }
  });

  // Listen for video ended event to trigger auto-next
  useEffect(() => {
    const container = videoContainerRef.current;
    if (!container) return;
    const onEnded = () => {
      saveProgress(animeId, episodeNumber, { position: 0, duration: 0, completed: true });
      persistServerProgress(0, 0, true);
      autoNextFiredRef.current = true;
      startAutoNextCountdown();
    };
    const video = container.querySelector('video');
    if (video) video.addEventListener('ended', onEnded);
    return () => {
      video?.removeEventListener('ended', onEnded);
    };
  });

  // ── Navigation helpers ────────────────────────────────────────────────────
  function episodeWatchUrl(ep: number) {
    const base = `/anime/${animeId}/watch/${ep}`;
    return seasonAnimeId ? `${base}?season=${seasonAnimeId}` : base;
  }

  function navigateEpisode(ep: number) {
    navigate(episodeWatchUrl(ep));
  }

  const cancelAutoNext = () => {
    if (countdownRef.current) window.clearInterval(countdownRef.current);
    setAutoNextCountdown(null);
    autoNextFiredRef.current = false;
  };

  // ── Derived values ────────────────────────────────────────────────────────
  const activeSource = sources.find((s) => s.id === selectedSourceId) ?? sources[0] ?? null;
  const activePlayable: NovaPlayableVideo | null = activeSource ? sourceToPlayable(activeSource) : null;
  const activeSubtitles = activeSource ? (subtitles[activeSource.id] ?? []) : [];

  // Direct file sources can be saved offline through the server-side proxy.
  const episodeDownloadHref =
    activeSource && (activeSource.source_type === 'mp4' || activeSource.source_type === 'webm')
      ? `/api/anime/${encodeURIComponent(animeId)}/download/${episodeNumber}?source=${encodeURIComponent(activeSource.id)}`
      : null;

  const savedProgress = loadProgress(animeId, episodeNumber);
  const progressPct = savedProgress && savedProgress.duration > 0
    ? Math.min(100, Math.round((savedProgress.position / savedProgress.duration) * 100))
    : 0;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-5">
      {/* Back link */}
      <div className="flex items-center justify-between gap-3">
        <Link
          to={`/anime/${animeId}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{animeTitleDisplay}</span>
        </Link>

        <button
          type="button"
          onClick={() => setEpisodeListOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <List className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Episodes</span>
        </button>
      </div>

      <div className={`grid gap-6 ${episodeListOpen ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
        {/* ── Main player column ────────────────────────────────────────── */}
        <div className={episodeListOpen ? 'lg:col-span-8 xl:col-span-9' : 'col-span-1'}>

          {/* Episode header */}
          <div className="mb-3 space-y-1">
            <h1 className="font-display text-lg sm:text-2xl font-bold text-slate-900 dark:text-white">
              Episode {episodeNumber}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {animeTitleDisplay}
              {episodeTotal ? ` · ${episodeNumber} / ${episodeTotal}` : ''}
            </p>
          </div>

          {/* Source selector */}
          {sources.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {sources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSelectedSourceId(src.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                    selectedSourceId === src.id
                      ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                  }`}
                >
                  {src.source_type.toUpperCase()}{src.quality ? ` ${src.quality}` : ''}{' '}
                  {src.language !== 'ja' ? `[${src.language.toUpperCase()}]` : ''}
                </button>
              ))}
            </div>
          )}

          {/* Player / loading / error */}
          {sourcesLoading ? (
            <div className="aspect-video rounded-2xl bg-[#07090F] border border-slate-800 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-8 h-8 text-blue-400 animate-spin" aria-hidden="true" />
              <p className="text-xs text-slate-400">Loading video sources…</p>
            </div>
          ) : sourcesError ? (
            <div className="aspect-video rounded-2xl bg-[#07090F] border border-red-900/40 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertCircle className="w-8 h-8 text-red-400" aria-hidden="true" />
              <p className="text-sm font-semibold text-white">Could not load sources</p>
              <p className="text-xs text-slate-400 max-w-sm">{sourcesError}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-1 px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-semibold text-white hover:bg-slate-700 transition-colors"
              >
                Retry
              </button>
            </div>
          ) : activePlayable === null ? (
            <div className="aspect-video rounded-2xl bg-[#07090F] border border-slate-800 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Film className="w-10 h-10 text-slate-600" aria-hidden="true" />
              <p className="text-sm font-semibold text-white">Episode not available</p>
              <p className="text-xs text-slate-400 max-w-sm leading-relaxed">
                No licensed video source has been configured for Episode {episodeNumber} yet.
                Watch it officially on one of these services, or check back later.
              </p>
              {officialLinks.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2">
                  {officialLinks.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-blue-500 hover:text-blue-400 transition-colors"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      <span>{link.site || 'Official source'}</span>
                    </a>
                  ))}
                </div>
              )}
              <Link
                to={`/anime/${animeId}`}
                className="mt-1 px-3 py-1.5 rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                Back to Anime Page
              </Link>
            </div>
          ) : (
            <div ref={videoContainerRef}>
              <NovaVideoPlayer
                video={{
                  ...activePlayable,
                  title: `${animeTitleDisplay} — Episode ${episodeNumber}`,
                }}
                autoPlayOnUserSelect={true}
                compact={false}
              />
            </div>
          )}

          {/* Subtitle tracks info */}
          {activeSubtitles.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2 items-center">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Subtitles:</span>
              {activeSubtitles.map((sub) => (
                <span
                  key={sub.id}
                  className="px-2 py-0.5 rounded-full border border-slate-300 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300"
                >
                  {sub.label} ({sub.format.toUpperCase()})
                </span>
              ))}
            </div>
          )}

          {/* Progress bar */}
          {progressPct > 0 && progressPct < 100 && (
            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1 h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-blue-500" style={{ width: `${progressPct}%` }} />
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums">{progressPct}% watched</span>
            </div>
          )}

          {/* Prev / Next nav */}
          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={episodeNumber <= 1}
              onClick={() => navigateEpisode(episodeNumber - 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Previous Episode</span>
            </button>

            {episodeDownloadHref && (
              <a
                href={episodeDownloadHref}
                download
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-emerald-500/60 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download</span>
              </a>
            )}

            {hasNextEpisode && (
              <button
                type="button"
                onClick={() => navigateEpisode(episodeNumber + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                <span>Next Episode</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* ── Episode list sidebar ──────────────────────────────────────── */}
        {episodeListOpen && (
          <aside className="lg:col-span-4 xl:col-span-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11151E] overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Episodes</h2>
                <button
                  type="button"
                  onClick={() => setEpisodeListOpen(false)}
                  className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors"
                  aria-label="Close episode list"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {episodeTotal ? (
                <ol className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {Array.from({ length: episodeTotal }, (_, i) => i + 1).map((ep) => {
                    const epProg = loadProgress(animeId, ep);
                    const epPct = epProg && epProg.duration > 0
                      ? Math.min(100, Math.round((epProg.position / epProg.duration) * 100))
                      : 0;
                    const isCurrent = ep === episodeNumber;
                    return (
                      <li key={ep}>
                        <Link
                          to={episodeWatchUrl(ep)}
                          className={`flex items-center gap-3 p-3 hover:bg-slate-50 dark:hover:bg-slate-900/60 transition-colors ${
                            isCurrent ? 'bg-blue-500/8 dark:bg-blue-500/10' : ''
                          }`}
                        >
                          <span
                            className={`flex h-9 w-12 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${
                              isCurrent
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-900 text-white dark:bg-slate-800'
                            }`}
                          >
                            {isCurrent ? <Play className="w-3 h-3" fill="currentColor" /> : ep}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-medium text-slate-900 dark:text-white">
                              Episode {ep}
                            </span>
                            {epPct > 0 && (
                              <span className="mt-1 block h-1 overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                                <span
                                  className="block h-full bg-blue-500"
                                  style={{ width: `${epPct}%` }}
                                />
                              </span>
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  Episode count unavailable.
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* ── Auto-next countdown overlay ──────────────────────────────────── */}
      {autoNextCountdown !== null && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 end-6 z-50 flex items-center gap-3 rounded-xl border border-slate-700 bg-[#0B0F17] px-4 py-3 shadow-xl"
        >
          <SkipForward className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
          <span className="text-xs text-slate-200">
            Next episode in <strong className="text-white tabular-nums">{autoNextCountdown}s</strong>
          </span>
          <button
            type="button"
            onClick={cancelAutoNext}
            className="ms-1 p-1 rounded text-slate-400 hover:text-white transition-colors"
            aria-label="Cancel auto-next"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── Restore position notice ───────────────────────────────────────── */}
      {restoredPosition !== null && restoredPosition > 5 && activePlayable !== null && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-blue-500/30 bg-blue-500/8 p-3 flex items-center justify-between gap-3 text-xs text-blue-600 dark:text-blue-300"
        >
          <span>
            Resuming from <strong className="tabular-nums">{Math.floor(restoredPosition / 60)}:{String(Math.floor(restoredPosition % 60)).padStart(2, '0')}</strong>
          </span>
          <button
            type="button"
            onClick={() => setRestoredPosition(null)}
            className="shrink-0 p-0.5 rounded hover:bg-blue-500/20 transition-colors"
            aria-label="Dismiss"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};
