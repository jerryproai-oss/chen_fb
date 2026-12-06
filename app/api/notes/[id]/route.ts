import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/middleware';
import { prisma } from '@/lib/db/client';
import { deriveDraftTitle } from '@/lib/notes/draft';
import {
  canAccessNote,
  maybeCreateNoteVersionSnapshot,
  NOTE_DETAIL_INCLUDE,
  type NoteVersionReason,
} from '@/lib/notes/server';

type RouteContext = { params: Promise<{ id: string }> };

// ── GET /api/notes/[id] — 取得單一記事 ───────────────────────
export const GET = withAuth(async ({ user }, _req, routeCtx) => {
  const { id } = await routeCtx.params;

  const note = await prisma.note.findUnique({
    where: { id },
    include: NOTE_DETAIL_INCLUDE,
  });

  if (!note) {
    return NextResponse.json({ error: '記事不存在' }, { status: 404 });
  }

  if (!canAccessNote(user.id, note)) {
    return NextResponse.json({ error: '無權存取此記事' }, { status: 403 });
  }

  return NextResponse.json(note);
});

// ── PATCH /api/notes/[id] — 更新記事（僅作者）────────────────
export const PATCH = withAuth(async ({ user }, req, routeCtx) => {
  const { id } = await routeCtx.params;

  const existing = await prisma.note.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: '記事不存在' }, { status: 404 });
  }
  if (existing.authorId !== user.id) {
    return NextResponse.json({ error: '僅作者可編輯' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const { title, content, color, pinned, status, visibility, audienceIds, tags, versionReason } = body as {
    title?: string;
    content?: string;
    color?: string | null;
    pinned?: boolean;
    status?: string;
    visibility?: string;
    audienceIds?: string[];
    tags?: string[];
    versionReason?: string;
  };

  const validStatuses = ['DRAFT', 'PUBLISHED'];
  if (status !== undefined && !validStatuses.includes(status)) {
    return NextResponse.json({ error: '無效的記事狀態' }, { status: 400 });
  }
  const nextStatus = (status as 'DRAFT' | 'PUBLISHED' | undefined) ?? existing.status;

  // 標題驗證：草稿允許空標題並自動推導；已發布不可為空
  let resolvedTitle: string | undefined;
  if (title !== undefined) {
    if (typeof title !== 'string') {
      return NextResponse.json({ error: '標題格式不正確' }, { status: 400 });
    }
    if (nextStatus === 'DRAFT') {
      const nextContent = typeof content === 'string' ? content : existing.content;
      resolvedTitle = deriveDraftTitle(title, nextContent);
    } else {
      if (title.trim().length === 0) {
        return NextResponse.json({ error: '標題不可為空' }, { status: 400 });
      }
      resolvedTitle = title.trim();
    }
    if (resolvedTitle.length > 200) {
      return NextResponse.json({ error: '標題不可超過 200 字' }, { status: 400 });
    }
  } else if (nextStatus === 'PUBLISHED' && existing.title.trim().length === 0) {
    return NextResponse.json({ error: '標題不可為空' }, { status: 400 });
  }

  const validVisibilities = ['PRIVATE', 'FAMILY', 'SELECTED'];
  const vis = visibility && validVisibilities.includes(visibility)
    ? (visibility as 'PRIVATE' | 'FAMILY' | 'SELECTED')
    : undefined;

  const validReasons: NoteVersionReason[] = ['AUTO', 'MANUAL', 'PUBLISH', 'BEFORE_RESTORE'];
  const snapshotReason: NoteVersionReason =
    versionReason && validReasons.includes(versionReason as NoteVersionReason)
      ? (versionReason as NoteVersionReason)
      : status === 'PUBLISHED' && existing.status === 'DRAFT'
        ? 'PUBLISH'
        : 'AUTO';

  const nextTitleForSnapshot = resolvedTitle ?? existing.title;
  const nextContentForSnapshot = typeof content === 'string' ? content : existing.content;

  // 使用 transaction 處理版本快照、audiences 和 tags 的刪除重建
  const note = await prisma.$transaction(async (tx) => {
    await maybeCreateNoteVersionSnapshot(tx, {
      noteId: id,
      userId: user.id,
      previousTitle: existing.title,
      previousContent: existing.content,
      nextTitle: nextTitleForSnapshot,
      nextContent: nextContentForSnapshot,
      reason: snapshotReason,
    });

    // 更新 audiences（如果有變更）
    if (vis !== undefined && Array.isArray(audienceIds)) {
      await tx.noteAudience.deleteMany({ where: { noteId: id } });
      if (vis === 'SELECTED' && audienceIds.length > 0) {
        await tx.noteAudience.createMany({
          data: audienceIds
            .filter((uid: string) => typeof uid === 'string' && uid !== user.id)
            .map((userId: string) => ({ noteId: id, userId })),
        });
      }
    }

    // 更新 tags（如果有變更）
    if (tags !== undefined && Array.isArray(tags)) {
      await tx.noteTag.deleteMany({ where: { noteId: id } });
      if (tags.length > 0) {
        await tx.noteTag.createMany({
          data: tags
            .filter((t: string) => typeof t === 'string' && t.trim().length > 0)
            .slice(0, 20)
            .map((name: string) => ({ noteId: id, name: name.trim() })),
        });
      }
    }

    // 更新記事本體
    return tx.note.update({
      where: { id },
      data: {
        ...(resolvedTitle !== undefined && { title: resolvedTitle }),
        ...(typeof content === 'string' && { content }),
        ...(color !== undefined && { color: color || null }),
        ...(pinned !== undefined && { pinned: !!pinned }),
        ...(status !== undefined && { status: nextStatus }),
        ...(vis !== undefined && { visibility: vis }),
      },
      include: NOTE_DETAIL_INCLUDE,
    });
  });

  return NextResponse.json(note);
});

// ── DELETE /api/notes/[id] — 刪除記事（僅作者）───────────────
export const DELETE = withAuth(async ({ user }, _req, routeCtx) => {
  const { id } = await routeCtx.params;

  const existing = await prisma.note.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: '記事不存在' }, { status: 404 });
  }
  if (existing.authorId !== user.id) {
    return NextResponse.json({ error: '僅作者可刪除' }, { status: 403 });
  }

  await prisma.note.delete({ where: { id } });

  return NextResponse.json({ success: true });
});
