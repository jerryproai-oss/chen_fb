import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withAuth } from '@/lib/auth/middleware';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';
import { parseIcs } from '@/lib/calendar/ics';
import {
  fetchIcsContent,
  maskIcsUrl,
  syncCalendarSubscription,
  validateIcsUrl,
} from '@/lib/calendar/sync';

const VALID_HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

function formatSubscription(
  sub: {
    id: string;
    userId: string;
    user: { displayName: string };
    name: string;
    icsUrl: string;
    color: string;
    isShared: boolean;
    lastSyncedAt: Date | null;
    lastSyncStatus: string | null;
    lastSyncError: string | null;
    lastEventCount: number;
    createdAt: Date;
  },
  currentUserId: string,
) {
  return {
    id: sub.id,
    userId: sub.userId,
    userName: sub.user.displayName,
    name: sub.name,
    maskedUrl: maskIcsUrl(sub.icsUrl),
    color: sub.color,
    isShared: sub.isShared,
    isOwner: sub.userId === currentUserId,
    lastSyncedAt: sub.lastSyncedAt ? sub.lastSyncedAt.toISOString() : null,
    lastSyncStatus: sub.lastSyncStatus,
    lastSyncError: sub.lastSyncError,
    lastEventCount: sub.lastEventCount,
    createdAt: sub.createdAt.toISOString(),
  };
}

/**
 * GET /api/calendar/subscriptions
 * 列出自己的訂閱＋家人分享出來的訂閱（絕不回傳含私密 token 的原始 URL）
 */
export const GET = withAuth(async ({ user }) => {
  const subs = await prisma.calendarSubscription.findMany({
    where: {
      OR: [{ userId: user.id }, { isShared: true }],
    },
    include: {
      user: { select: { displayName: true } },
    },
    orderBy: [{ createdAt: 'desc' }],
  });

  return NextResponse.json({
    subscriptions: subs.map((s) => formatSubscription(s, user.id)),
  });
});

/**
 * POST /api/calendar/subscriptions
 * 新增 Google / iCal 行事曆訂閱並執行初次同步
 */
export const POST = withAuth(async ({ user }, req: NextRequest) => {
  let body: { name?: string; icsUrl?: string; color?: string; isShared?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const rawUrl = typeof body.icsUrl === 'string' ? body.icsUrl.trim() : '';
  const color = typeof body.color === 'string' && VALID_HEX_PATTERN.test(body.color.trim())
    ? body.color.trim()
    : '#4285F4';
  const isShared = body.isShared !== false;

  // 限制單一使用者訂閱數避免濫用
  const count = await prisma.calendarSubscription.count({ where: { userId: user.id } });
  if (count >= 10) {
    return NextResponse.json({ error: '每位成員最多可新增 10 個行事曆訂閱' }, { status: 400 });
  }

  let normalizedUrl: string;
  try {
    const validated = await validateIcsUrl(rawUrl);
    normalizedUrl = validated.toString();
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '無效的 iCal 網址' },
      { status: 400 },
    );
  }

  const dup = await prisma.calendarSubscription.findFirst({
    where: { userId: user.id, icsUrl: normalizedUrl },
    select: { id: true },
  });
  if (dup) {
    return NextResponse.json({ error: '您已經訂閱過這個行事曆網址' }, { status: 400 });
  }

  // 先嘗試抓取並驗證 .ics 內容（確定可用才建立訂閱）
  let detectedCalName: string | null = null;
  try {
    const rawIcs = await fetchIcsContent(normalizedUrl);
    const parsed = parseIcs(rawIcs);
    if (!parsed.isValidCalendar) {
      return NextResponse.json(
        { error: '此網址回傳的內容不是有效的 .ics 行事曆，請確認是否複製正確的 iCal 位址' },
        { status: 400 },
      );
    }
    detectedCalName = parsed.calendarName;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '無法讀取該行事曆網址' },
      { status: 400 },
    );
  }

  const rawName = typeof body.name === 'string' ? body.name.trim() : '';
  const finalName = (rawName || detectedCalName || 'Google 行事曆').slice(0, 60);

  const created = await prisma.calendarSubscription.create({
    data: {
      userId: user.id,
      name: finalName,
      icsUrl: normalizedUrl,
      color,
      isShared,
    },
    include: {
      user: { select: { displayName: true } },
    },
  });

  try {
    const syncResult = await syncCalendarSubscription(created.id);
    const updated = await prisma.calendarSubscription.findUnique({
      where: { id: created.id },
      include: { user: { select: { displayName: true } } },
    });

    await logAudit({
      actorId: user.id,
      action: AuditActions.CALENDAR_CREATE,
      resourceType: ResourceTypes.CALENDAR,
      resourceId: created.id,
      outcome: Outcomes.SUCCESS,
    });

    return NextResponse.json(
      {
        subscription: formatSubscription(updated || created, user.id),
        syncResult,
      },
      { status: 201 },
    );
  } catch (err) {
    // 訂閱已建立，但萬一交易寫入失敗則清除該筆空訂閱避免孤兒紀錄
    await prisma.calendarSubscription.delete({ where: { id: created.id } }).catch(() => {});
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '同步行事曆失敗' },
      { status: 500 },
    );
  }
});
