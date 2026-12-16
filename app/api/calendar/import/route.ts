import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withAuth } from '@/lib/auth/middleware';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';
import { parseIcs, type ParsedIcsEvent } from '@/lib/calendar/ics';

const MAX_ICS_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function filterByDateRange(
  events: ParsedIcsEvent[],
  fromDate: string | null,
  toDate: string | null,
): ParsedIcsEvent[] {
  return events.filter((ev) => {
    const evEnd = ev.endDate || ev.eventDate;
    if (fromDate) {
      if (ev.isRecurring) {
        if (ev.recurringEndDate && ev.recurringEndDate < fromDate) return false;
      } else if (evEnd < fromDate) {
        return false;
      }
    }
    if (toDate && ev.eventDate > toDate) {
      return false;
    }
    return true;
  });
}

/**
 * POST /api/calendar/import
 * 解析並匯入上傳的 .ics 檔案（支援 preview 與 import 兩段模式）
 */
export const POST = withAuth(async ({ user }, req: NextRequest) => {
  let icsText = '';
  let mode: 'preview' | 'import' = 'preview';
  let fromDate: string | null = null;
  let toDate: string | null = null;
  let isImportant = false;

  const contentType = req.headers.get('content-type') || '';

  try {
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        return NextResponse.json({ error: '請選擇要上傳的 .ics 檔案' }, { status: 400 });
      }
      if (file.size > MAX_ICS_FILE_BYTES) {
        return NextResponse.json({ error: '檔案大小不可超過 5 MB' }, { status: 400 });
      }
      icsText = await file.text();
      mode = formData.get('mode') === 'import' ? 'import' : 'preview';
      const rawFrom = formData.get('fromDate');
      const rawTo = formData.get('toDate');
      fromDate = typeof rawFrom === 'string' && DATE_PATTERN.test(rawFrom) ? rawFrom : null;
      toDate = typeof rawTo === 'string' && DATE_PATTERN.test(rawTo) ? rawTo : null;
      isImportant = formData.get('isImportant') === 'true';
    } else {
      const body = (await req.json()) as {
        icsText?: string;
        mode?: string;
        fromDate?: string | null;
        toDate?: string | null;
        isImportant?: boolean;
      };
      if (typeof body.icsText !== 'string' || !body.icsText.trim()) {
        return NextResponse.json({ error: '請提供有效的 .ics 內容' }, { status: 400 });
      }
      if (Buffer.byteLength(body.icsText, 'utf-8') > MAX_ICS_FILE_BYTES) {
        return NextResponse.json({ error: '檔案內容過大（超過 5 MB）' }, { status: 400 });
      }
      icsText = body.icsText;
      mode = body.mode === 'import' ? 'import' : 'preview';
      fromDate = body.fromDate && DATE_PATTERN.test(body.fromDate) ? body.fromDate : null;
      toDate = body.toDate && DATE_PATTERN.test(body.toDate) ? body.toDate : null;
      isImportant = body.isImportant === true;
    }
  } catch {
    return NextResponse.json({ error: '無法讀取上傳的檔案內容' }, { status: 400 });
  }

  const parsed = parseIcs(icsText);
  if (!parsed.isValidCalendar) {
    return NextResponse.json(
      { error: '檔案格式不正確，請上傳標準的 Google / Apple 行事曆 .ics 檔案' },
      { status: 400 },
    );
  }

  const filtered = filterByDateRange(parsed.events, fromDate, toDate);

  // 對同一檔案內的重複 UID 去重
  const dedupMap = new Map<string, ParsedIcsEvent>();
  for (const ev of filtered) {
    dedupMap.set(ev.uid, ev);
  }
  const uniqueEvents = Array.from(dedupMap.values());

  if (mode === 'preview') {
    return NextResponse.json({
      calendarName: parsed.calendarName,
      totalInFile: parsed.events.length,
      matchedCount: uniqueEvents.length,
      previewEvents: uniqueEvents.slice(0, 20),
    });
  }

  if (uniqueEvents.length === 0) {
    return NextResponse.json({ error: '所選日期區間內沒有可匯入的行程' }, { status: 400 });
  }

  if (uniqueEvents.length > 2000) {
    return NextResponse.json(
      { error: `單次匯入上限為 2000 筆行程（目前符合 ${uniqueEvents.length} 筆），請縮小日期範圍後再匯入` },
      { status: 400 },
    );
  }

  const eventColor = user.calendarColor || '#5a7a5a';
  const uids = uniqueEvents.map((e) => e.uid);

  // 找出本人手動建立或過往已匯入過的相同 externalUid（不含其他訂閱鏡像），避免重複匯入
  const existingRows = await prisma.familyEvent.findMany({
    where: {
      authorId: user.id,
      subscriptionId: null,
      externalUid: { in: uids },
    },
    select: { externalUid: true },
  });
  const existingUids = new Set(existingRows.map((r) => r.externalUid).filter(Boolean));

  const toCreate = uniqueEvents
    .filter((ev) => !existingUids.has(ev.uid))
    .map((ev) => ({
      authorId: user.id,
      subscriptionId: null,
      externalUid: ev.uid,
      title: ev.title,
      description: ev.description,
      eventDate: new Date(`${ev.eventDate}T00:00:00Z`),
      endDate: ev.endDate ? new Date(`${ev.endDate}T00:00:00Z`) : null,
      eventTime: ev.eventTime,
      endTime: ev.endTime,
      isAllDay: ev.isAllDay,
      color: eventColor,
      location: ev.location,
      isRecurring: ev.isRecurring,
      recurringType: ev.recurringType,
      recurringEndDate: ev.recurringEndDate ? new Date(`${ev.recurringEndDate}T00:00:00Z`) : null,
      needsCar: false,
      isImportant,
    }));

  if (toCreate.length > 0) {
    await prisma.familyEvent.createMany({ data: toCreate });
  }

  await logAudit({
    actorId: user.id,
    action: AuditActions.CALENDAR_CREATE,
    resourceType: ResourceTypes.CALENDAR,
    resourceId: null,
    outcome: Outcomes.SUCCESS,
  });

  return NextResponse.json(
    {
      imported: toCreate.length,
      skipped: uniqueEvents.length - toCreate.length,
      total: uniqueEvents.length,
    },
    { status: 201 },
  );
});
