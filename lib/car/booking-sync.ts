import type { Prisma } from '@prisma/client';

type TxClient = Prisma.TransactionClient;

export class BookingSyncError extends Error {
  status: number;
  conflicts?: Array<{
    id: string;
    userId: string;
    displayName: string;
    startDate: string;
    endDate: string;
  }>;

  constructor(
    message: string,
    status = 400,
    conflicts?: BookingSyncError['conflicts'],
  ) {
    super(message);
    this.name = 'BookingSyncError';
    this.status = status;
    this.conflicts = conflicts;
  }
}

export function calcApplyDays(start: Date, end: Date): number {
  const diffMs = end.getTime() - start.getTime();
  const days = Math.floor(diffMs / 86400000) + 1;
  return days > 0 ? days : 1;
}

/**
 * 解析目標車輛 ID：
 * - 若有指定 vehicleId，驗證車輛存在且啟用
 * - 若未指定，自動選取系統第一台啟用中車輛；若尚無車輛則回傳 null
 */
export async function resolveTargetVehicleId(
  tx: TxClient,
  requestedVehicleId?: string | null,
): Promise<string | null> {
  if (requestedVehicleId) {
    const vehicle = await tx.vehicle.findUnique({
      where: { id: requestedVehicleId },
      select: { id: true, isActive: true },
    });
    if (!vehicle || !vehicle.isActive) {
      throw new BookingSyncError('找不到指定的車輛或車輛已停用', 404);
    }
    return vehicle.id;
  }

  const firstActive = await tx.vehicle.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  return firstActive?.id ?? null;
}

async function findVehicleBookingConflicts(
  tx: TxClient,
  vehicleId: string,
  startDate: Date,
  endDate: Date,
  excludeBookingId?: string,
) {
  const rows = await tx.carBooking.findMany({
    where: {
      vehicleId,
      status: { in: ['RESERVED', 'OUT'] },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
    },
    include: {
      user: { select: { displayName: true } },
    },
    orderBy: { startDate: 'asc' },
  });

  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    displayName: r.user.displayName,
    startDate: r.startDate.toISOString().split('T')[0],
    endDate: r.endDate.toISOString().split('T')[0],
  }));
}

/**
 * 方向 A：行事曆事件建立／編輯時同步關聯的 CarBooking
 */
export async function syncCalendarEventToBooking(
  tx: TxClient,
  params: {
    eventId: string;
    userId: string;
    title: string;
    eventDate: Date;
    endDate: Date | null;
    needsCar: boolean;
    vehicleId?: string | null;
  },
): Promise<string | null> {
  const { eventId, userId, title, eventDate, endDate, needsCar, vehicleId } = params;

  const existingBooking = await tx.carBooking.findFirst({
    where: { familyEventId: eventId },
    orderBy: { createdAt: 'desc' },
  });

  if (!needsCar) {
    if (existingBooking) {
      if (existingBooking.status === 'OUT' || existingBooking.status === 'COMPLETED') {
        throw new BookingSyncError(
          '此行程關聯的用車預約已出車或已完成，無法取消用車標記',
          400,
        );
      }
      await tx.carBooking.delete({ where: { id: existingBooking.id } });
    }
    return null;
  }

  const targetVehicleId = await resolveTargetVehicleId(tx, vehicleId);
  if (!targetVehicleId) {
    // 系統尚未設定任何啟用車輛時，保留行事曆用車標記但暫不建立預約紀錄
    return null;
  }

  const bookingStart = eventDate;
  const bookingEnd = endDate ?? eventDate;
  const applyDays = calcApplyDays(bookingStart, bookingEnd);

  if (existingBooking) {
    if (existingBooking.status === 'OUT' || existingBooking.status === 'COMPLETED') {
      if (vehicleId && vehicleId !== existingBooking.vehicleId) {
        throw new BookingSyncError(
          '此用車預約已出車或已完成，無法更換車輛',
          400,
        );
      }
      if (existingBooking.status === 'OUT') {
        await tx.carBooking.update({
          where: { id: existingBooking.id },
          data: { purpose: title },
        });
      }
      return existingBooking.vehicleId;
    }

    if (existingBooking.status === 'RESERVED') {
      const conflicts = await findVehicleBookingConflicts(
        tx,
        targetVehicleId,
        bookingStart,
        bookingEnd,
        existingBooking.id,
      );
      if (conflicts.length > 0) {
        const c = conflicts[0];
        throw new BookingSyncError(
          `該車輛於此時段已有 ${c.displayName} 的預約（${c.startDate} ~ ${c.endDate}），請更換日期或車輛`,
          409,
          conflicts,
        );
      }

      await tx.carBooking.update({
        where: { id: existingBooking.id },
        data: {
          vehicleId: targetVehicleId,
          userId,
          startDate: bookingStart,
          endDate: bookingEnd,
          applyDays,
          purpose: title,
        },
      });
      return targetVehicleId;
    }
  }

  const conflicts = await findVehicleBookingConflicts(
    tx,
    targetVehicleId,
    bookingStart,
    bookingEnd,
  );
  if (conflicts.length > 0) {
    const c = conflicts[0];
    throw new BookingSyncError(
      `該車輛於此時段已有 ${c.displayName} 的預約（${c.startDate} ~ ${c.endDate}），請更換日期或車輛`,
      409,
      conflicts,
    );
  }

  await tx.carBooking.create({
    data: {
      vehicleId: targetVehicleId,
      userId,
      startDate: bookingStart,
      endDate: bookingEnd,
      applyDays,
      purpose: title,
      status: 'RESERVED',
      familyEventId: eventId,
    },
  });

  return targetVehicleId;
}

/**
 * 方向 A：刪除行事曆事件前檢查並同步刪除關聯預約
 */
export async function deleteBookingsForCalendarEvent(
  tx: TxClient,
  eventId: string,
): Promise<void> {
  const linkedBookings = await tx.carBooking.findMany({
    where: { familyEventId: eventId },
    select: { id: true, status: true },
  });

  if (linkedBookings.some((b) => b.status === 'OUT' || b.status === 'COMPLETED')) {
    throw new BookingSyncError(
      '關聯的用車預約已出車或已完成，無法直接刪除；請先至車輛管理處理',
      400,
    );
  }

  if (linkedBookings.length > 0) {
    await tx.carBooking.deleteMany({
      where: { familyEventId: eventId },
    });
  }
}

/**
 * 方向 B：建立車輛預約時同步產生對應的 FamilyEvent，並回傳 familyEventId
 */
export async function createCalendarEventForBooking(
  tx: TxClient,
  params: {
    userId: string;
    userColor: string | null;
    vehicleId: string;
    startDate: Date;
    endDate: Date;
    purpose: string;
  },
): Promise<string> {
  const { userId, userColor, vehicleId, startDate, endDate, purpose } = params;
  const isSameDay = startDate.getTime() === endDate.getTime();

  const ev = await tx.familyEvent.create({
    data: {
      authorId: userId,
      title: purpose,
      eventDate: startDate,
      endDate: isSameDay ? null : endDate,
      isAllDay: true,
      color: userColor || '#5a7a5a',
      needsCar: true,
      vehicleId,
      isImportant: false,
    },
    select: { id: true },
  });

  return ev.id;
}

/**
 * 方向 B：更新車輛預約時同步更新或取消關聯 FamilyEvent
 */
export async function syncBookingUpdatedToCalendarEvent(
  tx: TxClient,
  params: {
    familyEventId: string | null;
    status?: string;
    purpose?: string;
    startDate?: Date;
    endDate?: Date;
  },
): Promise<void> {
  const { familyEventId, status, purpose, startDate, endDate } = params;
  if (!familyEventId) return;

  const existing = await tx.familyEvent.findUnique({
    where: { id: familyEventId },
    select: { id: true },
  });
  if (!existing) return;

  if (status === 'CANCELLED') {
    await tx.familyEvent.update({
      where: { id: familyEventId },
      data: {
        needsCar: false,
        vehicleId: null,
        carStartTime: null,
        carEndTime: null,
      },
    });
    return;
  }

  const updateData: Prisma.FamilyEventUpdateInput = {};
  if (purpose !== undefined) {
    updateData.title = purpose;
  }
  if (startDate !== undefined && endDate !== undefined) {
    updateData.eventDate = startDate;
    updateData.endDate = startDate.getTime() === endDate.getTime() ? null : endDate;
  }

  if (Object.keys(updateData).length > 0) {
    await tx.familyEvent.update({
      where: { id: familyEventId },
      data: updateData,
    });
  }
}

/**
 * 方向 B：刪除車輛預約時同步刪除純預約事件，或僅清除既有家庭行程的用車標記
 */
export async function cleanupCalendarEventsForDeletedBookings(
  tx: TxClient,
  familyEventIds: Array<string | null | undefined>,
): Promise<void> {
  const uniqueIds = Array.from(
    new Set(familyEventIds.filter((id): id is string => Boolean(id))),
  );
  if (uniqueIds.length === 0) return;

  const events = await tx.familyEvent.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      description: true,
      location: true,
      eventTime: true,
      isImportant: true,
      isRecurring: true,
      subscriptionId: true,
    },
  });

  for (const ev of events) {
    const isPureBookingEvent =
      !ev.description &&
      !ev.location &&
      !ev.eventTime &&
      !ev.isImportant &&
      !ev.isRecurring &&
      !ev.subscriptionId;

    if (isPureBookingEvent) {
      await tx.familyEvent.delete({ where: { id: ev.id } });
    } else {
      await tx.familyEvent.update({
        where: { id: ev.id },
        data: {
          needsCar: false,
          vehicleId: null,
          carStartTime: null,
          carEndTime: null,
        },
      });
    }
  }
}
