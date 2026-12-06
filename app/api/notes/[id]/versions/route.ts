import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/middleware';
import { prisma } from '@/lib/db/client';
import {
  canAccessNote,
  maybeCreateNoteVersionSnapshot,
  NOTE_DETAIL_INCLUDE,
} from '@/lib/notes/server';

type RouteContext = { params: Promise<{ id: string }> };

// ── GET /api/notes/[id]/versions — 取得記事歷史版本列表 ─────
export const GET = withAuth(async ({ user }, _req: NextRequest, routeCtx) => {
  const { id } = await (routeCtx as RouteContext).params;

  const note = await prisma.note.findUnique({
    where: { id },
    select: {
      id: true,
      authorId: true,
      status: true,
      visibility: true,
      audiences: { select: { userId: true } },
    },
  });

  if (!note) {
    return NextResponse.json({ error: '記事不存在' }, { status: 404 });
  }

  if (!canAccessNote(user.id, note)) {
    return NextResponse.json({ error: '無權存取此記事' }, { status: 403 });
  }

  const versions = await prisma.noteVersion.findMany({
    where: { noteId: id },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      editedBy: {
        select: { id: true, displayName: true, avatarUrl: true },
      },
    },
  });

  return NextResponse.json({ versions });
});

// ── POST /api/notes/[id]/versions — 還原至指定歷史版本（僅作者）─
export const POST = withAuth(async ({ user }, req: NextRequest, routeCtx) => {
  const { id } = await (routeCtx as RouteContext).params;

  let body: { versionId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const { versionId } = body;
  if (!versionId || typeof versionId !== 'string') {
    return NextResponse.json({ error: '缺少版本 ID' }, { status: 400 });
  }

  const existing = await prisma.note.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: '記事不存在' }, { status: 404 });
  }
  if (existing.authorId !== user.id) {
    return NextResponse.json({ error: '僅作者可還原版本' }, { status: 403 });
  }

  const targetVersion = await prisma.noteVersion.findUnique({
    where: { id: versionId },
  });

  // 防止跨記事 IDOR：確保該版本屬於此記事
  if (!targetVersion || targetVersion.noteId !== id) {
    return NextResponse.json({ error: '找不到對應的歷史版本' }, { status: 404 });
  }

  const restoredNote = await prisma.$transaction(async (tx) => {
    // 還原前先將目前的內容備份一筆 BEFORE_RESTORE
    await maybeCreateNoteVersionSnapshot(tx, {
      noteId: id,
      userId: user.id,
      previousTitle: existing.title,
      previousContent: existing.content,
      nextTitle: targetVersion.title,
      nextContent: targetVersion.content,
      reason: 'BEFORE_RESTORE',
    });

    return tx.note.update({
      where: { id },
      data: {
        title: targetVersion.title,
        content: targetVersion.content,
      },
      include: NOTE_DETAIL_INCLUDE,
    });
  });

  return NextResponse.json(restoredNote);
});
