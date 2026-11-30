import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Loader2,
  Play,
  Search,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { useAuth } from '../lib/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { usePageMeta } from '../hooks/usePageMeta';
import { NovaVideoPlayer } from '../components/NovaVideoPlayer';

interface AnimeDetail {
  id: number;
  title: { romaji: string; english: string | null; native: string | null };
  coverImage: { extraLarge: string | null; large: string | null };
  bannerImage: string | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  duration: number | null;
  season: string | null;
  seasonYear: number | null;
  averageScore: number | null;
  popularity: number | null;
  source: string | null;
  genres: string[];
  description: string | null;
  siteUrl: string;
  trailer: { id: string; site: string } | null;
  studios: { nodes: Array<{ id: number; name: string }> };
  characters: {
    edges: Array<{
      role: string;
      node: { id: number; name: { full: string }; image: { medium: string | null } };
      voiceActors: Array<{ id: number; name: { full: string } }>;
    }>;
  };
  relations: {
    edges: Array<{
      relationType: string;
      node: {
        id: number;
        title: { romaji: string; english: string | null };
        format: string | null;
        status: string | null;
        episodes: number | null;
        season: string | null;
        seasonYear: number | null;
        type: string;
        coverImage: { medium: string | null };
      };
    }>;
  };
  recommendations: {
    nodes: Array<{
      mediaRecommendation: {
        id: number;
        title: { romaji: string; english: string | null };
        format: string | null;
        averageScore: number | null;
        episodes: number | null;
        coverImage: { large: string | null };
      } | null;
    }>;
  };
}

interface EpisodeVideoSource {
  id: string;
  source_type: 'mp4' | 'webm' | 'hls' | 'youtube' | 'vimeo' | 'dailymotion' | 'embed';
  url: string;
  quality: string | null;
  language: string;
}

function episodeSourceToPlayable(source: EpisodeVideoSource) {
  let providerHint: 'youtube' | 'vimeo' | 'dailymotion' | undefined;
  if (source.source_type === 'youtube') providerHint = 'youtube';
  else if (source.source_type === 'vimeo') providerHint = 'vimeo';
  else if (source.source_type === 'dailymotion') providerHint = 'dailymotion';
  return { id: source.id, title: 'Episode', url: source.url, providerHint };
}

export const AnimeDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [anime, setAnime] = useState<AnimeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const [showTrailer, setShowTrailer] = useState(false);
  const [selectedSeasonId, setSelectedSeasonId] = useState<number | null>(null);
  const [episodeQuery, setEpisodeQuery] = useState('');
  const [episodeOrder, setEpisodeOrder] = useState<'asc' | 'desc'>('asc');
  const [watchProgress, setWatchProgress] = useState<Record<string, number>>({});

  // Inline episode playback (watch from this page instead of navigating away)
  const [inlineEpisode, setInlineEpisode] = useState<number | null>(null);
  const [inlineSources, setInlineSources] = useState<EpisodeVideoSource[]>([]);
  const [inlineSourceId, setInlineSourceId] = useState<string | null>(null);
  const [inlineLoading, setInlineLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  const displayTitle = anime ? anime.title.english || anime.title.romaji : 'Anime Details';
  usePageMeta(
    `${displayTitle} — NOVA Anime Hub`,
    anime?.description?.replace(/<[^>]+>/g, '').slice(0, 155) || 'Explore anime cast, studios, synopsis, and recommendations on NOVA.',
    `/anime/${id ?? ''}`
  );

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setErrorMsg(null);
    setCoverFailed(false);
    setShowTrailer(false);

    fetch(`/api/anime/${encodeURIComponent(id)}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed to load anime details.');
        return data as { anime: AnimeDetail };
      })
      .then((data) => setAnime(data.anime))
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to load anime.'))
      .finally(() => setLoading(false));
  }, [id]);

  const relatedSeasons = (anime?.relations.edges ?? [])
    .filter(({ node, relationType }) => node.type === 'ANIME' && /SEQUEL|PREQUEL|PARENT|SIDE_STORY|ALTERNATIVE/.test(relationType))
    .map(({ node }) => node);
  const seasons = anime
    ? [
        { id: anime.id, title: { romaji: anime.title.romaji, english: anime.title.english }, format: anime.format, status: anime.status, episodes: anime.episodes, season: anime.season, seasonYear: anime.seasonYear, coverImage: { medium: anime.coverImage.large } },
        ...relatedSeasons,
      ].filter((season, index, all) => all.findIndex((item) => item.id === season.id) === index)
      .sort((a, b) => (a.seasonYear ?? 9999) - (b.seasonYear ?? 9999) || a.id - b.id)
    : [];
  const activeSeason = seasons.find((season) => season.id === (selectedSeasonId ?? anime?.id)) ?? seasons[0];
  const episodeTotal = activeSeason?.episodes;
  const episodes = episodeTotal && episodeTotal > 0
    ? Array.from({ length: episodeTotal }, (_, index) => index + 1)
    : [];
  const visibleEpisodes = episodes
    .filter((episode) => !episodeQuery || `episode ${episode}`.includes(episodeQuery.trim().toLowerCase()) || String(episode).includes(episodeQuery.trim()))
    .sort((a, b) => episodeOrder === 'asc' ? a - b : b - a);

  useEffect(() => {
    if (!anime) return;
    // Load progress using new per-episode keys: nova-watch-progress:{animeId}:{episode}
    const progress: Record<string, number> = {};
    if (episodeTotal && episodeTotal > 0) {
      for (let ep = 1; ep <= Math.min(episodeTotal, 500); ep++) {
        try {
          const raw = localStorage.getItem(`nova-watch-progress:${anime.id}:${ep}`);
          if (raw) {
            const parsed = JSON.parse(raw) as { position?: number; duration?: number; completed?: boolean };
            if (parsed.duration && parsed.duration > 0) {
              progress[String(ep)] = Math.min(100, Math.round((parsed.position ?? 0) / parsed.duration * 100));
            }
          }
        } catch { /* ignore */ }
      }
    }
    // Also fall back to legacy key
    try {
      const legacy = JSON.parse(localStorage.getItem(`nova-anime-progress:${anime.id}`) || '{}') as Record<string, number>;
      for (const [k, v] of Object.entries(legacy)) {
        if (!(k in progress)) progress[k] = v as number;
      }
    } catch { /* ignore */ }
    setWatchProgress(progress);
  }, [anime, episodeTotal]);

  // Find the last episode with meaningful progress for "Continue Watching"
  const continueEpisode = anime ? (() => {
    let best: number | null = null;
    for (const [epStr, pct] of Object.entries(watchProgress)) {
      const ep = Number(epStr);
      if (pct > 5 && pct < 95) {
        if (best === null || ep > best) best = ep;
      }
    }
    return best;
  })() : null;

  const selectEpisode = (episode: number) => {
    // Navigate to watch page instead of inline player
    if (!anime) return;
    const seasonParam = activeSeason && activeSeason.id !== anime.id ? `?season=${activeSeason.id}` : '';
    navigate(`/anime/${anime.id}/watch/${episode}${seasonParam}`);
  };

  const seasonQueryFor = (animeId: number) =>
    activeSeason && activeSeason.id !== animeId ? `?season=${activeSeason.id}` : '';

  /** Load this episode's sources and play them inside the detail page. */
  const playInline = (episode: number) => {
    if (!anime) return;
    setInlineEpisode(episode);
    setInlineSources([]);
    setInlineSourceId(null);
    setInlineError(null);
    setInlineLoading(true);
    setDownloadNotice(null);

    fetch(`/api/anime/${anime.id}/sources/${episode}${seasonQueryFor(anime.id)}`)
      .then(async (resp) => {
        const data = (await resp.json()) as { sources?: EpisodeVideoSource[]; error?: string };
        if (!resp.ok) throw new Error(data.error || 'Failed to load sources.');
        const srcs = data.sources ?? [];
        setInlineSources(srcs);
        if (srcs[0]) setInlineSourceId(srcs[0].id);
      })
      .catch((err) => setInlineError(err instanceof Error ? err.message : 'Failed to load sources.'))
      .finally(() => setInlineLoading(false));
  };

  /** Start an offline download for the first direct MP4/WebM source of an episode. */
  const downloadEpisode = async (episode: number) => {
    if (!anime) return;
    setDownloadNotice(null);
    try {
      const resp = await fetch(`/api/anime/${anime.id}/sources/${episode}${seasonQueryFor(anime.id)}`);
      const data = (await resp.json()) as { sources?: EpisodeVideoSource[]; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Failed to load sources.');

      const direct = (data.sources ?? []).find(
        (s) => s.source_type === 'mp4' || s.source_type === 'webm'
      );
      if (!direct) {
        setDownloadNotice(`No direct file is available for Episode ${episode} — open the episode page to watch it.`);
        return;
      }

      const anchor = document.createElement('a');
      anchor.href = `/api/anime/${anime.id}/download/${episode}?source=${encodeURIComponent(direct.id)}`;
      anchor.download = '';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err) {
      setDownloadNotice(err instanceof Error ? err.message : 'Download failed to start.');
    }
  };

  const inlineActiveSource = inlineSources.find((s) => s.id === inlineSourceId) ?? inlineSources[0] ?? null;
  const inlineActivePlayable = inlineActiveSource ? episodeSourceToPlayable(inlineActiveSource) : null;

  useEffect(() => {
    if (!user || !id) {
      setIsBookmarked(false);
      return;
    }
    const path = `users/${user.uid}/animeBookmarks/${id}`;
    getDoc(doc(db, 'users', user.uid, 'animeBookmarks', id))
      .then((snap) => setIsBookmarked(snap.exists()))
      .catch((err) => handleFirestoreError(err, OperationType.GET, path));
  }, [user, id]);

  const toggleBookmark = async () => {
    if (!user || !user.emailVerified || !anime) return;
    const idStr = String(anime.id);
    const path = `users/${user.uid}/animeBookmarks/${idStr}`;
    const ref = doc(db, 'users', user.uid, 'animeBookmarks', idStr);
    try {
      if (isBookmarked) {
        await deleteDoc(ref);
        setIsBookmarked(false);
      } else {
        const payload: Record<string, unknown> = {
          userId: user.uid,
          animeId: anime.id,
          title: (anime.title.english || anime.title.romaji).slice(0, 255),
          format: (anime.format || 'TV').slice(0, 32),
          createdAt: serverTimestamp(),
        };
        if (anime.coverImage.large) payload.coverImage = anime.coverImage.large.slice(0, 500);
        if (typeof anime.episodes === 'number') payload.episodes = anime.episodes;
        if (typeof anime.averageScore === 'number') payload.score = anime.averageScore;
        await setDoc(ref, payload);
        setIsBookmarked(true);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 lg:px-8 py-8 space-y-6">
        <div className="h-56 rounded-xl bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
        <div className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
      </div>
    );
  }

  if (errorMsg || !anime) {
    return (
      <div className="max-w-4xl mx-auto px-4 lg:px-8 py-12 space-y-4">
        <Link
          to="/anime"
          className="inline-flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Anime Hub</span>
        </Link>
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 flex items-center gap-3 text-sm text-red-600 dark:text-red-400">
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{errorMsg || 'Anime entry not found.'}</span>
        </div>
      </div>
    );
  }

  const coverUrl = anime.coverImage.extraLarge || anime.coverImage.large;
  const cleanSynopsis = (anime.description || 'No synopsis available.').replace(/<[^>]+>/g, '');
  const studios = anime.studios.nodes.map((s) => s.name).join(', ') || 'Unknown Studio';

  return (
    <div className="max-w-6xl mx-auto px-4 lg:px-8 py-8 space-y-10">
      <Link
        to="/anime"
        className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Back to Anime Hub</span>
      </Link>

      {/* Header Split */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
        <div className="md:col-span-4 lg:col-span-3">
          <div className="aspect-[3/4] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
            {!coverUrl || coverFailed ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                <Film className="w-8 h-8 text-slate-500 mb-2" aria-hidden="true" />
                <span className="text-xs text-slate-300">{displayTitle}</span>
              </div>
            ) : (
              <img
                src={coverUrl}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                onError={() => setCoverFailed(true)}
                className="w-full h-full object-cover"
              />
            )}
          </div>
        </div>

        <div className="md:col-span-8 lg:col-span-9 space-y-5">
          <div className="space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {[
                anime.format,
                anime.status,
                anime.season && anime.seasonYear ? `${anime.season} ${anime.seasonYear}` : anime.seasonYear,
                anime.episodes ? `${anime.episodes} episodes` : null,
                anime.duration ? `${anime.duration} min` : null,
                anime.averageScore ? `Score ${anime.averageScore}%` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-bold text-slate-900 dark:text-white text-balance">
              {displayTitle}
            </h1>
            {anime.title.native && (
              <p className="text-sm text-slate-500 dark:text-slate-400">{anime.title.native}</p>
            )}
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
            {cleanSynopsis}
          </p>

          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <p>
              <span className="font-semibold text-slate-800 dark:text-slate-200">Studio: </span>
              {studios}
            </p>
            <p>
              <span className="font-semibold text-slate-800 dark:text-slate-200">Genres: </span>
              {anime.genres.join(' · ') || 'N/A'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {user && (
              <button
                type="button"
                onClick={() => void toggleBookmark()}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  isBookmarked
                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" fill={isBookmarked ? 'currentColor' : 'none'} />
                <span>{isBookmarked ? 'Bookmarked' : 'Save Bookmark'}</span>
              </button>
            )}

            <a
              href={anime.siteUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <span>View on AniList</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>

            {anime.trailer && (anime.trailer.site === 'youtube' || anime.trailer.site === 'dailymotion') && (
              <button
                type="button"
                onClick={() => setShowTrailer((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  showTrailer
                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showTrailer ? 'Close Trailer Player' : 'Watch Trailer'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {showTrailer &&
        anime.trailer &&
        (anime.trailer.site === 'youtube' || anime.trailer.site === 'dailymotion') && (
          <NovaVideoPlayer
            video={{
              id: `anime-trailer-${anime.id}`,
              title: `${displayTitle} — Official Trailer`,
              url: anime.trailer.id,
              providerHint: anime.trailer.site,
              channelName: studios,
              thumbnail: anime.bannerImage || coverUrl || undefined,
              description: cleanSynopsis.slice(0, 260),
            }}
            onBack={() => setShowTrailer(false)}
            backLabel="Close Trailer"
            autoPlayOnUserSelect={true}
            compact={true}
          />
        )}

      <section className="space-y-5" aria-labelledby="seasons-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="seasons-heading" className="font-display text-xl font-semibold text-slate-900 dark:text-white">Seasons &amp; Episodes</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Season and episode metadata from AniList. Playback is listed only when a licensed source is configured.</p>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">{seasons.length} {seasons.length === 1 ? 'season' : 'related entries'}</span>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-2" aria-label="Anime seasons">
          {seasons.map((season, index) => (
            <button key={season.id} type="button" onClick={() => setSelectedSeasonId(season.id)} aria-pressed={activeSeason?.id === season.id}
              className={`flex w-56 shrink-0 items-center gap-3 rounded-xl border p-3 text-start transition-colors ${activeSeason?.id === season.id ? 'border-blue-500 bg-blue-500/10' : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#11151E]'}`}>
              {season.coverImage.medium ? <img src={season.coverImage.medium} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-16 w-12 rounded-md object-cover" /> : <div className="flex h-16 w-12 items-center justify-center rounded-md bg-slate-800"><Film className="h-5 w-5 text-slate-500" /></div>}
              <span className="min-w-0"><span className="block text-xs font-semibold text-slate-900 dark:text-white">Season {index + 1}{season.seasonYear ? ` · ${season.seasonYear}` : ''}</span><span className="mt-1 block truncate text-[11px] text-slate-500 dark:text-slate-400">{season.title.english || season.title.romaji}</span><span className="mt-1 block text-[11px] text-slate-500">{season.episodes ? `${season.episodes} episodes` : 'Episode count unavailable'}</span></span>
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#11151E]">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{activeSeason?.title.english || activeSeason?.title.romaji || displayTitle}</h3>
              <p className="mt-1 text-xs text-slate-500">{episodeTotal ? `${episodeTotal} episodes` : 'Episode count unavailable from AniList'}</p>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              {continueEpisode !== null && (
                <button
                  type="button"
                  onClick={() => selectEpisode(continueEpisode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
                >
                  <Play className="h-3 w-3" fill="currentColor" aria-hidden="true" />
                  <span>Continue Ep. {continueEpisode}</span>
                </button>
              )}
              <label className="relative"><Search className="absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"/><input value={episodeQuery} onChange={(event) => setEpisodeQuery(event.target.value)} placeholder="Find episode" aria-label="Search episodes by number" className="w-full rounded-lg border border-slate-300 bg-transparent py-2 ps-9 pe-3 text-xs text-slate-900 dark:border-slate-700 dark:text-white sm:w-40" /></label>
              <button type="button" onClick={() => setEpisodeOrder((order) => order === 'asc' ? 'desc' : 'asc')} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200" aria-label={`Sort episodes ${episodeOrder === 'asc' ? 'descending' : 'ascending'}`}>{episodeOrder === 'asc' ? <ChevronUp className="h-3.5 w-3.5"/> : <ChevronDown className="h-3.5 w-3.5"/>}{episodeOrder === 'asc' ? 'Ascending' : 'Descending'}</button>
            </div>
          </div>

          {downloadNotice && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-700 dark:text-amber-400">
              <span>{downloadNotice}</span>
              <button
                type="button"
                onClick={() => setDownloadNotice(null)}
                aria-label="Dismiss download notice"
                className="shrink-0 rounded p-0.5 hover:bg-amber-500/20"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {inlineEpisode !== null && (
            <div className="mb-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0D1017]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Episode {inlineEpisode} — playing now
                  </h4>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{displayTitle}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    to={`/anime/${anime.id}/watch/${inlineEpisode}${seasonQueryFor(anime.id)}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Full page
                  </Link>
                  <button
                    type="button"
                    onClick={() => setInlineEpisode(null)}
                    aria-label="Close inline player"
                    className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {inlineLoading ? (
                <div className="flex aspect-video items-center justify-center gap-2 rounded-lg bg-[#07090F]">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-400" aria-hidden="true" />
                  <span className="text-[11px] text-slate-400">Loading video sources…</span>
                </div>
              ) : inlineError ? (
                <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-lg bg-[#07090F] p-4 text-center">
                  <AlertCircle className="h-6 w-6 text-red-400" aria-hidden="true" />
                  <p className="text-[11px] text-slate-400">{inlineError}</p>
                </div>
              ) : inlineActivePlayable ? (
                <>
                  {inlineSources.length > 1 && (
                    <div className="flex flex-wrap gap-2">
                      {inlineSources.map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setInlineSourceId(src.id)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            inlineSourceId === src.id
                              ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                              : 'border-slate-300 text-slate-600 hover:border-blue-400 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {src.source_type.toUpperCase()}
                          {src.quality ? ` ${src.quality}` : ''}
                        </button>
                      ))}
                    </div>
                  )}
                  <NovaVideoPlayer
                    video={{ ...inlineActivePlayable, title: `${displayTitle} — Episode ${inlineEpisode}` }}
                    autoPlayOnUserSelect={true}
                    compact={false}
                  />
                </>
              ) : (
                <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-lg bg-[#07090F] p-4 text-center">
                  <Film className="h-7 w-7 text-slate-600" aria-hidden="true" />
                  <p className="text-xs font-semibold text-white">
                    No source configured for Episode {inlineEpisode}
                  </p>
                  <Link
                    to={`/anime/${anime.id}/watch/${inlineEpisode}${seasonQueryFor(anime.id)}`}
                    className="text-[11px] font-semibold text-blue-400 hover:underline"
                  >
                    Open episode page for official links
                  </Link>
                </div>
              )}
            </div>
          )}

          {visibleEpisodes.length ? (
            <ol className="max-h-[34rem] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {visibleEpisodes.map((episode) => {
                const progress = watchProgress[String(episode)] || 0;
                const seasonParam = activeSeason && activeSeason.id !== anime.id ? `?season=${activeSeason.id}` : '';
                return (
                  <li
                    key={episode}
                    className={`flex items-center gap-3 p-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/60 ${
                      inlineEpisode === episode ? 'bg-blue-500/8 dark:bg-blue-500/10' : ''
                    }`}
                  >
                    <Link
                      to={`/anime/${anime.id}/watch/${episode}${seasonParam}`}
                      className="group flex min-w-0 flex-1 items-center gap-4"
                    >
                      <span className="flex h-11 w-16 shrink-0 items-center justify-center rounded-md bg-slate-900 text-xs font-semibold text-white group-hover:bg-blue-700">
                        <Play className="me-1 h-3 w-3"/> {episode}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium text-slate-900 dark:text-white">Episode {episode}</span>
                        <span className="mt-1 block text-[11px] text-slate-500">
                          {progress ? `${Math.round(progress)}% watched` : 'Not watched'}
                        </span>
                        {progress > 0 && (
                          <span className="mt-2 block h-1 overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                            <span className="block h-full bg-blue-500" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}/>
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[11px] font-medium text-blue-500 dark:text-blue-400">Watch</span>
                    </Link>

                    <span className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => playInline(episode)}
                        aria-label={`Play episode ${episode} in this page`}
                        title="Play in this page"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-700"
                      >
                        <Play className="h-3 w-3" fill="currentColor" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadEpisode(episode)}
                        aria-label={`Download episode ${episode}`}
                        title="Download episode"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-600 transition-colors hover:border-emerald-500 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="p-8 text-center text-xs text-slate-500">
              {episodeTotal ? 'No episodes match this search.' : 'AniList does not provide a verified episode list for this entry.'}
            </div>
          )}
        </div>
      </section>

      {/* Characters & Voice Cast */}
      {anime.characters.edges.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Characters &amp; Voice Cast
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {anime.characters.edges.map((edge) => {
              const va = edge.voiceActors[0];
              return (
                <div
                  key={edge.node.id}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11151E] p-3"
                >
                  <div className="w-12 h-14 rounded-lg overflow-hidden bg-slate-800 shrink-0">
                    {edge.node.image.medium && (
                      <img
                        src={edge.node.image.medium}
                        alt={edge.node.name.full}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {edge.node.name.full}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {edge.role}
                      {va ? ` · VA: ${va.name.full}` : ''}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recommendations */}
      {anime.recommendations.nodes.some((n) => n.mediaRecommendation) && (
        <section className="space-y-4">
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Related Recommendations
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {anime.recommendations.nodes.map((n) => {
              const rec = n.mediaRecommendation;
              if (!rec) return null;
              const recTitle = rec.title.english || rec.title.romaji;
              return (
                <Link key={rec.id} to={`/anime/${rec.id}`} className="group space-y-2">
                  <div className="aspect-[3/4] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
                    {rec.coverImage.large && (
                      <img
                        src={rec.coverImage.large}
                        alt={recTitle}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                      />
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 line-clamp-2 group-hover:text-blue-500">
                    {recTitle}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
