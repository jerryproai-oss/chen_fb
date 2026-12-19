import { prisma } from '@/lib/db/client';
import type { ActorContext } from '@/lib/auth/middleware';

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 檢查目前請求者是否有權查看指定使用者的健康記錄：
 * - 本人：永遠允許
 * - 已登入家人：目標成員開啟「對全部家人公開（healthFamilyVisible）」或曾於 HealthSharePermission 個別授權即可
 * - 家庭公用終端：僅目標成員開啟「對全部家人公開（healthFamilyVisible）」且帳號啟用中才允許
 */
export async function canViewHealthData(
  actor: ActorContext,
  targetUserId: string,
): Promise<boolean> {
  if (!UUID_PATTERN.test(targetUserId)) return false;

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, status: true, healthFamilyVisible: true },
  });

  if (!target || target.status !== 'ACTIVE') return false;

  if (actor.kind === 'user') {
    if (actor.user.id === targetUserId) return true;
    if (target.healthFamilyVisible) return true;

    const permission = await prisma.healthSharePermission.findUnique({
      where: {
        ownerId_viewerId: {
          ownerId: targetUserId,
          viewerId: actor.user.id,
        },
      },
    });
    return !!permission;
  }

  // 家庭公用終端：嚴格遵守成員個人之「對全部家人可見」開關
  return target.healthFamilyVisible;
}

/**
 * 取得公用終端預設顯示的第一位「對家人可見」成員 ID（當前端尚未指定 userId 時使用）
 */
export async function getDefaultFamilyHealthUserId(): Promise<string | null> {
  const first = await prisma.user.findFirst({
    where: { status: 'ACTIVE', healthFamilyVisible: true },
    orderBy: { displayName: 'asc' },
    select: { id: true },
  });
  return first?.id ?? null;
}

/**
 * 驗證公用終端指定的目標家庭成員是否有效且啟用
 */
export async function resolveActiveMemberId(memberId: unknown): Promise<string | null> {
  if (typeof memberId !== 'string' || !UUID_PATTERN.test(memberId)) return null;
  const user = await prisma.user.findUnique({
    where: { id: memberId },
    select: { id: true, status: true },
  });
  if (!user || user.status !== 'ACTIVE') return null;
  return user.id;
}
