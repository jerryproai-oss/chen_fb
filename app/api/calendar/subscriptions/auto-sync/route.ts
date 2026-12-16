import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/middleware';
import { STALE_SYNC_INTERVAL_MS, syncStaleSubscriptions } from '@/lib/calendar/sync';

/**
 * POST /api/calendar/subscriptions/auto-sync
 *
 * 任一有權限查看訂閱行事曆的家人開啟行事曆頁面時觸發：
 * - 僅檢查本人訂閱或家庭共用訂閱（絕不碰觸他人私人訂閱）
 * - 距離上次同步超過 30 分鐘才向遠端 iCal 重新抓取，並有資料庫原子節流鎖防重複抓取
 * - 回傳僅含數量摘要，不會曝露任何私密連結或設定權限
 */
export const POST = withAuth(async ({ user }) => {
  try {
    const result = await syncStaleSubscriptions({
      userId: user.id,
      staleMs: STALE_SYNC_INTERVAL_MS,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('[POST /api/calendar/subscriptions/auto-sync] 自動同步失敗:', error);
    return NextResponse.json({ error: '自動檢查同步失敗' }, { status: 500 });
  }
});
