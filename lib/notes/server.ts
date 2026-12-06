import type { Prisma } from '@prisma/client';

export type NoteVersionReason = 'AUTO' | 'MANUAL' | 'PUBLISH' | 'BEFORE_RESTORE';

export const NOTE_DETAIL_INCLUDE = {
  author: { select: { id: true, displayName: true, avatarUrl: true } },
  tags: { select: { id: true, name: true } },
  audiences: {
    select: {
      userId: true,
      user: { select: { id: true, displayName: true } },
    },
  },
} as const;

/** 統一檢查使用者是否有權檢視記事（草稿僅作者可見） */
export function canAccessNote(
  userId: string,
  note: {
    authorId: string;
    status: string;
    visibility: string;
    audiences: { userId: string }[];
  },
): boolean {
  const isAuthor = note.authorId === userId;
  if (note.status === 'DRAFT') return isAuthor;
  if (isAuthor) return true;
  if (note.visibility === 'FAMILY') return true;
  if (note.visibility === 'SELECTED') {
    return note.audiences.some((a) => a.userId === userId);
  }
  return false;
}

const AUTO_SNAPSHOT_INTERVAL_MS = 3 * 60 * 1000; // 每 3 分鐘最多一筆自動快照
const MAX_AUTO_VERSIONS_PER_NOTE = 25;

/**
 * 儲存更新前的記事內容快照（具節流與重複內容去重）。
 */
export async function maybeCreateNoteVersionSnapshot(
  tx: Prisma.TransactionClient,
  params: {
    noteId: string;
    userId: string;
    previousTitle: string;
    previousContent: string;
    nextTitle: string;
    nextContent: string;
    reason: NoteVersionReason;
  },
): Promise<boolean> {
  const {
    noteId,
    userId,
    previousTitle,
    previousContent,
    nextTitle,
    nextContent,
    reason,
  } = params;

  // 若標題與內容都沒改變，不記錄無意義的文字版本
  if (previousTitle === nextTitle && previousContent === nextContent) {
    return false;
  }

  // 若舊內容兩端全空，不建立空快照
  if (!previousTitle.trim() && !previousContent.trim()) {
    return false;
  }

  const latest = await tx.noteVersion.findFirst({
    where: { noteId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, title: true, content: true, createdAt: true },
  });

  // 與最新快照相同則不重複存
  if (latest && latest.title === previousTitle && latest.content === previousContent) {
    return false;
  }

  if (reason === 'AUTO' && latest) {
    const elapsed = Date.now() - latest.createdAt.getTime();
    if (elapsed < AUTO_SNAPSHOT_INTERVAL_MS) {
      return false;
    }
  }

  await tx.noteVersion.create({
    data: {
      noteId,
      title: previousTitle,
      content: previousContent,
      reason,
      editedById: userId,
    },
  });

  // 適度修剪過舊的 AUTO 快照，保留手動與還原節點
  if (reason === 'AUTO') {
    const autoVersions = await tx.noteVersion.findMany({
      where: { noteId, reason: 'AUTO' },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
      skip: MAX_AUTO_VERSIONS_PER_NOTE,
    });
    if (autoVersions.length > 0) {
      await tx.noteVersion.deleteMany({
        where: { id: { in: autoVersions.map((v) => v.id) } },
      });
    }
  }

  return true;
}
