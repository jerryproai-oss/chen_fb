import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/middleware';
import { prisma } from '@/lib/db/client';
import { deriveDraftTitle } from '@/lib/notes/draft';

// ── GET /api/notes — 列出我的記事（包括分享給我的）──────────
export const GET = withAuth(async ({ user }, req) => {
  const url = new URL(req.url);
  const q = url.searchParams.get('q')?.trim() || '';
  const tag = url.searchParams.get('tag')?.trim() || '';
  const statusParam = url.searchParams.get('status')?.toUpperCase() || '';
  const sort = url.searchParams.get('sort') || 'updatedAt';
  const order = url.searchParams.get('order') === 'asc' ? 'asc' : 'desc';

  const sortField = ['createdAt', 'updatedAt', 'title'].includes(sort) ? sort : 'updatedAt';

  // 建立篩選條件
  const searchFilter = q
    ? {
        OR: [
          { title: { contains: q, mode: 'insensitive' as const } },
          { content: { contains: q, mode: 'insensitive' as const } },
        ],
      }
    : {};

  const tagFilter = tag
    ? { tags: { some: { name: { equals: tag, mode: 'insensitive' as const } } } }
    : {};

  const statusFilter =
    statusParam === 'DRAFT' || statusParam === 'PUBLISHED'
      ? { status: statusParam as 'DRAFT' | 'PUBLISHED' }
      : {};

  // 我能看到的記事：
  // 1) 我是作者（含草稿與已發布）
  // 2) 他人已發布且 visibility = FAMILY
  // 3) 他人已發布且 visibility = SELECTED 且我在 audiences 中
  const notes = await prisma.note.findMany({
    where: {
      AND: [
        {
          OR: [
            { authorId: user.id },
            { status: 'PUBLISHED', visibility: 'FAMILY' },
            {
              status: 'PUBLISHED',
              visibility: 'SELECTED',
              audiences: { some: { userId: user.id } },
            },
          ],
        },
        statusFilter,
        searchFilter,
        tagFilter,
      ],
    },
    include: {
      author: { select: { id: true, displayName: true, avatarUrl: true } },
      tags: { select: { id: true, name: true } },
      audiences: { select: { userId: true } },
    },
    orderBy: [
      { pinned: 'desc' },
      { [sortField]: order },
    ],
  });

  return NextResponse.json(notes);
});

// ── POST /api/notes — 建立新記事或草稿 ───────────────────────
export const POST = withAuth(async ({ user }, req) => {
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
  const noteStatus = status && validStatuses.includes(status) ? (status as 'DRAFT' | 'PUBLISHED') : 'PUBLISHED';

  const rawTitle = typeof title === 'string' ? title : '';
  const rawContent = typeof content === 'string' ? content : '';
  const hasTags = Array.isArray(tags) && tags.some((t) => typeof t === 'string' && t.trim().length > 0);

  if (noteStatus === 'DRAFT') {
    if (!rawTitle.trim() && !rawContent.trim() && !hasTags) {
      return NextResponse.json({ error: '草稿內容不可完全為空' }, { status: 400 });
    }
  } else {
    if (!rawTitle.trim()) {
      return NextResponse.json({ error: '標題不可為空' }, { status: 400 });
    }
  }

  const finalTitle = noteStatus === 'DRAFT' ? deriveDraftTitle(rawTitle, rawContent) : rawTitle.trim();
  if (finalTitle.length > 200) {
    return NextResponse.json({ error: '標題不可超過 200 字' }, { status: 400 });
  }

  const validVisibilities = ['PRIVATE', 'FAMILY', 'SELECTED'];
  const vis = visibility && validVisibilities.includes(visibility)
    ? (visibility as 'PRIVATE' | 'FAMILY' | 'SELECTED')
    : 'PRIVATE';

  const note = await prisma.note.create({
    data: {
      authorId: user.id,
      title: finalTitle,
      content: rawContent,
      color: typeof color === 'string' && color ? color : null,
      pinned: !!pinned,
      status: noteStatus,
      visibility: vis,
      audiences:
        vis === 'SELECTED' && Array.isArray(audienceIds) && audienceIds.length > 0
          ? {
              create: audienceIds
                .filter((id: string) => typeof id === 'string' && id !== user.id)
                .map((userId: string) => ({ userId })),
            }
          : undefined,
      tags:
        Array.isArray(tags) && tags.length > 0
          ? {
              create: tags
                .filter((t: string) => typeof t === 'string' && t.trim().length > 0)
                .slice(0, 20)
                .map((name: string) => ({ name: name.trim() })),
            }
          : undefined,
    },
    include: {
      author: { select: { id: true, displayName: true, avatarUrl: true } },
      tags: { select: { id: true, name: true } },
      audiences: { select: { userId: true } },
    },
  });

  return NextResponse.json(note, { status: 201 });
});
