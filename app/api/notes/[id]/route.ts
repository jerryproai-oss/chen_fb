import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/middleware';
import { prisma } from '@/lib/db/client';
import { deriveDraftTitle } from '@/lib/notes/draft';

type RouteContext = { params: Promise<{ id: string }> };

// ── GET /api/notes/[id] — 取得單一記事 ───────────────────────
export const GET = withAuth(async ({ user }, _req, routeCtx) => {
  const { id } = await routeCtx.params;

  const note = await prisma.note.findUnique({
    where: { id },
    include: {
      author: { select: { id: true, displayName: true, avatarUrl: true } },
      tags: { select: { id: true, name: true } },
      audiences: {
        select: {
          userId: true,
          user: { select: { id: true, displayName: true } },
        },
      },
    },
  });

  if (!note) {
    return NextResponse.json({ error: '記事不存在' }, { status: 404 });
  }

  // 權限檢查：草稿僅作者本人可存取
  const isAuthor = note.authorId === user.id;
  if (note.status === 'DRAFT' && !isAuthor) {
    return NextResponse.json({ error: '無權存取此記事' }, { status: 403 });
  }

  const isFamily = note.visibility === 'FAMILY';
  const isSelected =
    note.visibility === 'SELECTED' &&
    note.audiences.some((a) => a.userId === user.id);

  if (!isAuthor && !isFamily && !isSelected) {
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

  const { title, content, color, pinned, status, visibility, audienceIds, tags } = body as {
    title?: string;
    content?: string;
    color?: string | null;
    pinned?: boolean;
    status?: string;
    visibility?: string;
    audienceIds?: string[];
    tags?: string[];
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

  // 使用 transaction 處理 audiences 和 tags 的刪除重建
  const note = await prisma.$transaction(async (tx) => {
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
      include: {
        author: { select: { id: true, displayName: true, avatarUrl: true } },
        tags: { select: { id: true, name: true } },
        audiences: {
          select: {
            userId: true,
            user: { select: { id: true, displayName: true } },
          },
        },
      },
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
