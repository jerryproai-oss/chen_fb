import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withAuth } from '@/lib/auth/middleware';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';
import { maskIcsUrl, syncCalendarSubscription } from '@/lib/calendar/sync';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

type RouteContext = { params: Promise<{ id: string }> };

/**
 * PATCH /api/calendar/subscriptions/[id]
 * 更新訂閱設定（名稱 / 顏色 / 共享）或手動觸發立即同步（僅建立者本人可操作）
 */
export const PATCH = withAuth(async ({ user }, req: NextRequest, routeCtx) => {
  const { id } = await (routeCtx as RouteContext).params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: '無效的訂閱 ID' }, { status: 400 });
  }

  const existing = await prisma.calendarSubscription.findUnique({
    where: { id },
    include: { user: { select: { displayName: true } } },
  });

  if (!existing) {
    return NextResponse.json({ error: '找不到該訂閱' }, { status: 404 });
  }
  if (existing.userId !== user.id) {
    return NextResponse.json({ error: '只有訂閱建立者可以操作' }, { status: 403 });
  }

  let body: { action?: string; name?: string; color?: string; isShared?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  if (body.action === 'sync') {
    try {
      const syncResult = await syncCalendarSubscription(id);
      const refreshed = await prisma.calendarSubscription.findUnique({
        where: { id },
        include: { user: { select: { displayName: true } } },
      });
      return NextResponse.json({
        subscription: refreshed
          ? {
              id: refreshed.id,
              userId: refreshed.userId,
              userName: refreshed.user.displayName,
              name: refreshed.name,
              maskedUrl: maskIcsUrl(refreshed.icsUrl),
              color: refreshed.color,
              isShared: refreshed.isShared,
              isOwner: true,
              lastSyncedAt: refreshed.lastSyncedAt ? refreshed.lastSyncedAt.toISOString() : null,
              lastSyncStatus: refreshed.lastSyncStatus,
              lastSyncError: refreshed.lastSyncError,
              lastEventCount: refreshed.lastEventCount,
              createdAt: refreshed.createdAt.toISOString(),
            }
          : null,
        syncResult,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : '同步失敗' },
        { status: 502 },
      );
    }
  }

  const updateData: { name?: string; color?: string; isShared?: boolean } = {};
  if (typeof body.name === 'string') {
    const trimmed = body.name.trim();
    if (!trimmed) return NextResponse.json({ error: '訂閱名稱不可為空' }, { status: 400 });
    updateData.name = trimmed.slice(0, 60);
  }
  if (typeof body.color === 'string') {
    if (!VALID_HEX_PATTERN.test(body.color.trim())) {
      return NextResponse.json({ error: '無效的顏色格式' }, { status: 400 });
    }
    updateData.color = body.color.trim();
  }
  if (typeof body.isShared === 'boolean') {
    updateData.isShared = body.isShared;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const sub = await tx.calendarSubscription.update({
      where: { id },
      data: updateData,
      include: { user: { select: { displayName: true } } },
    });

    if (updateData.color && updateData.color !== existing.color) {
      await tx.familyEvent.updateMany({
        where: { subscriptionId: id },
        data: { color: updateData.color },
      });
    }

    return sub;
  });

  await logAudit({
    actorId: user.id,
    action: AuditActions.CALENDAR_UPDATE,
    resourceType: ResourceTypes.CALENDAR,
    resourceId: id,
    outcome: Outcomes.SUCCESS,
  });

  return NextResponse.json({
    subscription: {
      id: updated.id,
      userId: updated.userId,
      userName: updated.user.displayName,
      name: updated.name,
      maskedUrl: maskIcsUrl(updated.icsUrl),
      color: updated.color,
      isShared: updated.isShared,
      isOwner: true,
      lastSyncedAt: updated.lastSyncedAt ? updated.lastSyncedAt.toISOString() : null,
      lastSyncStatus: updated.lastSyncStatus,
      lastSyncError: updated.lastSyncError,
      lastEventCount: updated.lastEventCount,
      createdAt: updated.createdAt.toISOString(),
    },
  });
});

/**
 * DELETE /api/calendar/subscriptions/[id]
 * 刪除訂閱（透過 Cascade 自動一併移除該訂閱同步過來的事件）
 */
export const DELETE = withAuth(async ({ user }, _req: NextRequest, routeCtx) => {
  const { id } = await (routeCtx as RouteContext).params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: '無效的訂閱 ID' }, { status: 400 });
  }

  const existing = await prisma.calendarSubscription.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: '找不到該訂閱' }, { status: 404 });
  }
  if (existing.userId !== user.id) {
    return NextResponse.json({ error: '只有訂閱建立者可以移除' }, { status: 403 });
  }

  await prisma.calendarSubscription.delete({ where: { id } });

  await logAudit({
    actorId: user.id,
    action: AuditActions.CALENDAR_DELETE,
    resourceType: ResourceTypes.CALENDAR,
    resourceId: id,
    outcome: Outcomes.SUCCESS,
  });

  return NextResponse.json({ success: true });
});
