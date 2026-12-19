import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withTerminalOrAuth, getActorAttribution } from '@/lib/auth/middleware';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';
import {
  cleanupCalendarEventsForDeletedBookings,
  findVehicleBookingConflicts,
  syncBookingUpdatedToCalendarEvent,
} from '@/lib/car/booking-sync';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const VALID_TRANSITIONS: Record<string, string[]> = {
  RESERVED: ['OUT', 'CANCELLED'],
  OUT: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

/**
 * PATCH /api/car/bookings/[id]
 * 更新預約（狀態轉換 / 里程紀錄 / 用途修改）
 *
 * 狀態轉換規則：
 *   RESERVED → OUT / CANCELLED
 *   OUT → COMPLETED / CANCELLED
 *   COMPLETED / CANCELLED → 不可變更
 *
 * - OUT 時可填 startMileage
 * - COMPLETED 時可填 endMileage → 自動算 tripDistance，更新 Vehicle.currentMileage
 * - COMPLETED → countedDays = applyDays
 * - CANCELLED → countedDays = 0
 */
export const PATCH = withTerminalOrAuth(async (actor, req: NextRequest, routeCtx) => {
  const { id } = await routeCtx.params;
  const { actorId, requestId, isAdminOrTerminal } = getActorAttribution(actor);
  const mileageUserId = actor.kind === 'user' ? actor.user.id : undefined;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const booking = await prisma.carBooking.findUnique({
    where: { id },
    include: { vehicle: true },
  });

  if (!booking) {
    return NextResponse.json({ error: '找不到該預約' }, { status: 404 });
  }

  const { status, startMileage, endMileage, purpose, startDate, endDate, startTime, endTime, vehicleId } = body;

  // 若為內容修改或取消預約，僅本人或管理員可操作；出車/還車打卡開放共用車家庭成員協助
  const isEditingContent =
    purpose !== undefined ||
    startDate !== undefined ||
    endDate !== undefined ||
    startTime !== undefined ||
    endTime !== undefined ||
    vehicleId !== undefined ||
    status === 'CANCELLED';
  if (isEditingContent && booking.userId !== actorId && !isAdminOrTerminal) {
    return NextResponse.json({ error: '只有預約人或管理員可以修改或取消此預約' }, { status: 403 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: any = {};

  // 若提供 purpose 則更新用途
  if (purpose !== undefined) {
    updateData.purpose = (purpose as string).trim();
  }

  // 若提供日期／時間／車輛且狀態為 RESERVED 則更新
  if (booking.status === 'RESERVED') {
    if (vehicleId !== undefined && typeof vehicleId === 'string' && vehicleId.trim() !== '') {
      updateData.vehicleId = vehicleId.trim();
    }
    if (startDate !== undefined && typeof startDate === 'string') {
      const parsed = new Date(startDate + 'T00:00:00Z');
      if (!isNaN(parsed.getTime())) updateData.startDate = parsed;
    }
    if (endDate !== undefined && typeof endDate === 'string') {
      const parsed = new Date(endDate + 'T00:00:00Z');
      if (!isNaN(parsed.getTime())) updateData.endDate = parsed;
    }
    if (startTime !== undefined) {
      if (startTime === null || startTime === '') {
        updateData.startTime = null;
      } else if (typeof startTime === 'string' && TIME_PATTERN.test(startTime)) {
        updateData.startTime = startTime;
      } else {
        return NextResponse.json({ error: '用車時間格式應為 HH:mm' }, { status: 400 });
      }
    }
    if (endTime !== undefined) {
      if (endTime === null || endTime === '') {
        updateData.endTime = null;
      } else if (typeof endTime === 'string' && TIME_PATTERN.test(endTime)) {
        updateData.endTime = endTime;
      } else {
        return NextResponse.json({ error: '還車時間格式應為 HH:mm' }, { status: 400 });
      }
    }
    // 重新計算天數
    const newStart = updateData.startDate || booking.startDate;
    const newEnd = updateData.endDate || booking.endDate;
    if (updateData.startDate || updateData.endDate) {
      const days = Math.round((newEnd.getTime() - newStart.getTime()) / 86400000) + 1;
      updateData.applyDays = days > 0 ? days : 1;
    }
  }

  // 狀態變更
  if (status && typeof status === 'string') {
    const currentStatus = booking.status;
    const allowedNext = VALID_TRANSITIONS[currentStatus] || [];

    if (!allowedNext.includes(status)) {
      return NextResponse.json({
        error: `無法從 ${currentStatus} 轉換到 ${status}`,
      }, { status: 400 });
    }

    updateData.status = status;

    // 狀態 → OUT：記錄出車里程
    if (status === 'OUT') {
      if (startMileage != null) {
        updateData.startMileage = Number(startMileage);
      }
    }

    // 狀態 → COMPLETED：記錄還車里程、計算行駛距離
    if (status === 'COMPLETED') {
      updateData.countedDays = booking.applyDays;

      if (endMileage != null) {
        const endMileageNum = Number(endMileage);
        updateData.endMileage = endMileageNum;

        if (booking.startMileage != null) {
          updateData.tripDistance = endMileageNum - booking.startMileage;
        }
      }
    }

    // 狀態 → CANCELLED：計入天數 = 0
    if (status === 'CANCELLED') {
      updateData.countedDays = 0;
    }
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      // 修改 RESERVED 日期/時間/車輛時，檢查同車輛是否與其他預約衝突
      if (
        booking.status === 'RESERVED' &&
        (updateData.startDate ||
          updateData.endDate ||
          updateData.startTime !== undefined ||
          updateData.endTime !== undefined ||
          updateData.vehicleId)
      ) {
        const nextVehicleId = (updateData.vehicleId as string) || booking.vehicleId;
        const nextStart = (updateData.startDate as Date) || booking.startDate;
        const nextEnd = (updateData.endDate as Date) || booking.endDate;
        const nextStartTime =
          updateData.startTime !== undefined ? updateData.startTime : booking.startTime;
        const nextEndTime =
          updateData.endTime !== undefined ? updateData.endTime : booking.endTime;

        if (nextEnd < nextStart) {
          throw new Error('結束日期不能早於開始日期');
        }
        if (
          nextStart.getTime() === nextEnd.getTime() &&
          nextStartTime &&
          nextEndTime &&
          nextEndTime < nextStartTime
        ) {
          throw new Error('同日預約時，還車時間不能早於用車時間');
        }

        const conflicts = await findVehicleBookingConflicts(tx, {
          vehicleId: nextVehicleId,
          startDate: nextStart,
          endDate: nextEnd,
          startTime: nextStartTime,
          endTime: nextEndTime,
          excludeBookingId: booking.id,
        });
        if (conflicts.length > 0) {
          throw new Error('CONFLICT:該日期時段與其他預約衝突');
        }
      }

      const row = await tx.carBooking.update({
        where: { id },
        data: updateData,
        include: {
          user: { select: { id: true, displayName: true, avatarUrl: true, calendarColor: true } },
        },
      });

      await syncBookingUpdatedToCalendarEvent(tx, {
        familyEventId: booking.familyEventId,
        status: typeof status === 'string' ? status : undefined,
        purpose: updateData.purpose,
        vehicleId: updateData.vehicleId,
        startDate: updateData.startDate,
        endDate: updateData.startDate || updateData.endDate ? row.endDate : undefined,
        startTime: updateData.startTime,
        endTime: updateData.endTime,
      });

      // 狀態 → OUT 且有出車里程：建立里程記錄
      if (status === 'OUT' && updateData.startMileage != null) {
        await tx.carMileageLog.create({
          data: {
            vehicleId: booking.vehicleId,
            userId: mileageUserId ?? booking.userId,
            mileage: updateData.startMileage,
            source: 'BOOKING_START',
            note: `預約出車 — ${booking.purpose}`,
          },
        });
      }

      // 狀態 → COMPLETED 且有還車里程：更新 Vehicle.currentMileage + 建立里程記錄
      if (status === 'COMPLETED' && updateData.endMileage != null) {
        await tx.vehicle.update({
          where: { id: booking.vehicleId },
          data: { currentMileage: updateData.endMileage },
        });

        await tx.carMileageLog.create({
          data: {
            vehicleId: booking.vehicleId,
            userId: mileageUserId ?? booking.userId,
            mileage: updateData.endMileage,
            source: 'BOOKING_END',
            note: `還車完成 — ${booking.purpose}${updateData.tripDistance != null ? `，行駛 ${updateData.tripDistance} km` : ''}`,
          },
        });
      }

      return row;
    });

    await logAudit({
      actorId,
      requestId,
      action: status ? AuditActions.CAR_BOOKING_STATUS : AuditActions.CAR_BOOKING_UPDATE,
      resourceType: ResourceTypes.CAR_BOOKING,
      resourceId: id,
      outcome: Outcomes.SUCCESS,
    });

    return NextResponse.json({
      booking: {
        id: updated.id,
        vehicleId: updated.vehicleId,
        userId: updated.userId,
        user: updated.user,
        startDate: updated.startDate.toISOString().split('T')[0],
        endDate: updated.endDate.toISOString().split('T')[0],
        startTime: updated.startTime ?? null,
        endTime: updated.endTime ?? null,
        applyDays: updated.applyDays,
        purpose: updated.purpose,
        status: updated.status,
        countedDays: updated.countedDays,
        startMileage: updated.startMileage,
        endMileage: updated.endMileage,
        tripDistance: updated.tripDistance,
        isRecurring: updated.isRecurring,
        recurringType: updated.recurringType,
        parentBookingId: updated.parentBookingId,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('CONFLICT:')) {
      return NextResponse.json({ error: error.message.replace('CONFLICT:', '') }, { status: 409 });
    }
    if (error instanceof Error && (error.message === '結束日期不能早於開始日期' || error.message === '同日預約時，還車時間不能早於用車時間')) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[PATCH /api/car/bookings/:id] 更新失敗:', error);
    await logAudit({
      actorId,
      requestId,
      action: AuditActions.CAR_BOOKING_UPDATE,
      resourceType: ResourceTypes.CAR_BOOKING,
      resourceId: id,
      outcome: Outcomes.FAILURE,
    });
    return NextResponse.json({ error: '更新預約失敗' }, { status: 500 });
  }
});

/**
 * DELETE /api/car/bookings/[id]
 * 刪除預約（僅本人或 ADMIN；已出車/已完成不可刪）
 */
export const DELETE = withTerminalOrAuth(async (actor, _req: NextRequest, routeCtx) => {
  const { id } = await routeCtx.params;
  const { actorId, requestId, isAdminOrTerminal } = getActorAttribution(actor);

  const booking = await prisma.carBooking.findUnique({ where: { id } });
  if (!booking) {
    return NextResponse.json({ error: '找不到該預約' }, { status: 404 });
  }

  // 只有本人、ADMIN 或授權家庭公用終端可刪除
  if (booking.userId !== actorId && !isAdminOrTerminal) {
    return NextResponse.json({ error: '權限不足' }, { status: 403 });
  }

  // 已出車或已完成不可刪除
  if (booking.status === 'OUT' || booking.status === 'COMPLETED') {
    return NextResponse.json({ error: '已出車或已完成的預約不可刪除' }, { status: 400 });
  }

  try {
    await prisma.$transaction(async (tx) => {
      const eventIdsToCleanup: Array<string | null> = [booking.familyEventId];

      // 若為循環母預約，一併刪除尚未出車的子預約與其對應純預約行事曆
      if (booking.isRecurring) {
        const children = await tx.carBooking.findMany({
          where: { parentBookingId: id, status: 'RESERVED' },
          select: { id: true, familyEventId: true },
        });
        eventIdsToCleanup.push(...children.map((c) => c.familyEventId));

        if (children.length > 0) {
          await tx.carBooking.deleteMany({
            where: { id: { in: children.map((c) => c.id) } },
          });
        }
      }

      await tx.carBooking.delete({ where: { id } });
      await cleanupCalendarEventsForDeletedBookings(tx, eventIdsToCleanup);
    });

    await logAudit({
      actorId,
      requestId,
      action: AuditActions.CAR_BOOKING_CANCEL,
      resourceType: ResourceTypes.CAR_BOOKING,
      resourceId: id,
      outcome: Outcomes.SUCCESS,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[DELETE /api/car/bookings/:id] 刪除失敗:', error);
    await logAudit({
      actorId,
      requestId,
      action: AuditActions.CAR_BOOKING_CANCEL,
      resourceType: ResourceTypes.CAR_BOOKING,
      resourceId: id,
      outcome: Outcomes.FAILURE,
    });
    return NextResponse.json({ error: '刪除預約失敗' }, { status: 500 });
  }
});
