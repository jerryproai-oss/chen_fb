/**
 * 記事本草稿與本機備援共用工具
 */

export type NoteStatusType = 'DRAFT' | 'PUBLISHED';
export type NoteVisibilityType = 'PRIVATE' | 'FAMILY' | 'SELECTED';

export interface LocalNoteDraft {
  draftKey: string; // 'new' 或既有 noteId
  noteId: string | null;
  status: NoteStatusType;
  title: string;
  content: string;
  color: string | null;
  pinned: boolean;
  visibility: NoteVisibilityType;
  audienceIds: string[];
  tags: string[];
  updatedAt: string; // ISO string
  synced: boolean;
}

const DRAFT_STORAGE_PREFIX = 'shiri-note-draft:';

/** 依標題與內容推導可儲存的顯示標題（草稿留空標題時使用） */
export function deriveDraftTitle(title: string, content: string): string {
  const cleanTitle = title.trim();
  if (cleanTitle) return cleanTitle.slice(0, 200);

  const plainFirstLine = content
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+\.\s+/, '')
        .replace(/[*_~`>]/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim()
    )
    .find((line) => line.length > 0);

  if (plainFirstLine) {
    return plainFirstLine.length > 40
      ? `${plainFirstLine.slice(0, 40)}…`
      : plainFirstLine;
  }

  return '未命名草稿';
}

export function getDraftStorageKey(noteId?: string | null): string {
  return `${DRAFT_STORAGE_PREFIX}${noteId || 'new'}`;
}

export function saveLocalNoteDraft(draft: LocalNoteDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getDraftStorageKey(draft.noteId);
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // 忽略無痕模式或儲存空間不足
  }
}

export function loadLocalNoteDraft(noteId?: string | null): LocalNoteDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(noteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalNoteDraft;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalNoteDraft(noteId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getDraftStorageKey(noteId));
  } catch {
    // ignore
  }
}

export function listUnsyncedLocalNoteDrafts(): LocalNoteDraft[] {
  if (typeof window === 'undefined') return [];
  const results: LocalNoteDraft[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DRAFT_STORAGE_PREFIX)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as LocalNoteDraft;
        if (!parsed || parsed.synced) continue;
        const hasAnyContent = Boolean(
          parsed.title?.trim() || parsed.content?.trim() || (parsed.tags && parsed.tags.length > 0)
        );
        if (hasAnyContent) {
          results.push(parsed);
        }
      } catch {
        // ignore malformed draft
      }
    }
  } catch {
    return [];
  }
  return results.toSorted((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}
