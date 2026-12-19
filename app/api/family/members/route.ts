import { NextResponse } from 'next/server';
import { withTerminalOrAuth } from '@/lib/auth/middleware';
import { prisma } from '@/lib/db/client';

/**
 * GET /api/family/members
 * 回傳啟用中的家庭成員：
 * - 個人登入時：排除自己（維持 VisibilityPicker SELECTED 模式相容）
 * - 家庭公用終端時：回傳全部啟用成員，供點選頭像登記用
 */
export const GET = withTerminalOrAuth(async (actor) => {
  const members = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      ...(actor.kind === 'user' ? { id: { not: actor.user.id } } : {}),
    },
    select: {
      id: true,
      username: true,
      displayName: true,
      avatarUrl: true,
      role: true,
      status: true,
      calendarColor: true,
      healthFamilyVisible: true,
    },
    orderBy: { displayName: 'asc' },
  });

  return NextResponse.json({ members });
});
