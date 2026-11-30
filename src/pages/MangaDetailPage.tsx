import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Languages,
  Loader2,
  Play,
  Star,
  Users,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import { loadMangaProgress, type MangaProgress } from '../lib/mangaProgress';

interface MangaSummary {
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

interface MangaChapter {
  id: string;
  chapter: string | null;
  volume: string | null;
  title: string | null;
  language: string;
  pages: number;
  publishAt: string | null;
  externalUrl: string | null;
}

interface MangaDetailResponse {
  manga: MangaSummary;
  authors: string[];
  artists: string[];
  availableLanguages: string[];
  statistics: { rating: number | null; follows: number | null };
}

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  ar: 'العربية',
  'pt-br': 'Português (BR)',
  fr: 'Français',
  es: 'Español',
  de: 'Deutsch',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  ru: 'Русский',
  tr: 'Türkçe',
  ja: '日本語',
  ko: '한국어',
  'zh-hk': '繁體中文',
  vi: 'Tiếng Việt',
  th: 'ไทย',
  pl: 'Polski',
};

function languageLabel(code: string): string {
  return LANGUAGE_LABELS[code] ?? code.toUpperCase();
}

function chapterLabel(chapter: MangaChapter): string {
  if (chapter.chapter) return `Ch. ${chapter.chapter}`;
  if (chapter.title) return chapter.title;
  return 'Oneshot';
}

export const MangaDetailPage: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();

  const [detail, setDetail] = useState<MangaDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [chaptersError, setChaptersError] = useState<string | null>(null);
  const [language, setLanguage] = useState('en');

  const [progress, setProgress] = useState<MangaProgress | null>(null);
  const [coverFailed, setCoverFailed] = useState(false);

  usePageMeta(
    detail ? `${detail.manga.title} — NOVA Manga` : 'Manga — NOVA',
    detail?.manga.description?.slice(0, 155) || 'Read manga and manhwa chapters inside NOVA.',
    `/manga/${id}`
  );

  // ── Detail ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    fetch(`/api/manga/${encodeURIComponent(id)}`)
      .then(async (r) => {
        const data = (await r.json()) as MangaDetailResponse & { error?: string };
        if (!r.ok) throw new Error(data.error || 'Failed to load manga details.');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        const saved = loadMangaProgress(id);
        setProgress(saved);
        const preferred = data.availableLanguages.includes('en')
          ? 'en'
          : data.availableLanguages[0] ?? 'en';
        setLanguage(preferred);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : 'Failed to load manga details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  // ── Chapters for the selected scanlation language ─────────────────────────
  useEffect(() => {
    if (!id || !language) return;
    let cancelled = false;
    setChaptersLoading(true);
    setChaptersError(null);

    fetch(`/api/manga/${encodeURIComponent(id)}/chapters?langs=${encodeURIComponent(language)}`)
      .then(async (r) => {
        const data = (await r.json()) as { chapters?: MangaChapter[]; error?: string };
        if (!r.ok) throw new Error(data.error || 'Failed to load chapters.');
        return data;
      })
      .then((data) => {
        if (!cancelled) setChapters(data.chapters ?? []);
      })
      .catch((err) => {
        if (!cancelled) setChaptersError(err instanceof Error ? err.message : 'Failed to load chapters.');
      })
      .finally(() => {
        if (!cancelled) setChaptersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id, language]);

  const availableLanguages = useMemo(() => {
    if (!detail) return ['en'];
    const set = new Set<string>(detail.availableLanguages);
    if (chapters.length > 0) for (const c of chapters) set.add(c.language);
    return Array.from(set).slice(0, 12);
  }, [detail, chapters]);

  const firstChapter = chapters[0] ?? null;
  const resumeChapter = progress ? chapters.find((c) => c.id === progress.chapterId) ?? null : null;
  const readTarget = resumeChapter ?? firstChapter;

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 lg:px-8 py-8 space-y-5">
        <div className="flex flex-col sm:flex-row gap-6">
          <div className="h-72 w-52 shrink-0 rounded-xl bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
          <div className="flex-1 space-y-3">
            <div className="h-8 w-2/3 rounded-lg bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
            <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
            <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (errorMsg || !detail) {
    return (
      <div className="max-w-6xl mx-auto px-4 lg:px-8 py-12">
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-8 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-red-500 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Could not load this title</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">{errorMsg}</p>
          <Link
            to="/manga"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Manga Hub
          </Link>
        </div>
      </div>
    );
  }

  const { manga, authors, artists, statistics } = detail;
  const metaParts = [
    manga.status ? manga.status.charAt(0).toUpperCase() + manga.status.slice(1) : null,
    manga.year ? String(manga.year) : null,
    manga.demographic ? manga.demographic.toUpperCase() : null,
    manga.lastChapter ? `${manga.lastChapter} chapters` : null,
  ].filter(Boolean);

  return (
    <div className="max-w-6xl mx-auto px-4 lg:px-8 py-8 space-y-8">
      <Link
        to="/manga"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Manga &amp; Manhwa</span>
      </Link>

      {/* ── Title card ─────────────────────────────────────────────────── */}
      <section className="flex flex-col sm:flex-row gap-6">
        <div className="h-72 w-52 shrink-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900">
          {manga.coverUrl && !coverFailed ? (
            <img
              src={manga.coverUrl}
              alt={manga.title}
              referrerPolicy="no-referrer"
              onError={() => setCoverFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-800 to-slate-950">
              <BookOpen className="h-8 w-8 text-slate-500" aria-hidden="true" />
              <span className="px-3 text-center text-xs text-slate-300 line-clamp-2">{manga.title}</span>
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              {manga.title}
            </h1>
            {manga.altTitles.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{manga.altTitles.join(' · ')}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
            {statistics.rating !== null && (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                <Star className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
                {statistics.rating.toFixed(1)}
              </span>
            )}
            {statistics.follows !== null && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {statistics.follows.toLocaleString()} follows
              </span>
            )}
            {metaParts.map((part) => (
              <span
                key={part}
                className="rounded-full border border-slate-200 px-2.5 py-1 text-[11px] font-medium dark:border-slate-700"
              >
                {part}
              </span>
            ))}
          </div>

          {(authors.length > 0 || artists.length > 0) && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {authors.length > 0 && <span>Story: {authors.join(', ')}</span>}
              {authors.length > 0 && artists.length > 0 && ' · '}
              {artists.length > 0 && <span>Art: {artists.join(', ')}</span>}
            </p>
          )}

          {manga.genres.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {manga.genres.slice(0, 8).map((genre) => (
                <span
                  key={genre}
                  className="rounded-lg bg-blue-500/10 px-2.5 py-1 text-[11px] font-medium text-blue-600 dark:text-blue-400"
                >
                  {genre}
                </span>
              ))}
            </div>
          )}

          {manga.description && (
            <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {manga.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {readTarget ? (
              <Link
                to={`/manga/${manga.id}/read/${readTarget.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
              >
                <Play className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
                {resumeChapter
                  ? `Continue ${chapterLabel(resumeChapter)}${progress && progress.page > 1 ? ` · p.${progress.page}` : ''}`
                  : 'Start Reading'}
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                No chapters in {languageLabel(language)}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* ── Chapters ───────────────────────────────────────────────────── */}
      <section className="space-y-4" aria-labelledby="chapters-heading">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2 id="chapters-heading" className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Chapters
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {chapters.length > 0
                ? `${chapters.length} chapter${chapters.length === 1 ? '' : 's'} available in ${languageLabel(language)}`
                : 'Chapter list loads from MangaDex scanlations'}
            </p>
          </div>

          {availableLanguages.length > 1 && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <Languages className="h-3.5 w-3.5" aria-hidden="true" />
              <select
                aria-label="Scanlation language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#11151E] dark:text-slate-100"
              >
                {availableLanguages.map((code) => (
                  <option key={code} value={code}>
                    {languageLabel(code)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {chaptersLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 dark:border-slate-800 dark:bg-[#11151E]">
            <Loader2 className="h-5 w-5 animate-spin text-blue-500" aria-hidden="true" />
            <span className="text-xs text-slate-500">Loading chapters…</span>
          </div>
        ) : chaptersError ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-600 dark:text-red-400">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{chaptersError}</span>
          </div>
        ) : chapters.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#11151E]">
            <BookOpen className="mx-auto mb-2 h-7 w-7 text-slate-400" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              No chapters found in {languageLabel(language)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Try another scanlation language above.</p>
          </div>
        ) : (
          <ol className="max-h-[36rem] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#11151E]">
            {chapters.map((chapter) => {
              const isCurrent = progress?.chapterId === chapter.id;
              return (
                <li key={chapter.id}>
                  <Link
                    to={`/manga/${manga.id}/read/${chapter.id}`}
                    className="flex items-center gap-4 p-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/60"
                  >
                    <span
                      className={`flex h-10 w-14 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${
                        isCurrent ? 'bg-blue-600 text-white' : 'bg-slate-900 text-white dark:bg-slate-800'
                      }`}
                    >
                      {chapter.chapter ? `#${chapter.chapter}` : <BookOpen className="h-3.5 w-3.5" />}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-slate-900 dark:text-white">
                        {chapterLabel(chapter)}
                        {chapter.title ? ` — ${chapter.title}` : ''}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        {chapter.pages > 0 ? `${chapter.pages} pages` : 'Pages unknown'}
                        {chapter.volume ? ` · Vol. ${chapter.volume}` : ''}
                        {isCurrent && progress ? ` · last read p.${progress.page}` : ''}
                      </span>
                    </span>

                    <span className="shrink-0 text-[11px] font-medium text-blue-500 dark:text-blue-400">Read</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
};
