/**
 * RFC 5545 iCalendar (.ics) 解析器
 *
 * 專門處理 Google / Apple / Outlook 匯出與訂閱的 .ics 內容：
 * - 展開折行 (unfolding) 與字元跳脫還原
 * - 忽略 VALARM 巢狀區塊避免污染事件標題與描述
 * - 正確處理全天事件 DTEND 排他結束日 (-1 天)
 * - 將 UTC / IANA 時區事件轉換為 Asia/Taipei 本地日期與 HH:mm
 * - 映射常見 RRULE (DAILY / WEEKLY / MONTHLY / YEARLY)
 */

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  eventDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD (單天事件為 null)
  eventTime: string | null; // HH:mm
  endTime: string | null; // HH:mm
  isAllDay: boolean;
  isRecurring: boolean;
  recurringType: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | null;
  recurringEndDate: string | null; // YYYY-MM-DD
}

const TAIPEI_TZ = 'Asia/Taipei';
const VALID_FREQS = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);

const taipeiFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TAIPEI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function unescapeIcsText(raw: string): string {
  return raw
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

/** 依 RFC 5545 展開折行（CRLF/LF 後接空白或 Tab 代表延續上一行） */
function unfoldIcsLines(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const unfolded = normalized.replace(/\n[ \t]/g, '');
  return unfolded.split('\n');
}

function formatPartsInTaipei(date: Date): { date: string; time: string } {
  const parts = taipeiFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${hour}:${map.minute}`,
  };
}

/** 計算指定 IANA 時區相對 UTC 的偏移（當時區無效時回傳 null） */
function zonedWallTimeToUtcDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): Date | null {
  try {
    const approxUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(approxUtc);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const tzHour = map.hour === '24' ? 0 : Number(map.hour);
    const tzAsUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      tzHour,
      Number(map.minute),
      Number(map.second),
    );
    const offsetMs = tzAsUtc - approxUtc.getTime();
    return new Date(Date.UTC(year, month - 1, day, hour, minute, second) - offsetMs);
  } catch {
    return null;
  }
}

interface ParsedDateField {
  date: string;
  time: string | null;
  isDateOnly: boolean;
}

function parseIcsDateValue(paramsStr: string, value: string): ParsedDateField | null {
  const cleanVal = value.trim();
  const isValueDate = /VALUE=DATE\b/i.test(paramsStr);

  // 純日期：YYYYMMDD
  const dateOnlyMatch = cleanVal.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnlyMatch || isValueDate) {
    const m = cleanVal.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    return {
      date: `${m[1]}-${m[2]}-${m[3]}`,
      time: null,
      isDateOnly: true,
    };
  }

  // 日期＋時間：YYYYMMDDTHHMMSS(Z)?
  const dtMatch = cleanVal.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
  if (!dtMatch) return null;

  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = Number(dtMatch[6]);
  const isUtc = Boolean(dtMatch[7]);

  if (isUtc) {
    const utcDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    const converted = formatPartsInTaipei(utcDate);
    return {
      date: converted.date,
      time: converted.time,
      isDateOnly: false,
    };
  }

  const tzidMatch = paramsStr.match(/TZID=([^;:]+)/i);
  const tzid = tzidMatch ? tzidMatch[1].replace(/^["']|["']$/g, '').trim() : '';

  if (tzid && tzid !== TAIPEI_TZ && !/Taipei/i.test(tzid)) {
    const utcDate = zonedWallTimeToUtcDate(year, month, day, hour, minute, second, tzid);
    if (utcDate) {
      const converted = formatPartsInTaipei(utcDate);
      return {
        date: converted.date,
        time: converted.time,
        isDateOnly: false,
      };
    }
  }

  return {
    date: `${pad2(year)}-${pad2(month)}-${pad2(day)}`,
    time: `${pad2(hour)}:${pad2(minute)}`,
    isDateOnly: false,
  };
}

function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().split('T')[0];
}

function parseRrule(rruleRaw: string): {
  isRecurring: boolean;
  recurringType: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | null;
  recurringEndDate: string | null;
} {
  const parts = rruleRaw.split(';');
  const kv: Record<string, string> = {};
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx > 0) {
      kv[part.slice(0, eqIdx).toUpperCase()] = part.slice(eqIdx + 1).trim();
    }
  }

  const freq = kv.FREQ?.toUpperCase();
  const interval = kv.INTERVAL ? parseInt(kv.INTERVAL, 10) : 1;

  // 目前行事曆週期模型僅支援標準間隔為 1 的每日/每週/每月/每年
  if (!freq || !VALID_FREQS.has(freq) || interval > 1) {
    return { isRecurring: false, recurringType: null, recurringEndDate: null };
  }

  let recurringEndDate: string | null = null;
  if (kv.UNTIL) {
    const parsedUntil = parseIcsDateValue('', kv.UNTIL);
    if (parsedUntil) {
      recurringEndDate = parsedUntil.date;
    }
  }

  return {
    isRecurring: true,
    recurringType: freq as 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY',
    recurringEndDate,
  };
}

export interface ParseIcsResult {
  isValidCalendar: boolean;
  calendarName: string | null;
  events: ParsedIcsEvent[];
}

/**
 * 解析 .ics 文字內容
 */
export function parseIcs(rawText: string): ParseIcsResult {
  const lines = unfoldIcsLines(rawText);
  let hasBeginVCalendar = false;
  let calendarName: string | null = null;

  let inEvent = false;
  let alarmDepth = 0;
  let currentProps: Array<{ name: string; params: string; value: string }> = [];

  const events: ParsedIcsEvent[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed === 'BEGIN:VCALENDAR') {
      hasBeginVCalendar = true;
      continue;
    }

    if (trimmed === 'BEGIN:VEVENT') {
      inEvent = true;
      alarmDepth = 0;
      currentProps = [];
      continue;
    }

    if (trimmed === 'END:VEVENT') {
      if (inEvent) {
        const parsed = buildEventFromProps(currentProps);
        if (parsed) events.push(parsed);
      }
      inEvent = false;
      alarmDepth = 0;
      currentProps = [];
      continue;
    }

    if (inEvent) {
      if (trimmed === 'BEGIN:VALARM') {
        alarmDepth += 1;
        continue;
      }
      if (trimmed === 'END:VALARM') {
        alarmDepth = Math.max(0, alarmDepth - 1);
        continue;
      }
      if (alarmDepth > 0) continue; // 略過提醒子區塊屬性
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;

    const leftPart = line.slice(0, colonIdx);
    const valuePart = line.slice(colonIdx + 1);
    const semiIdx = leftPart.indexOf(';');
    const propName = (semiIdx >= 0 ? leftPart.slice(0, semiIdx) : leftPart).trim().toUpperCase();
    const paramsStr = semiIdx >= 0 ? leftPart.slice(semiIdx + 1) : '';

    if (!inEvent) {
      if (propName === 'X-WR-CALNAME' && valuePart.trim() && !calendarName) {
        calendarName = unescapeIcsText(valuePart).slice(0, 80);
      }
      continue;
    }

    currentProps.push({ name: propName, params: paramsStr, value: valuePart });
  }

  return {
    isValidCalendar: hasBeginVCalendar,
    calendarName,
    events,
  };
}

function buildEventFromProps(
  props: Array<{ name: string; params: string; value: string }>,
): ParsedIcsEvent | null {
  const getProp = (name: string) => props.find((p) => p.name === name);

  const status = getProp('STATUS')?.value.trim().toUpperCase();
  if (status === 'CANCELLED') return null;

  const dtStartProp = getProp('DTSTART');
  if (!dtStartProp) return null;

  const start = parseIcsDateValue(dtStartProp.params, dtStartProp.value);
  if (!start) return null;

  const dtEndProp = getProp('DTEND');
  const end = dtEndProp ? parseIcsDateValue(dtEndProp.params, dtEndProp.value) : null;

  const rawSummary = getProp('SUMMARY')?.value;
  const title = rawSummary ? unescapeIcsText(rawSummary).slice(0, 100) : '（無標題行程）';
  if (!title) return null;

  const rawDesc = getProp('DESCRIPTION')?.value;
  const description = rawDesc ? unescapeIcsText(rawDesc).slice(0, 2000) : null;

  const rawLoc = getProp('LOCATION')?.value;
  const location = rawLoc ? unescapeIcsText(rawLoc).slice(0, 200) : null;

  const baseUid = getProp('UID')?.value.trim() || `${start.date}_${title}`;
  const recId = getProp('RECURRENCE-ID')?.value.trim();
  const uid = recId ? `${baseUid}__${recId}` : baseUid;

  let endDate: string | null = null;
  let eventTime: string | null = start.time;
  let endTime: string | null = null;
  const isAllDay = start.isDateOnly;

  if (isAllDay) {
    eventTime = null;
    endTime = null;
    if (end) {
      // RFC 5545 全天事件的 DTEND 為排他日（例如 12/20 一日活動會寫 DTEND=12/21）
      const inclusiveEnd = addDaysToDateStr(end.date, -1);
      if (inclusiveEnd > start.date) {
        endDate = inclusiveEnd;
      }
    }
  } else if (end) {
    if (end.date === start.date) {
      endDate = null;
      endTime = end.time;
    } else if (end.time === '00:00' && addDaysToDateStr(end.date, -1) === start.date) {
      // 跨至午夜 00:00 的單晚活動（如 22:00 - 24:00）視為當日結束於 23:59
      endDate = null;
      endTime = '23:59';
    } else if (end.date > start.date) {
      endDate = end.date;
      endTime = end.time;
    }
  }

  const rruleProp = getProp('RRULE');
  const rruleInfo = rruleProp
    ? parseRrule(rruleProp.value)
    : { isRecurring: false, recurringType: null, recurringEndDate: null };

  return {
    uid: uid.slice(0, 240),
    title,
    description: description || null,
    location: location || null,
    eventDate: start.date,
    endDate,
    eventTime,
    endTime,
    isAllDay,
    isRecurring: rruleInfo.isRecurring,
    recurringType: rruleInfo.recurringType,
    recurringEndDate: rruleInfo.recurringEndDate,
  };
}
