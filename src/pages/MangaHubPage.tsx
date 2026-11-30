import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, BookOpen, Search } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { usePageMeta } from '../hooks/usePageMeta';

interface MangaItem {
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

interface TagItem {
  id: string;
  name: string;
  group: string;
}

const TYPES = [
  { id: '', label: 'All Types' },
  { id: 'manga', label: 'Manga' },
  { id: 'manhwa', label: 'Manhwa' },
  { id: 'manhua', label: 'Manhua' },
];

const SORTS = [
  { id: 'popular', label: 'Popular' },
  { id: 'latest', label: 'Latest Update' },
  { id: 'rating', label: 'Top Rated' },
];

const STATUSES = [
  { id: '', label: 'Any Status' },
  { id: 'ongoing', label: 'Ongoing' },
  { id: 'completed', label: 'Completed' },
  { id: 'hiatus', label: 'Hiatus' },
];

function statusLabel(status: string | null): string | null {
  if (!status) return null;
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export const MangaHubPage: React.FC = () => {
  usePageMeta(
    'Manga & Manhwa Hub — NOVA',
    'Browse manga, manhwa, and manhua with genre filters, scanlation language selection, and in-platform chapter reading.',
    '/manga'
  );

  const { t } = useLanguage();
  const [sort, setSort] = useState('popular');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [genre, setGenre] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<MangaItem[]>([]);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());

  // Genre catalog (loaded once; a failure must never break the grid)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/manga/tags')
      .then(async (r) => {
        const data = (await r.json()) as { tags?: TagItem[]; error?: string };
        if (!r.ok) throw new Error(data.error || 'Failed to load genres.');
        if (!cancelled) setTags(data.tags ?? []);
      })
      .catch(() => {
        /* filters stay usable without genres */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    const params = new URLSearchParams({ sort, page: String(page) });
    if (type) params.set('type', type);
    if (status) params.set('status', status);
    if (genre) params.set('genres', genre);
    if (activeQuery) params.set('q', activeQuery);

    fetch(`/api/manga/discover?${params.toString()}`)
      .then(async (r) => {
        const data = (await r.json()) as {
          items?: MangaItem[];
          hasNextPage?: boolean;
          error?: string;
        };
        if (!r.ok) throw new Error(data.error || 'Failed to load the manga catalog.');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setItems(data.items ?? []);
        setHasNextPage(Boolean(data.hasNextPage));
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach MangaDex.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sort, type, status, genre, activeQuery, page]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setActiveQuery(searchInput.trim());
  };

  const resetFilters = () => {
    setType('');
    setStatus('');
    setGenre('');
    setSearchInput('');
    setActiveQuery('');
    setPage(1);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 lg:px-8 py-8 space-y-8">
      <header className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          {t('mangaHeading')}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('mangaSubheading')}</p>
      </header>

      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#11151E] border border-slate-200 dark:border-slate-800">
            {SORTS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSort(s.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  sort === s.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by type"
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11151E] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            {TYPES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11151E] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            {STATUSES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by genre"
            value={genre}
            onChange={(e) => {
              setGenre(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11151E] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            <option value="">All Genres</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.name}>
                {tag.name}
              </option>
            ))}
          </select>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full lg:w-80">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search manga titles..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11151E] ps-9 pe-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            {t('searchBtn')}
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 flex items-center gap-2.5 text-xs text-red-600 dark:text-red-400">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="space-y-2.5">
              <div className="aspect-[3/4] rounded-xl bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11151E] p-12 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-900 dark:text-white">No titles matched those filters</p>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Reset all filters
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            {items.map((manga) => {
              const showFallback = !manga.coverUrl || failedImages.has(manga.id);
              const metaParts = [
                statusLabel(manga.status),
                manga.year ? String(manga.year) : null,
                manga.lastChapter ? `Ch. ${manga.lastChapter}` : null,
              ].filter(Boolean);

              return (
                <Link key={manga.id} to={`/manga/${manga.id}`} className="group flex flex-col space-y-2.5">
                  <div className="relative aspect-[3/4] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
                    {showFallback ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-slate-800 to-slate-950">
                        <BookOpen className="w-7 h-7 text-slate-500 mb-2" aria-hidden="true" />
                        <span className="text-xs text-slate-300 line-clamp-2">{manga.title}</span>
                      </div>
                    ) : (
                      <img
                        src={manga.coverUrl as string}
                        alt={manga.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() => setFailedImages((prev) => new Set(prev).add(manga.id))}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    )}
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors leading-snug">
                      {manga.title}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {metaParts.join(' · ') || 'Manga'}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {t('previousPage')}
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{page}</span>
            <button
              type="button"
              disabled={!hasNextPage}
              onClick={() => setPage((p) => p + 1)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {t('nextPage')}
            </button>
          </div>
        </>
      )}
    </div>
  );
};
