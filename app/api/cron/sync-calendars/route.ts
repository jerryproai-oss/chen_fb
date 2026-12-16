import { NextRequest, NextResponse } from 'next/server';
import { syncStaleSubscriptions } from '@/lib/calendar/sync';

/**
 * GET /api/cron/sync-calendars
 *
 * 每日定時背景排程：同步所有 Google / iCal 行事曆訂閱。
 * 安全性：比照 /api/cron/purge-trash 透過 CRON_SECRET Bearer Token 驗證。
 */
export const maxDuration = 300; // 5 分鐘

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret) {
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: '未授權' }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: '缺少 CRON_SECRET 環境變數' }, { status: 500 });
  }

  try {
    const result = await syncStaleSubscriptions({ forceAll: true });
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('[GET /api/cron/sync-calendars] 排程同步失敗:', error);
    return NextResponse.json({ error: '排程同步失敗' }, { status: 500 });
  }
}
