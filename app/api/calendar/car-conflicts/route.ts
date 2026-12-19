import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withTerminalOrAuth } from '@/lib/auth/middleware';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/calendar/car-conflicts?date=YYYY-MM-DD
 *
 * 查詢指定日期所有需要用車的行事曆事件與尚未關聯的車輛預約（跨邊衝突偵測）
 */
export const GET = withTerminalOrAuth(async (_ctx, req: NextRequest) => {
  const { searchParams } = new URL(req.url);
  const dateParam = searchParams.get('date');

  if (!dateParam || !DATE_PATTERN.test(dateParam)) {
    return NextResponse.json(
      { error: 'date 為必填，格式為 YYYY-MM-DD' },
      { status: 400 },
    );
  }

  const targetDate = new Date(dateParam + 'T00:00:00Z');
  if (isNaN(targetDate.getTime())) {
    return NextResponse.json({ error: '無效的日期' }, { status: 400 });
  }

  try {
    const [carEvents, unlinkedBookings] = await Promise.all([
      prisma.familyEvent.findMany({
        where: {
          needsCar: true,
          OR: [
            { eventDate: targetDate, endDate: null },
            { eventDate: targetDate, endDate: targetDate },
            {
              eventDate: { lte: targetDate },
              endDate: { gte: targetDate },
            },
            { eventDate: targetDate },
          ],
        },
        include: {
          author: {
            select: { displayName: true, avatarUrl: true },
          },
          vehicle: {
            select: { id: true, name: true },
          },
        },
        orderBy: [{ eventTime: 'asc' }],
      }),
      prisma.carBooking.findMany({
        where: {
          familyEventId: null,
          status: { in: ['RESERVED', 'OUT'] },
          startDate: { lte: targetDate },
          endDate: { gte: targetDate },
        },
        include: {
          user: { select: { displayName: true, avatarUrl: true } },
          vehicle: { select: { id: true, name: true } },
        },
        orderBy: [{ startDate: 'asc' }],
      }),
    ]);

    const conflicts = [
      ...carEvents.map((ev) => ({
        id: ev.id,
        title: ev.title,
        author: ev.author,
        authorId: ev.authorId,
        eventDate: ev.eventDate.toISOString().split('T')[0],
        eventTime: ev.eventTime,
        endTime: ev.endTime,
        isAllDay: ev.isAllDay,
        vehicleId: ev.vehicleId ?? null,
        vehicleName: ev.vehicle?.name ?? null,
      })),
      ...unlinkedBookings.map((b) => ({
        id: `carbooking_${b.id}`,
        title: `${b.vehicle.name} — ${b.purpose}`,
        author: b.user,
        authorId: b.userId,
        eventDate: b.startDate.toISOString().split('T')[0],
        eventTime: null,
        endTime: null,
        isAllDay: true,
        vehicleId: b.vehicleId,
        vehicleName: b.vehicle.name,
      })),
    ];

    return NextResponse.json({
      conflicts,
      hasConflict: conflicts.length >= 2,
    });
  } catch (error) {
    console.error('[GET /api/calendar/car-conflicts] 查詢失敗:', error);
    return NextResponse.json({ error: '查詢用車衝突失敗' }, { status: 500 });
  }
});
