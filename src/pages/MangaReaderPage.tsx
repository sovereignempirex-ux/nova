import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  List,
  Settings,
  X,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import { loadMangaProgress, saveMangaProgress } from '../lib/mangaProgress';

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

interface ChapterPayload {
  chapter: MangaChapter;
  mangaId: string | null;
  externalUrl: string | null;
  pages: string[];
  pagesLite: string[];
}

interface ReaderSettings {
  quality: 'data' | 'lite';
  width: 'fit' | 'full';
}

const SETTINGS_KEY = 'nova-manga-reader-settings';

function readSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ReaderSettings;
      if (parsed.quality === 'lite' || parsed.width === 'full') return parsed;
    }
  } catch {
    /* ignore */
  }
  return { quality: 'data', width: 'fit' };
}

function chapterLabel(chapter: MangaChapter): string {
  if (chapter.chapter) return `Ch. ${chapter.chapter}`;
  if (chapter.title) return chapter.title;
  return 'Oneshot';
}

export const MangaReaderPage: React.FC = () => {
  const { id: mangaId = '', chapterId = '' } = useParams<{ id: string; chapterId: string }>();
  const navigate = useNavigate();

  const [payload, setPayload] = useState<ChapterPayload | null>(null);
  const [mangaTitle, setMangaTitle] = useState('Manga');
  const [siblings, setSiblings] = useState<MangaChapter[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<ReaderSettings>(readSettings);
  const [currentPage, setCurrentPage] = useState(1);

  const imgRefs = useRef<Array<HTMLImageElement | null>>([]);
  const restorePageRef = useRef<number | null>(null);
  const restoredRef = useRef(false);

  usePageMeta(
    payload ? `${chapterLabel(payload.chapter)} — ${mangaTitle} — NOVA Manga` : 'Reading — NOVA Manga',
    `Read ${mangaTitle} chapter ${payload?.chapter.chapter ?? ''} inside NOVA with vertical page scrolling.`,
    `/manga/${mangaId}/read/${chapterId}`
  );

  const pages =
    payload && settings.quality === 'lite' && payload.pagesLite.length > 0 ? payload.pagesLite : payload?.pages ?? [];

  const siblingIndex = siblings.findIndex((c) => c.id === chapterId);
  const prevChapter = siblingIndex > 0 ? siblings[siblingIndex - 1] : null;
  const nextChapter = siblingIndex >= 0 && siblingIndex < siblings.length - 1 ? siblings[siblingIndex + 1] : null;
  const chapter = payload?.chapter ?? null;
  const chapterDisplay = chapter ? chapterLabel(chapter) : '';

  // ── Load chapter pages ────────────────────────────────────────────────────
  useEffect(() => {
    if (!chapterId) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setPayload(null);
    setCurrentPage(1);
    imgRefs.current = [];
    restoredRef.current = false;
    restorePageRef.current = loadMangaProgress(mangaId)?.chapterId === chapterId ? (loadMangaProgress(mangaId)?.page ?? null) : null;
    window.scrollTo(0, 0);

    fetch(`/api/manga/chapter/${encodeURIComponent(chapterId)}`)
      .then(async (r) => {
        const data = (await r.json()) as ChapterPayload & { error?: string };
        if (!r.ok) throw new Error(data.error || 'Failed to load this chapter.');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : 'Failed to load this chapter.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chapterId, mangaId]);

  // ── Sibling chapters + manga title (soft failures) ────────────────────────
  useEffect(() => {
    if (!mangaId || !payload) return;
    let cancelled = false;
    const lang = payload.chapter.language || 'en';

    Promise.allSettled([
      fetch(`/api/manga/${encodeURIComponent(mangaId)}/chapters?langs=${encodeURIComponent(lang)}`).then(async (r) =>
        r.ok ? ((await r.json()) as { chapters?: MangaChapter[] }) : { chapters: [] as MangaChapter[] }
      ),
      fetch(`/api/manga/${encodeURIComponent(mangaId)}`).then(async (r) =>
        r.ok ? ((await r.json()) as { manga?: { title?: string } }) : { manga: undefined }
      ),
    ]).then(([chaptersResult, detailResult]) => {
      if (cancelled) return;
      if (chaptersResult.status === 'fulfilled') {
        setSiblings(chaptersResult.value.chapters ?? []);
      }
      if (detailResult.status === 'fulfilled' && detailResult.value.manga?.title) {
        setMangaTitle(detailResult.value.manga.title);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [mangaId, payload]);

  // ── Track the visible page while scrolling ────────────────────────────────
  useEffect(() => {
    if (!payload || pages.length === 0) return;
    const onScroll = () => {
      const refs = imgRefs.current;
      let index = 0;
      for (let i = 0; i < refs.length; i++) {
        const el = refs[i];
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.5) index = i;
      }
      setCurrentPage(index + 1);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [payload, pages.length, settings.quality]);

  // ── Persist reading progress ──────────────────────────────────────────────
  useEffect(() => {
    if (!chapter || pages.length === 0) return;
    saveMangaProgress(mangaId, {
      chapterId,
      chapterLabel: chapterLabel(chapter),
      page: currentPage,
      totalPages: pages.length,
      updatedAt: Date.now(),
    });
  }, [chapter, chapterId, currentPage, mangaId, pages.length]);

  // ── Remember reader settings ──────────────────────────────────────────────
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  // ── Close overlays with Escape ────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleImageLoad = useCallback((index: number) => {
    if (restoredRef.current) return;
    const target = restorePageRef.current;
    if (target && target > 1 && index === target - 1) {
      restoredRef.current = true;
      const el = imgRefs.current[index];
      if (el) el.scrollIntoView({ block: 'start' });
      restorePageRef.current = null;
    } else if (!target || target <= 1) {
      restoredRef.current = true;
    }
  }, []);

  // ── Render states ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-3xl flex-col items-center justify-center gap-3 px-4">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" aria-hidden="true" />
        <p className="text-xs text-slate-500 dark:text-slate-400">Loading chapter pages…</p>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/10 p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-red-500" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Could not open this chapter</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">{errorMsg}</p>
          <Link
            to={`/manga/${mangaId}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to title page
          </Link>
        </div>
      </div>
    );
  }

  if (payload?.externalUrl) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#11151E]">
          <BookOpen className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            This chapter is hosted on an official site
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mangaTitle} · {chapterDisplay} — read it directly from the licensed publisher.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <a
              href={payload.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              Open official chapter
            </a>
            <Link
              to={`/manga/${mangaId}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Back to title page
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      {/* ── Sticky reader bar ─────────────────────────────────────────────── */}
      <div className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-[#090B10]/95">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
          <Link
            to={`/manga/${mangaId}`}
            aria-label="Back to title page"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>

          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">{mangaTitle}</p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {chapterDisplay}
              {chapter?.title ? ` — ${chapter.title}` : ''}
              {pages.length > 0 ? ` · ${currentPage}/${pages.length}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen((v) => !v);
              setDrawerOpen(false);
            }}
            aria-label="Reader settings"
            aria-expanded={settingsOpen}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawerOpen(true);
              setSettingsOpen(false);
            }}
            aria-label="Open chapter list"
            aria-expanded={drawerOpen}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <List className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Reading progress line */}
        {pages.length > 0 && (
          <div className="h-0.5 w-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full bg-blue-500 transition-[width] duration-200"
              style={{ width: `${Math.round((currentPage / pages.length) * 100)}%` }}
            />
          </div>
        )}

        {/* Settings popover */}
        {settingsOpen && (
          <div className="absolute end-4 top-full z-50 mt-1 w-56 space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-800 dark:bg-[#11151E]">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Quality</p>
              <div className="flex gap-2">
                {(['data', 'lite'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, quality: q }))}
                    className={`flex-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                      settings.quality === q
                        ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {q === 'data' ? 'Original' : 'Lite (fast)'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Page width</p>
              <div className="flex gap-2">
                {(['fit', 'full'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, width: w }))}
                    className={`flex-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                      settings.width === w
                        ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {w === 'fit' ? 'Fit width' : 'Full width'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Pages ──────────────────────────────────────────────────────────── */}
      <div className={`mx-auto px-2 py-4 ${settings.width === 'fit' ? 'max-w-3xl' : 'max-w-none'}`}>
        <div className="space-y-1">
          {pages.map((url, index) => (
            <img
              key={`${chapterId}-${index}`}
              ref={(el) => {
                imgRefs.current[index] = el;
              }}
              src={url}
              alt={`Page ${index + 1}`}
              loading={index < 2 ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
              onLoad={() => handleImageLoad(index)}
              className="block h-auto w-full select-none bg-white dark:bg-[#0D1017]"
            />
          ))}
        </div>

        {/* End-of-chapter navigation */}
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-2 py-8">
          <button
            type="button"
            disabled={!prevChapter}
            onClick={() => prevChapter && navigate(`/manga/${mangaId}/read/${prevChapter.id}`)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Previous
          </button>

          <Link
            to={`/manga/${mangaId}`}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            Chapter list
          </Link>

          <button
            type="button"
            disabled={!nextChapter}
            onClick={() => nextChapter && navigate(`/manga/${mangaId}/read/${nextChapter.id}`)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* ── Chapter drawer ─────────────────────────────────────────────────── */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Chapter list">
          <div className="absolute inset-0 bg-black/60" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <div className="absolute inset-y-0 end-0 flex w-80 max-w-[85vw] flex-col bg-white shadow-2xl dark:bg-[#0D1017]">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{mangaTitle}</p>
                <p className="text-[11px] text-slate-500">
                  {siblings.length > 0 ? `${siblings.length} chapters` : 'Chapters'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close chapter list"
                className="rounded p-1 text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {siblings.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                <Loader2 className="h-5 w-5 animate-spin text-blue-500" aria-hidden="true" />
                <p className="text-[11px] text-slate-500">Loading chapter list…</p>
              </div>
            ) : (
              <ol className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                {siblings.map((sib) => {
                  const isCurrent = sib.id === chapterId;
                  return (
                    <li key={sib.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          navigate(`/manga/${mangaId}/read/${sib.id}`);
                        }}
                        className={`flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/60 ${
                          isCurrent ? 'bg-blue-500/8 dark:bg-blue-500/10' : ''
                        }`}
                      >
                        <span
                          className={`flex h-8 w-12 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                            isCurrent ? 'bg-blue-600 text-white' : 'bg-slate-900 text-white dark:bg-slate-800'
                          }`}
                        >
                          {sib.chapter ? `#${sib.chapter}` : '—'}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-slate-900 dark:text-white">
                            {chapterLabel(sib)}
                          </span>
                          {sib.title && (
                            <span className="mt-0.5 block truncate text-[11px] text-slate-500">{sib.title}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
