import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withTerminalOrAuth } from '@/lib/auth/middleware';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';
import {
  createCalendarEventForBooking,
  findVehicleBookingConflicts,
} from '@/lib/car/booking-sync';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const VALID_STATUSES = ['RESERVED', 'OUT', 'COMPLETED', 'CANCELLED'] as const;
const VALID_RECURRING_TYPES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const;

/**
 * GET /api/car/bookings
 * 列出預約（支援 vehicleId, userId, month/year, status 篩選）
 */
export const GET = withTerminalOrAuth(async (_ctx, req: NextRequest) => {
  const { searchParams } = new URL(req.url);
  const vehicleId = searchParams.get('vehicleId');
  const userId = searchParams.get('userId');
  const month = searchParams.get('month');
  const year = searchParams.get('year');
  const status = searchParams.get('status');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: any = {};

  if (vehicleId) where.vehicleId = vehicleId;
  if (userId) where.userId = userId;
  if (status) {
    if (!VALID_STATUSES.includes(status as typeof VALID_STATUSES[number])) {
      return NextResponse.json({ error: '無效的狀態值' }, { status: 400 });
    }
    where.status = status;
  }

  // 月份篩選
  if (year && month) {
    const y = parseInt(year, 10);
    const m = parseInt(month, 10);
    if (isNaN(y) || isNaN(m) || m < 1 || m > 12) {
      return NextResponse.json({ error: '無效的年份或月份' }, { status: 400 });
    }
    const startOfMonth = new Date(Date.UTC(y, m - 1, 1));
    const endOfMonth = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
    where.OR = [
      { startDate: { gte: startOfMonth, lte: endOfMonth } },
      { endDate: { gte: startOfMonth }, startDate: { lte: endOfMonth } },
    ];
  }

  try {
    const bookings = await prisma.carBooking.findMany({
      where,
      include: {
        user: {
          select: { id: true, displayName: true, avatarUrl: true, calendarColor: true },
        },
      },
      orderBy: { startDate: 'asc' },
    });

    return NextResponse.json({
      bookings: bookings.map((b) => ({
        id: b.id,
        vehicleId: b.vehicleId,
        userId: b.userId,
        user: b.user,
        startDate: b.startDate.toISOString().split('T')[0],
        endDate: b.endDate.toISOString().split('T')[0],
        startTime: b.startTime ?? null,
        endTime: b.endTime ?? null,
        applyDays: b.applyDays,
        purpose: b.purpose,
        status: b.status,
        countedDays: b.countedDays,
        startMileage: b.startMileage,
        endMileage: b.endMileage,
        tripDistance: b.tripDistance,
        isRecurring: b.isRecurring,
        recurringType: b.recurringType,
        parentBookingId: b.parentBookingId,
        createdAt: b.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('[GET /api/car/bookings] 查詢失敗:', error);
    return NextResponse.json({ error: '無法取得預約列表' }, { status: 500 });
  }
});

/**
 * 檢查日期範圍是否與現有預約衝突
 */
async function checkConflicts(
  vehicleId: string,
  startDate: Date,
  endDate: Date,
  startTime?: string | null,
  endTime?: string | null,
  excludeId?: string,
) {
  return findVehicleBookingConflicts(prisma, {
    vehicleId,
    startDate,
    endDate,
    startTime,
    endTime,
    excludeBookingId: excludeId,
  });
}

/**
 * 計算兩個日期之間的天數（含首尾）
 */
function calcApplyDays(start: Date, end: Date): number {
  const diffMs = end.getTime() - start.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
}

/**
 * 展開循環預約日期
 */
function expandRecurringDates(
  startDate: Date,
  endDate: Date,
  recurringType: string,
  recurringEndDate: Date,
): { start: Date; end: Date }[] {
  const results: { start: Date; end: Date }[] = [];
  const durationMs = endDate.getTime() - startDate.getTime();

  let currentStart = new Date(startDate);

  // 跳過第一期（父預約本身）
  currentStart = getNextOccurrence(currentStart, recurringType);

  while (currentStart <= recurringEndDate) {
    const currentEnd = new Date(currentStart.getTime() + durationMs);
    if (currentEnd > recurringEndDate) break;
    results.push({ start: new Date(currentStart), end: new Date(currentEnd) });
    currentStart = getNextOccurrence(currentStart, recurringType);
  }

  return results;
}

function getNextOccurrence(date: Date, recurringType: string): Date {
  const next = new Date(date);
  switch (recurringType) {
    case 'WEEKLY':
      next.setUTCDate(next.getUTCDate() + 7);
      break;
    case 'BIWEEKLY':
      next.setUTCDate(next.getUTCDate() + 14);
      break;
    case 'MONTHLY':
      next.setUTCMonth(next.getUTCMonth() + 1);
      break;
    default:
      next.setUTCDate(next.getUTCDate() + 7);
  }
  return next;
}

/**
 * POST /api/car/bookings
 * 新增預約（所有登入使用者皆可）
 */
export const POST = withTerminalOrAuth(async (actor, req: NextRequest) => {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const { userId: requestedUserId, vehicleId, startDate, endDate, startTime, endTime, purpose,
    isRecurring = false, recurringType, recurringEndDate } = body;

  let targetUserId: string;
  if (actor.kind === 'user') {
    targetUserId = actor.user.id;
  } else {
    if (typeof requestedUserId !== 'string' || !UUID_PATTERN.test(requestedUserId)) {
      return NextResponse.json({ error: '公用終端預約用車時請先選擇用車成員' }, { status: 400 });
    }
    const member = await prisma.user.findUnique({
      where: { id: requestedUserId },
      select: { id: true, status: true },
    });
    if (!member || member.status !== 'ACTIVE') {
      return NextResponse.json({ error: '找不到選擇的家庭成員' }, { status: 400 });
    }
    targetUserId = member.id;
  }

  // 驗證必填
  if (!vehicleId || typeof vehicleId !== 'string') {
    return NextResponse.json({ error: '車輛 ID 為必填' }, { status: 400 });
  }
  if (!startDate || typeof startDate !== 'string' || !DATE_PATTERN.test(startDate)) {
    return NextResponse.json({ error: '開始日期為必填，格式 YYYY-MM-DD' }, { status: 400 });
  }
  if (!endDate || typeof endDate !== 'string' || !DATE_PATTERN.test(endDate)) {
    return NextResponse.json({ error: '結束日期為必填，格式 YYYY-MM-DD' }, { status: 400 });
  }
  if (!purpose || typeof purpose !== 'string' || !purpose.trim()) {
    return NextResponse.json({ error: '用途為必填' }, { status: 400 });
  }

  const parsedStart = new Date(startDate + 'T00:00:00Z');
  const parsedEnd = new Date(endDate + 'T00:00:00Z');

  if (isNaN(parsedStart.getTime()) || isNaN(parsedEnd.getTime())) {
    return NextResponse.json({ error: '無效的日期' }, { status: 400 });
  }
  if (parsedEnd < parsedStart) {
    return NextResponse.json({ error: '結束日期不能早於開始日期' }, { status: 400 });
  }

  let parsedStartTime: string | null = null;
  if (startTime !== undefined && startTime !== null && startTime !== '') {
    if (typeof startTime !== 'string' || !TIME_PATTERN.test(startTime)) {
      return NextResponse.json({ error: '用車時間格式應為 HH:mm' }, { status: 400 });
    }
    parsedStartTime = startTime;
  }

  let parsedEndTime: string | null = null;
  if (endTime !== undefined && endTime !== null && endTime !== '') {
    if (typeof endTime !== 'string' || !TIME_PATTERN.test(endTime)) {
      return NextResponse.json({ error: '還車時間格式應為 HH:mm' }, { status: 400 });
    }
    parsedEndTime = endTime;
  }

  if (
    parsedStart.getTime() === parsedEnd.getTime() &&
    parsedStartTime &&
    parsedEndTime &&
    parsedEndTime < parsedStartTime
  ) {
    return NextResponse.json({ error: '同日預約時，還車時間不能早於用車時間' }, { status: 400 });
  }

  // 確認車輛存在且啟用
  const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
  if (!vehicle || !vehicle.isActive) {
    return NextResponse.json({ error: '找不到該車輛或已停用' }, { status: 404 });
  }

  // 計算天數
  const applyDays = calcApplyDays(parsedStart, parsedEnd);

  // 檢查衝突（精確比對日期＋時間）
  const conflicts = await checkConflicts(vehicleId, parsedStart, parsedEnd, parsedStartTime, parsedEndTime);
  if (conflicts.length > 0) {
    return NextResponse.json({
      error: '該日期時段與其他預約衝突',
      conflicts,
    }, { status: 409 });
  }

  // 循環預約驗證
  if (isRecurring) {
    if (!recurringType || !VALID_RECURRING_TYPES.includes(recurringType as typeof VALID_RECURRING_TYPES[number])) {
      return NextResponse.json({ error: '循環類型為必填，需為 WEEKLY / BIWEEKLY / MONTHLY' }, { status: 400 });
    }
    if (!recurringEndDate || typeof recurringEndDate !== 'string' || !DATE_PATTERN.test(recurringEndDate as string)) {
      return NextResponse.json({ error: '循環結束日期為必填，格式 YYYY-MM-DD' }, { status: 400 });
    }
  }

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { calendarColor: true },
    });
    const userCalendarColor = dbUser?.calendarColor ?? null;

    // 同一交易內建立預約與對應行事曆行程（雙向連動）
    const { parentBooking, childBookings } = await prisma.$transaction(async (tx) => {
      const parentEventId = await createCalendarEventForBooking(tx, {
        userId: targetUserId,
        userColor: userCalendarColor,
        vehicleId,
        startDate: parsedStart,
        endDate: parsedEnd,
        startTime: parsedStartTime,
        endTime: parsedEndTime,
        purpose: (purpose as string).trim(),
      });

      const parent = await tx.carBooking.create({
        data: {
          vehicleId,
          userId: targetUserId,
          startDate: parsedStart,
          endDate: parsedEnd,
          startTime: parsedStartTime,
          endTime: parsedEndTime,
          applyDays,
          purpose: (purpose as string).trim(),
          isRecurring: Boolean(isRecurring),
          recurringType: isRecurring ? (recurringType as 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY') : null,
          recurringEndDate: isRecurring && recurringEndDate
            ? new Date((recurringEndDate as string) + 'T00:00:00Z')
            : null,
          familyEventId: parentEventId,
        },
        include: {
          user: { select: { id: true, displayName: true, avatarUrl: true, calendarColor: true } },
        },
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const children: any[] = [];

      // 展開循環子預約（各自建立對應的行事曆事件）
      if (isRecurring && recurringEndDate) {
        const parsedRecEnd = new Date((recurringEndDate as string) + 'T00:00:00Z');
        const occurrences = expandRecurringDates(parsedStart, parsedEnd, recurringType as string, parsedRecEnd);

        for (const occ of occurrences) {
          // 檢查每個子預約是否衝突（使用 tx 確保一致）
          const occConflicts = await findVehicleBookingConflicts(tx, {
            vehicleId,
            startDate: occ.start,
            endDate: occ.end,
            startTime: parsedStartTime,
            endTime: parsedEndTime,
          });
          if (occConflicts.length > 0) continue;

          const childDays = calcApplyDays(occ.start, occ.end);
          const childEventId = await createCalendarEventForBooking(tx, {
            userId: targetUserId,
            userColor: userCalendarColor,
            vehicleId,
            startDate: occ.start,
            endDate: occ.end,
            startTime: parsedStartTime,
            endTime: parsedEndTime,
            purpose: (purpose as string).trim(),
          });

          const child = await tx.carBooking.create({
            data: {
              vehicleId,
              userId: targetUserId,
              startDate: occ.start,
              endDate: occ.end,
              startTime: parsedStartTime,
              endTime: parsedEndTime,
              applyDays: childDays,
              purpose: (purpose as string).trim(),
              isRecurring: false,
              parentBookingId: parent.id,
              familyEventId: childEventId,
            },
            include: {
              user: { select: { id: true, displayName: true, avatarUrl: true, calendarColor: true } },
            },
          });
          children.push(child);
        }
      }

      return { parentBooking: parent, childBookings: children };
    });

    await logAudit({
      actorId: targetUserId,
      action: AuditActions.CAR_BOOKING_CREATE,
      resourceType: ResourceTypes.CAR_BOOKING,
      resourceId: parentBooking.id,
      outcome: Outcomes.SUCCESS,
      ...(actor.kind === 'terminal' ? { requestId: `terminal:${actor.terminal.id}` } : {}),
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const formatBooking = (b: any) => ({
      id: b.id,
      vehicleId: b.vehicleId,
      userId: b.userId,
      user: b.user,
      startDate: b.startDate.toISOString().split('T')[0],
      endDate: b.endDate.toISOString().split('T')[0],
      startTime: b.startTime ?? null,
      endTime: b.endTime ?? null,
      applyDays: b.applyDays,
      purpose: b.purpose,
      status: b.status,
      countedDays: b.countedDays,
      startMileage: b.startMileage,
      endMileage: b.endMileage,
      tripDistance: b.tripDistance,
      isRecurring: b.isRecurring,
      recurringType: b.recurringType,
      parentBookingId: b.parentBookingId,
      createdAt: b.createdAt.toISOString(),
    });

    return NextResponse.json({
      booking: formatBooking(parentBooking),
      childBookings: childBookings.map(formatBooking),
    }, { status: 201 });
  } catch (error) {
    console.error('[POST /api/car/bookings] 建立失敗:', error);
    await logAudit({
      actorId: targetUserId,
      action: AuditActions.CAR_BOOKING_CREATE,
      resourceType: ResourceTypes.CAR_BOOKING,
      resourceId: null,
      outcome: Outcomes.FAILURE,
    });
    return NextResponse.json({ error: '建立預約失敗' }, { status: 500 });
  }
});
