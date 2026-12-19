import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withTerminalOrAuth } from '@/lib/auth/middleware';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';
import { getTaiwanHolidays } from '@/lib/holidays';
import { HOLIDAY_COLORS, CAR_EVENT_COLOR } from '@/lib/constants/calendar-colors';
import type { FamilyEventItem } from '@/lib/types';
import { BookingSyncError, syncCalendarEventToBooking } from '@/lib/car/booking-sync';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;
const VALID_RECURRING_TYPES = ['YEARLY', 'MONTHLY', 'WEEKLY', 'DAILY'] as const;

function formatEvent(ev: {
  id: string;
  authorId: string;
  author: { displayName: string; avatarUrl: string | null; calendarColor?: string | null };
  subscriptionId?: string | null;
  subscription?: { id: string; name: string } | null;
  title: string;
  description: string | null;
  eventDate: Date;
  endDate: Date | null;
  eventTime: string | null;
  endTime: string | null;
  isAllDay: boolean;
  color: string | null;
  location: string | null;
  isRecurring: boolean;
  recurringType: string | null;
  recurringEndDate: Date | null;
  needsCar: boolean;
  vehicleId?: string | null;
  vehicle?: { name: string } | null;
  carBookings?: Array<{ status: 'RESERVED' | 'OUT' | 'COMPLETED' | 'CANCELLED' }>;
  carStartTime: string | null;
  carEndTime: string | null;
  isImportant: boolean;
}, overrideDateStr?: string): FamilyEventItem {
  return {
    id: ev.id,
    authorId: ev.authorId,
    author: {
      displayName: ev.author.displayName,
      avatarUrl: ev.author.avatarUrl,
      calendarColor: ev.author.calendarColor ?? null,
    },
    title: ev.title,
    description: ev.description,
    eventDate: overrideDateStr || ev.eventDate.toISOString().split('T')[0],
    endDate: ev.endDate ? ev.endDate.toISOString().split('T')[0] : null,
    eventTime: ev.eventTime,
    endTime: ev.endTime,
    isAllDay: ev.isAllDay,
    color: ev.color,
    location: ev.location,
    isRecurring: ev.isRecurring,
    recurringType: ev.recurringType,
    recurringEndDate: ev.recurringEndDate ? ev.recurringEndDate.toISOString().split('T')[0] : null,
    needsCar: ev.needsCar,
    vehicleId: ev.vehicleId ?? null,
    vehicleName: ev.vehicle?.name ?? null,
    bookingStatus: ev.carBookings?.[0]?.status ?? null,
    carStartTime: ev.carStartTime,
    carEndTime: ev.carEndTime,
    isImportant: ev.isImportant,
    subscriptionId: ev.subscriptionId ?? null,
    subscriptionName: ev.subscription?.name ?? null,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * GET /api/calendar?year=2026&month=10
 *
 * 取得指定年月的家庭事件（包含當月事件與循環事件）
 */
export const GET = withTerminalOrAuth(async (actor, req: NextRequest) => {
  const { searchParams } = new URL(req.url);
  const now = new Date();
  const yearParam = searchParams.get('year');
  const monthParam = searchParams.get('month');

  const targetYear = yearParam ? parseInt(yearParam, 10) : now.getFullYear();
  const targetMonth = monthParam ? parseInt(monthParam, 10) : now.getMonth() + 1;

  if (isNaN(targetYear) || targetYear < 1970 || targetYear > 2100) {
    return NextResponse.json({ error: '無效的年份' }, { status: 400 });
  }

  if (isNaN(targetMonth) || targetMonth < 1 || targetMonth > 12) {
    return NextResponse.json({ error: '無效的月份（需為 1 至 12）' }, { status: 400 });
  }

  const startOfMonth = new Date(Date.UTC(targetYear, targetMonth - 1, 1));
  const endOfMonth = new Date(Date.UTC(targetYear, targetMonth, 0, 23, 59, 59, 999));

  const eventInclude = {
    author: { select: { displayName: true, avatarUrl: true, calendarColor: true } },
    subscription: { select: { id: true, name: true } },
    vehicle: { select: { name: true } },
    carBookings: {
      select: { status: true },
      orderBy: { createdAt: 'desc' as const },
      take: 1,
    },
  };

  // 非訂閱事件與共用訂閱全員（含公用終端）可見；私人訂閱 (isShared=false) 僅訂閱建立者本人可見
  const visibilityWhere =
    actor.kind === 'terminal'
      ? {
          OR: [
            { subscriptionId: null },
            { subscription: { isShared: true } },
          ],
        }
      : {
          OR: [
            { subscriptionId: null },
            { subscription: { isShared: true } },
            { subscription: { userId: actor.user.id } },
          ],
        };

  try {
    const [rangeEvents, recurringEvents, carBookings] = await Promise.all([
      // 1) 非循環事件：開始日期在當月範圍 OR 跨天事件覆蓋到當月
      prisma.familyEvent.findMany({
        where: {
          isRecurring: false,
          AND: [
            visibilityWhere,
            {
              OR: [
                // 事件開始日在當月
                { eventDate: { gte: startOfMonth, lte: endOfMonth } },
                // 跨天事件：開始日在當月之前 但 結束日在當月或之後
                {
                  endDate: { gte: startOfMonth },
                  eventDate: { lte: endOfMonth },
                },
              ],
            },
          ],
        },
        include: eventInclude,
        orderBy: [{ eventDate: 'asc' }, { eventTime: 'asc' }],
      }),
      // 2) 循環事件
      prisma.familyEvent.findMany({
        where: {
          isRecurring: true,
          ...visibilityWhere,
        },
        include: eventInclude,
        orderBy: [{ eventDate: 'asc' }, { eventTime: 'asc' }],
      }),
      // 3) 尚未關聯 FamilyEvent 的用車預約（CarBooking）— 合併到行事曆顯示
      prisma.carBooking.findMany({
        where: {
          familyEventId: null,
          status: { in: ['RESERVED', 'OUT', 'COMPLETED'] },
          startDate: { lte: endOfMonth },
          endDate: { gte: startOfMonth },
        },
        include: {
          user: { select: { displayName: true, avatarUrl: true, calendarColor: true } },
          vehicle: { select: { name: true } },
        },
        orderBy: { startDate: 'asc' },
      }),
    ]);

    const formattedEvents: FamilyEventItem[] = [];

    // 處理非循環事件
    for (const ev of rangeEvents) {
      formattedEvents.push(formatEvent(ev));
    }

    const daysInMonth = new Date(targetYear, targetMonth, 0).getDate();

    // 處理循環事件
    for (const ev of recurringEvents) {
      const origDate = ev.eventDate;
      const origMonth = origDate.getUTCMonth() + 1;
      const origDay = origDate.getUTCDate();
      const origDayOfWeek = origDate.getUTCDay();

      // 若事件起始日晚於查詢月份結束日，則不顯示
      if (origDate > endOfMonth) continue;

      // 檢查循環結束日期
      if (ev.recurringEndDate && ev.recurringEndDate < startOfMonth) continue;

      if (ev.recurringType === 'YEARLY') {
        if (origMonth === targetMonth) {
          const validDay = Math.min(origDay, daysInMonth);
          const dateStr = `${targetYear}-${pad2(targetMonth)}-${pad2(validDay)}`;
          formattedEvents.push(formatEvent(ev, dateStr));
        }
      } else if (ev.recurringType === 'MONTHLY') {
        const validDay = Math.min(origDay, daysInMonth);
        const dateStr = `${targetYear}-${pad2(targetMonth)}-${pad2(validDay)}`;
        // 檢查是否在循環結束日期之前
        const checkDate = new Date(Date.UTC(targetYear, targetMonth - 1, validDay));
        if (ev.recurringEndDate && checkDate > ev.recurringEndDate) continue;
        formattedEvents.push(formatEvent(ev, dateStr));
      } else if (ev.recurringType === 'WEEKLY') {
        for (let d = 1; d <= daysInMonth; d++) {
          const currentD = new Date(Date.UTC(targetYear, targetMonth - 1, d));
          if (currentD >= origDate && currentD.getUTCDay() === origDayOfWeek) {
            if (ev.recurringEndDate && currentD > ev.recurringEndDate) break;
            const dateStr = `${targetYear}-${pad2(targetMonth)}-${pad2(d)}`;
            const item = formatEvent(ev, dateStr);
            item.id = `${ev.id}_${d}`;
            formattedEvents.push(item);
          }
        }
      } else if (ev.recurringType === 'DAILY') {
        for (let d = 1; d <= daysInMonth; d++) {
          const currentD = new Date(Date.UTC(targetYear, targetMonth - 1, d));
          if (currentD >= origDate) {
            if (ev.recurringEndDate && currentD > ev.recurringEndDate) break;
            const dateStr = `${targetYear}-${pad2(targetMonth)}-${pad2(d)}`;
            const item = formatEvent(ev, dateStr);
            item.id = `${ev.id}_${d}`;
            formattedEvents.push(item);
          }
        }
      } else {
        // 未知循環類型，當一般事件處理
        if (origDate >= startOfMonth && origDate <= endOfMonth) {
          formattedEvents.push(formatEvent(ev));
        }
      }
    }

    // 將 CarBooking 轉換為 FamilyEventItem 合併顯示
    // 收集已透過 FamilyEvent needsCar 標記的日期範圍，避免重複
    // 使用 { authorId, startDate, endDate } 陣列比對，支援跨天事件
    const needsCarEventRanges: { authorId: string; start: string; end: string }[] = [];
    for (const ev of formattedEvents) {
      if (ev.needsCar) {
        needsCarEventRanges.push({
          authorId: ev.authorId,
          start: ev.eventDate,
          end: ev.endDate || ev.eventDate,
        });
      }
    }

    /** 判斷 CarBooking 是否已被 FamilyEvent needsCar 涵蓋（日期範圍重疊） */
    function isBookingCoveredByEvent(userId: string, bStart: string, bEnd: string): boolean {
      return needsCarEventRanges.some(r =>
        r.authorId === userId && r.start <= bEnd && r.end >= bStart
      );
    }

    const STATUS_LABEL: Record<string, string> = {
      RESERVED: '已預約',
      OUT: '使用中',
      COMPLETED: '已完成',
    };

    for (const booking of carBookings) {
      const bStartDate = booking.startDate.toISOString().split('T')[0];
      const bEndDate = booking.endDate.toISOString().split('T')[0];
      const isSameDay = bStartDate === bEndDate;

      // 若此預約已被同一使用者的 needsCar 事件日期範圍涵蓋，跳過避免重複
      if (isBookingCoveredByEvent(booking.userId, bStartDate, bEndDate)) continue;

      const statusText = STATUS_LABEL[booking.status] || booking.status;
      const title = `🚗 ${booking.user.displayName} 用車`;

      formattedEvents.push({
        id: `carbooking_${booking.id}`,
        authorId: booking.userId,
        author: {
          displayName: booking.user.displayName,
          avatarUrl: booking.user.avatarUrl,
          calendarColor: booking.user.calendarColor ?? null,
        },
        title,
        description: `${booking.purpose}${booking.purpose ? '｜' : ''}${statusText}`,
        eventDate: bStartDate,
        endDate: isSameDay ? null : bEndDate,
        eventTime: null,
        endTime: null,
        isAllDay: true,
        color: CAR_EVENT_COLOR,
        location: null,
        isRecurring: false,
        recurringType: null,
        recurringEndDate: null,
        needsCar: true,
        carStartTime: booking.startTime ?? null,
        carEndTime: booking.endTime ?? null,
        isImportant: false,
      });
    }

    // 加入台灣國定假日、彈性放假、紀念日
    const holidays = getTaiwanHolidays(targetYear, targetMonth);
    for (const h of holidays) {
      // 依類型設定顏色與圖示
      const emojiMap: Record<string, string> = { holiday: '🇹🇼', compensatory: '🔄', memorial: '📌', international: '🌍', folk: '🏮' };
      const labelMap: Record<string, string> = { holiday: '國定假日', compensatory: '彈性放假', memorial: '紀念日', international: '國際節日', folk: '民俗節日' };

      formattedEvents.push({
        id: `holiday_${h.date}_${h.type}`,
        authorId: 'system',
        author: { displayName: labelMap[h.type], avatarUrl: null },
        title: `${emojiMap[h.type]} ${h.name}`,
        description: h.description || null,
        eventDate: h.date,
        endDate: null,
        eventTime: null,
        endTime: null,
        isAllDay: true,
        color: HOLIDAY_COLORS[h.type] || HOLIDAY_COLORS.holiday,
        location: null,
        isRecurring: false,
        recurringType: null,
        recurringEndDate: null,
        needsCar: false,
        carStartTime: null,
        carEndTime: null,
        isImportant: false,
      });
    }

    // 依日期與時間排序（假日優先顯示）
    formattedEvents.sort((a, b) => {
      if (a.eventDate !== b.eventDate) {
        return a.eventDate.localeCompare(b.eventDate);
      }
      // 假日排最前
      const aIsHoliday = a.id.startsWith('holiday_') ? 0 : 1;
      const bIsHoliday = b.id.startsWith('holiday_') ? 0 : 1;
      if (aIsHoliday !== bIsHoliday) return aIsHoliday - bIsHoliday;
      if (a.isAllDay && !b.isAllDay) return -1;
      if (!a.isAllDay && b.isAllDay) return 1;
      return (a.eventTime || '').localeCompare(b.eventTime || '');
    });

    return NextResponse.json({ events: formattedEvents, holidays });
  } catch (error) {
    console.error('[GET /api/calendar] 查詢失敗:', error);
    return NextResponse.json({ error: '無法取得行事曆事件' }, { status: 500 });
  }
});

/**
 * POST /api/calendar
 *
 * 建立新行事曆事件
 */
export const POST = withTerminalOrAuth(async (actor, req: NextRequest) => {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const {
    authorId: requestedAuthorId,
    title,
    eventDate,
    endDate,
    description,
    eventTime,
    endTime,
    isAllDay = true,
    location,
    isRecurring = false,
    recurringType,
    recurringEndDate,
    needsCar: needsCarInput,
    vehicleId: vehicleIdInput,
    carStartTime: carStartTimeInput,
    carEndTime: carEndTimeInput,
    isImportant: isImportantInput,
  } = body;

  let targetUser: { id: string; displayName: string; calendarColor: string | null };
  if (actor.kind === 'user') {
    targetUser = {
      id: actor.user.id,
      displayName: actor.user.displayName,
      calendarColor: actor.user.calendarColor,
    };
  } else {
    if (typeof requestedAuthorId !== 'string' || !UUID_PATTERN.test(requestedAuthorId)) {
      return NextResponse.json(
        { error: '公用終端新增行程時請先選擇家庭成員' },
        { status: 400 },
      );
    }
    const member = await prisma.user.findUnique({
      where: { id: requestedAuthorId },
      select: { id: true, status: true, displayName: true, calendarColor: true },
    });
    if (!member || member.status !== 'ACTIVE') {
      return NextResponse.json({ error: '找不到選擇的家庭成員' }, { status: 400 });
    }
    targetUser = {
      id: member.id,
      displayName: member.displayName,
      calendarColor: member.calendarColor,
    };
  }

  // 驗證 title（勾選「需要用車」時標題可省略，自動填入「暱稱 用車」）
  const needsCar = needsCarInput === true;
  let eventTitle = typeof title === 'string' ? title.trim() : '';
  if (!eventTitle && needsCar) {
    eventTitle = `${targetUser.displayName} 用車`;
  }
  if (!eventTitle) {
    return NextResponse.json({ error: '標題為必填' }, { status: 400 });
  }
  if (eventTitle.length > 100) {
    return NextResponse.json({ error: '標題長度不能超過 100 字' }, { status: 400 });
  }

  // 驗證 eventDate
  if (typeof eventDate !== 'string' || !DATE_PATTERN.test(eventDate)) {
    return NextResponse.json(
      { error: 'eventDate 為必填，格式為 YYYY-MM-DD' },
      { status: 400 },
    );
  }
  const parsedDate = new Date(eventDate + 'T00:00:00Z');
  if (isNaN(parsedDate.getTime())) {
    return NextResponse.json({ error: '無效的日期' }, { status: 400 });
  }

  // 驗證 endDate
  let parsedEndDate: Date | null = null;
  if (endDate !== undefined && endDate !== null && endDate !== '') {
    if (typeof endDate !== 'string' || !DATE_PATTERN.test(endDate)) {
      return NextResponse.json({ error: 'endDate 格式應為 YYYY-MM-DD' }, { status: 400 });
    }
    parsedEndDate = new Date(endDate + 'T00:00:00Z');
    if (isNaN(parsedEndDate.getTime())) {
      return NextResponse.json({ error: '無效的結束日期' }, { status: 400 });
    }
    if (parsedEndDate < parsedDate) {
      return NextResponse.json({ error: '結束日期不能早於開始日期' }, { status: 400 });
    }
  }

  // 驗證 eventTime
  if (eventTime !== undefined && eventTime !== null && eventTime !== '') {
    if (typeof eventTime !== 'string' || !TIME_PATTERN.test(eventTime)) {
      return NextResponse.json(
        { error: 'eventTime 格式應為 HH:mm' },
        { status: 400 },
      );
    }
  }

  // 驗證 endTime
  if (endTime !== undefined && endTime !== null && endTime !== '') {
    if (typeof endTime !== 'string' || !TIME_PATTERN.test(endTime)) {
      return NextResponse.json(
        { error: 'endTime 格式應為 HH:mm' },
        { status: 400 },
      );
    }
  }

  // color 由目標成員個人的 calendarColor 決定（不再使用 per-event 顏色）
  const eventColor = targetUser.calendarColor || '#5a7a5a';

  // 驗證 recurringType
  if (isRecurring && recurringType) {
    if (!VALID_RECURRING_TYPES.includes(recurringType as (typeof VALID_RECURRING_TYPES)[number])) {
      return NextResponse.json(
        { error: '循環週期類型需為 YEARLY, MONTHLY, WEEKLY 或 DAILY' },
        { status: 400 },
      );
    }
  }

  // 驗證 recurringEndDate
  let parsedRecurringEndDate: Date | null = null;
  if (recurringEndDate !== undefined && recurringEndDate !== null && recurringEndDate !== '') {
    if (typeof recurringEndDate !== 'string' || !DATE_PATTERN.test(recurringEndDate)) {
      return NextResponse.json({ error: 'recurringEndDate 格式應為 YYYY-MM-DD' }, { status: 400 });
    }
    parsedRecurringEndDate = new Date(recurringEndDate + 'T00:00:00Z');
    if (isNaN(parsedRecurringEndDate.getTime())) {
      return NextResponse.json({ error: '無效的循環結束日期' }, { status: 400 });
    }
  }

  // 驗證 location
  if (location !== undefined && location !== null) {
    if (typeof location !== 'string' || location.trim().length > 200) {
      return NextResponse.json({ error: '地點長度不能超過 200 字' }, { status: 400 });
    }
  }

  if (vehicleIdInput !== undefined && vehicleIdInput !== null && vehicleIdInput !== '') {
    if (typeof vehicleIdInput !== 'string' || !UUID_PATTERN.test(vehicleIdInput)) {
      return NextResponse.json({ error: '無效的車輛 ID 格式' }, { status: 400 });
    }
  }

  try {
    const isImportant = isImportantInput === true;
    const requestedVehicleId =
      needsCar && typeof vehicleIdInput === 'string' && vehicleIdInput.trim() !== ''
        ? vehicleIdInput.trim()
        : null;

    const newEvent = await prisma.$transaction(async (tx) => {
      const created = await tx.familyEvent.create({
        data: {
          authorId: targetUser.id,
          title: eventTitle,
          description: typeof description === 'string' ? description.trim() : null,
          eventDate: parsedDate,
          endDate: parsedEndDate,
          eventTime: typeof eventTime === 'string' && eventTime.trim() !== '' ? eventTime.trim() : null,
          endTime: typeof endTime === 'string' && endTime.trim() !== '' ? endTime.trim() : null,
          isAllDay: Boolean(isAllDay),
          color: eventColor,
          location: typeof location === 'string' && location.trim() !== '' ? location.trim() : null,
          isRecurring: Boolean(isRecurring),
          recurringType: isRecurring && typeof recurringType === 'string' ? recurringType : null,
          recurringEndDate: parsedRecurringEndDate,
          needsCar,
          vehicleId: requestedVehicleId,
          carStartTime: needsCar && typeof carStartTimeInput === 'string' && TIME_PATTERN.test(carStartTimeInput) ? carStartTimeInput : null,
          carEndTime: needsCar && typeof carEndTimeInput === 'string' && TIME_PATTERN.test(carEndTimeInput) ? carEndTimeInput : null,
          isImportant,
        },
      });

      const resolvedVehicleId = await syncCalendarEventToBooking(tx, {
        eventId: created.id,
        userId: targetUser.id,
        title: eventTitle,
        eventDate: parsedDate,
        endDate: parsedEndDate,
        needsCar,
        vehicleId: requestedVehicleId,
        carStartTime: created.carStartTime,
        carEndTime: created.carEndTime,
      });

      if (resolvedVehicleId !== created.vehicleId) {
        await tx.familyEvent.update({
          where: { id: created.id },
          data: { vehicleId: resolvedVehicleId },
        });
      }

      return tx.familyEvent.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          author: { select: { displayName: true, avatarUrl: true, calendarColor: true } },
          vehicle: { select: { name: true } },
          carBookings: { select: { status: true }, orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
    });

    await logAudit({
      actorId: targetUser.id,
      action: AuditActions.CALENDAR_CREATE,
      resourceType: ResourceTypes.CALENDAR,
      resourceId: newEvent.id,
      outcome: Outcomes.SUCCESS,
      ...(actor.kind === 'terminal' ? { requestId: `terminal:${actor.terminal.id}` } : {}),
    });

    return NextResponse.json({ event: formatEvent(newEvent) }, { status: 201 });
  } catch (error) {
    if (error instanceof BookingSyncError) {
      return NextResponse.json(
        { error: error.message, conflicts: error.conflicts },
        { status: error.status },
      );
    }
    console.error('[POST /api/calendar] 建立事件失敗:', error);
    await logAudit({
      actorId: targetUser.id,
      action: AuditActions.CALENDAR_CREATE,
      resourceType: ResourceTypes.CALENDAR,
      resourceId: null,
      outcome: Outcomes.FAILURE,
    });
    return NextResponse.json({ error: '建立行事曆事件失敗' }, { status: 500 });
  }
});
