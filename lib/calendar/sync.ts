import dns from 'node:dns/promises';
import net from 'node:net';
import { prisma } from '@/lib/db/client';
import { parseIcs, type ParsedIcsEvent } from './ics';

const MAX_ICS_BYTES = 5 * 1024 * 1024; // 5 MB 上限
const FETCH_TIMEOUT_MS = 12_000;
const HISTORY_CUTOFF_DAYS = 180; // 訂閱同步預設保留近半年內至未來的單次事件（循環事件全部保留）
export const STALE_SYNC_INTERVAL_MS = 30 * 60 * 1000; // 30 分鐘自動過期重整門檻

// 進程內併發去重鎖：避免同實例同時對同一訂閱重複發起抓取
const inFlightSubscriptionSyncs = new Map<string, Promise<{
  syncedCount: number;
  created: number;
  updated: number;
  deleted: number;
}>>();

/** 判斷 IPv4 / IPv6 是否為私人、迴環或保留位址（SSRF 防護） */
export function isPrivateOrReservedIp(ip: string): boolean {
  const cleanIp = ip.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(cleanIp)) {
    if (cleanIp === '::' || cleanIp === '::1') return true;
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true; // ULA
    if (cleanIp.startsWith('fe80')) return true; // link-local
    // IPv4-mapped IPv6 ::ffff:127.0.0.1
    if (cleanIp.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(cleanIp.slice(7));
    }
    return false;
  }

  return true;
}

/** 驗證並正規化外部 iCal URL（將 webcal:// 轉 https://，阻擋非 HTTPS 與內網位址） */
export async function validateIcsUrl(rawInput: string): Promise<URL> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('請輸入 Google 行事曆 iCal 網址');
  }

  const normalized = trimmed.replace(/^webcal:\/\//i, 'https://');

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('網址格式不正確');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('僅支援 https:// 或 webcal:// 開頭的加密 iCal 網址');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('不允許存取本機或內部網路位址');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('不允許存取私有或保留 IP 位址');
    }
  } else {
    try {
      const addresses = await dns.lookup(host, { all: true });
      if (addresses.length === 0 || addresses.some((a) => isPrivateOrReservedIp(a.address))) {
        throw new Error('目標網址解析為不安全的內部 IP 位址');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('不安全')) throw err;
      throw new Error('無法解析行事曆網址的主機名稱');
    }
  }

  return parsed;
}

/** 遮罩含私密 token 的 iCal 網址，避免外洩給前端 */
export function maskIcsUrl(icsUrl: string): string {
  try {
    const u = new URL(icsUrl);
    const segments = u.pathname.split('/').filter(Boolean);
    const tail = segments.length > 0 ? segments[segments.length - 1] : '';
    return `${u.origin}/.../${tail}`;
  } catch {
    return 'https://...';
  }
}

/** 安全下載外部 .ics 檔案內容（追縱有限 redirect 並限制檔案大小） */
export async function fetchIcsContent(rawUrl: string): Promise<string> {
  let currentUrl = await validateIcsUrl(rawUrl);

  for (let hop = 0; hop < 4; hop += 1) {
    const res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1',
        'User-Agent': 'ShiriCalendarSync/1.0',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('行事曆伺服器回傳無效的重導向');
      const nextUrl = new URL(loc, currentUrl);
      currentUrl = await validateIcsUrl(nextUrl.toString());
      continue;
    }

    if (!res.ok) {
      if (res.status === 404) {
        throw new Error('找不到該 Google 行事曆（請確認私密位址或公開設定是否正確）');
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error('無法讀取該行事曆（請確認複製的是「iCal 格式的私密位址」，或日曆已設為公開）');
      }
      throw new Error(`無法抓取行事曆（HTTP ${res.status}）`);
    }

    const contentLength = res.headers.get('content-length');
    if (contentLength && Number(contentLength) > MAX_ICS_BYTES) {
      throw new Error('行事曆檔案過大（超過 5 MB 上限）');
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_ICS_BYTES) {
      throw new Error('行事曆檔案過大（超過 5 MB 上限）');
    }

    return new TextDecoder('utf-8').decode(buf);
  }

  throw new Error('重導向次數過多');
}

function getCutoffDateStr(): string {
  const d = new Date();
  d.setDate(d.getDate() - HISTORY_CUTOFF_DAYS);
  return d.toISOString().split('T')[0];
}

export function filterEventsForSubscription(events: ParsedIcsEvent[]): ParsedIcsEvent[] {
  const cutoff = getCutoffDateStr();
  return events.filter((ev) => {
    if (ev.isRecurring) {
      if (ev.recurringEndDate && ev.recurringEndDate < cutoff) return false;
      return true;
    }
    const endOrStart = ev.endDate || ev.eventDate;
    return endOrStart >= cutoff;
  });
}

/**
 * 執行指定訂閱的雲端同步
 */
export async function syncCalendarSubscription(subscriptionId: string): Promise<{
  syncedCount: number;
  created: number;
  updated: number;
  deleted: number;
}> {
  const sub = await prisma.calendarSubscription.findUnique({
    where: { id: subscriptionId },
  });

  if (!sub) {
    throw new Error('找不到此行事曆訂閱');
  }

  try {
    const rawIcs = await fetchIcsContent(sub.icsUrl);
    const parsed = parseIcs(rawIcs);

    if (!parsed.isValidCalendar) {
      throw new Error('網址回傳的內容不是有效的 .ics 行事曆格式');
    }

    const filteredEvents = filterEventsForSubscription(parsed.events);

    // 同一份 .ics 若意外出現重複 UID，只保留最後一筆
    const dedupMap = new Map<string, ParsedIcsEvent>();
    for (const ev of filteredEvents) {
      dedupMap.set(ev.uid, ev);
    }
    const uniqueEvents = Array.from(dedupMap.values());
    const incomingUids = new Set(uniqueEvents.map((e) => e.uid));

    let created = 0;
    let updated = 0;
    let deleted = 0;

    await prisma.$transaction(
      async (tx) => {
        const existingRows = await tx.familyEvent.findMany({
          where: { subscriptionId: sub.id },
          select: {
            id: true,
            externalUid: true,
            title: true,
            description: true,
            eventDate: true,
            endDate: true,
            eventTime: true,
            endTime: true,
            isAllDay: true,
            color: true,
            location: true,
            isRecurring: true,
            recurringType: true,
            recurringEndDate: true,
          },
        });

        const existingByUid = new Map<string, (typeof existingRows)[number]>();
        const idsToDelete: string[] = [];

        for (const row of existingRows) {
          if (!row.externalUid || !incomingUids.has(row.externalUid)) {
            idsToDelete.push(row.id);
          } else if (existingByUid.has(row.externalUid)) {
            idsToDelete.push(row.id); // 清除歷史殘留重複筆
          } else {
            existingByUid.set(row.externalUid, row);
          }
        }

        if (idsToDelete.length > 0) {
          await tx.familyEvent.deleteMany({
            where: { id: { in: idsToDelete } },
          });
          deleted = idsToDelete.length;
        }

        const toCreate: Array<{
          authorId: string;
          subscriptionId: string;
          externalUid: string;
          title: string;
          description: string | null;
          eventDate: Date;
          endDate: Date | null;
          eventTime: string | null;
          endTime: string | null;
          isAllDay: boolean;
          color: string;
          location: string | null;
          isRecurring: boolean;
          recurringType: string | null;
          recurringEndDate: Date | null;
          needsCar: boolean;
          isImportant: boolean;
        }> = [];

        for (const ev of uniqueEvents) {
          const existingRow = existingByUid.get(ev.uid);
          const nextEndDateStr = ev.endDate;
          const nextRecEndDateStr = ev.recurringEndDate;

          if (!existingRow) {
            toCreate.push({
              authorId: sub.userId,
              subscriptionId: sub.id,
              externalUid: ev.uid,
              title: ev.title,
              description: ev.description,
              eventDate: new Date(`${ev.eventDate}T00:00:00Z`),
              endDate: nextEndDateStr ? new Date(`${nextEndDateStr}T00:00:00Z`) : null,
              eventTime: ev.eventTime,
              endTime: ev.endTime,
              isAllDay: ev.isAllDay,
              color: sub.color,
              location: ev.location,
              isRecurring: ev.isRecurring,
              recurringType: ev.recurringType,
              recurringEndDate: nextRecEndDateStr ? new Date(`${nextRecEndDateStr}T00:00:00Z`) : null,
              needsCar: false,
              isImportant: false,
            });
            continue;
          }

          const oldEventDate = existingRow.eventDate.toISOString().split('T')[0];
          const oldEndDate = existingRow.endDate ? existingRow.endDate.toISOString().split('T')[0] : null;
          const oldRecEndDate = existingRow.recurringEndDate
            ? existingRow.recurringEndDate.toISOString().split('T')[0]
            : null;

          const hasChanged =
            existingRow.title !== ev.title ||
            existingRow.description !== ev.description ||
            oldEventDate !== ev.eventDate ||
            oldEndDate !== nextEndDateStr ||
            existingRow.eventTime !== ev.eventTime ||
            existingRow.endTime !== ev.endTime ||
            existingRow.isAllDay !== ev.isAllDay ||
            existingRow.color !== sub.color ||
            existingRow.location !== ev.location ||
            existingRow.isRecurring !== ev.isRecurring ||
            existingRow.recurringType !== ev.recurringType ||
            oldRecEndDate !== nextRecEndDateStr;

          if (hasChanged) {
            await tx.familyEvent.update({
              where: { id: existingRow.id },
              data: {
                title: ev.title,
                description: ev.description,
                eventDate: new Date(`${ev.eventDate}T00:00:00Z`),
                endDate: nextEndDateStr ? new Date(`${nextEndDateStr}T00:00:00Z`) : null,
                eventTime: ev.eventTime,
                endTime: ev.endTime,
                isAllDay: ev.isAllDay,
                color: sub.color,
                location: ev.location,
                isRecurring: ev.isRecurring,
                recurringType: ev.recurringType,
                recurringEndDate: nextRecEndDateStr ? new Date(`${nextRecEndDateStr}T00:00:00Z`) : null,
              },
            });
            updated += 1;
          }
        }

        if (toCreate.length > 0) {
          await tx.familyEvent.createMany({ data: toCreate });
          created = toCreate.length;
        }

        await tx.calendarSubscription.update({
          where: { id: sub.id },
          data: {
            lastSyncedAt: new Date(),
            lastSyncStatus: 'SUCCESS',
            lastSyncError: null,
            lastEventCount: uniqueEvents.length,
          },
        });
      },
      { timeout: 15000 },
    );

    return {
      syncedCount: uniqueEvents.length,
      created,
      updated,
      deleted,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '同步失敗';
    await prisma.calendarSubscription
      .update({
        where: { id: sub.id },
        data: {
          lastSyncedAt: new Date(),
          lastSyncStatus: 'ERROR',
          lastSyncError: msg.slice(0, 200),
        },
      })
      .catch(() => {});
    throw new Error(msg);
  }
}

/**
 * 帶併發去重鎖的訂閱同步包裝，供自動同步與排程使用
 */
async function syncSubscriptionWithDedup(subscriptionId: string) {
  const existing = inFlightSubscriptionSyncs.get(subscriptionId);
  if (existing) return existing;

  const task = syncCalendarSubscription(subscriptionId).finally(() => {
    inFlightSubscriptionSyncs.delete(subscriptionId);
  });
  inFlightSubscriptionSyncs.set(subscriptionId, task);
  return task;
}

/**
 * 批次檢查並同步過期（或全部）的行事曆訂閱：
 * - 傳入 userId 時僅處理該使用者有權限查看的訂閱（自己建立或已家庭共用）
 * - 使用資料庫原子搶佔條件（lastSyncedAt < cutoff）防止 Vercel 多實例重複向 Google 抓取
 * - 回傳僅含數量摘要，絕不曝露任何 iCal 私密網址
 */
export async function syncStaleSubscriptions(options?: {
  userId?: string;
  staleMs?: number;
  forceAll?: boolean;
}): Promise<{
  checked: number;
  synced: number;
  changedEvents: number;
  hasChanges: boolean;
  failed: number;
}> {
  const staleMs = options?.staleMs ?? STALE_SYNC_INTERVAL_MS;
  const forceAll = options?.forceAll ?? false;
  const cutoff = new Date(Date.now() - staleMs);

  const whereClause = options?.userId
    ? {
        AND: [
          {
            OR: [{ userId: options.userId }, { isShared: true }],
          },
          ...(forceAll
            ? []
            : [{ OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: cutoff } }] }]),
        ],
      }
    : forceAll
      ? {}
      : { OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: cutoff } }] };

  const candidates = await prisma.calendarSubscription.findMany({
    where: whereClause,
    select: { id: true },
    orderBy: [{ lastSyncedAt: 'asc' }],
  });

  if (candidates.length === 0) {
    return {
      checked: 0,
      synced: 0,
      changedEvents: 0,
      hasChanges: false,
      failed: 0,
    };
  }

  let synced = 0;
  let changedEvents = 0;
  let failed = 0;

  for (const sub of candidates) {
    // 非 forceAll 時先以資料庫條件原子搶佔同步權，避免多家人同時開啟頁面重複抓 Google
    if (!forceAll) {
      const claimTime = new Date();
      const claimed = await prisma.calendarSubscription.updateMany({
        where: {
          id: sub.id,
          OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: cutoff } }],
        },
        data: { lastSyncedAt: claimTime },
      });
      if (claimed.count === 0) {
        continue;
      }
    }

    try {
      const res = await syncSubscriptionWithDedup(sub.id);
      synced += 1;
      changedEvents += res.created + res.updated + res.deleted;
    } catch {
      failed += 1;
    }
  }

  return {
    checked: candidates.length,
    synced,
    changedEvents,
    hasChanges: changedEvents > 0,
    failed,
  };
}
