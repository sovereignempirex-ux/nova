export interface MangaProgress {
  chapterId: string;
  chapterLabel: string;
  page: number;
  totalPages: number;
  updatedAt: number;
}

function progressKey(mangaId: string): string {
  return `nova-manga-progress:${mangaId}`;
}

export function loadMangaProgress(mangaId: string): MangaProgress | null {
  try {
    const raw = localStorage.getItem(progressKey(mangaId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MangaProgress;
    return parsed && typeof parsed.chapterId === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveMangaProgress(mangaId: string, progress: MangaProgress): void {
  try {
    localStorage.setItem(progressKey(mangaId), JSON.stringify(progress));
  } catch {
    // Storage may be unavailable in private contexts
  }
}
