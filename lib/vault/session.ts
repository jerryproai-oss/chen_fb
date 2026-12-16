import crypto from 'crypto';
import { prisma } from '@/lib/db/client';

const VAULT_SESSION_TTL_MS = 5 * 60 * 1000; // 5 分鐘滑動有效期限

// 暴力破解防護紀錄（依單次失敗累計，不誤鎖已過冷卻期的合法嘗試）
const unlockAttempts = new Map<string, { count: number; resetAt: number; lockedUntil: number }>();

function hashVaultToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * 建立資料庫持久化的 Vault Session，確保 Vercel 多實例 Serverless 函式間可共享驗證
 */
export async function createVaultSession(
  ownerId: string,
  callerId: string,
): Promise<{ token: string; expiresAt: number }> {
  const token = crypto.randomUUID();
  const tokenHash = hashVaultToken(token);
  const expiresAtDate = new Date(Date.now() + VAULT_SESSION_TTL_MS);

  // 清理該呼叫者已過期的舊 session，避免資料表累積
  await prisma.vaultSession.deleteMany({
    where: {
      callerId,
      expiresAt: { lte: new Date() },
    },
  });

  await prisma.vaultSession.create({
    data: {
      tokenHash,
      ownerId,
      callerId,
      expiresAt: expiresAtDate,
    },
  });

  return { token, expiresAt: expiresAtDate.getTime() };
}

/**
 * 取得 vault session 的擁有者 ID（並滑動延長過期時間）
 * 用於個人與共享保險庫：session 綁定保險庫擁有者與呼叫者雙方身分
 */
export async function getVaultSessionOwnerId(
  token: string,
  callerId?: string,
): Promise<string | null> {
  const tokenHash = hashVaultToken(token);
  const session = await prisma.vaultSession.findUnique({
    where: { tokenHash },
    select: { ownerId: true, callerId: true, expiresAt: true },
  });

  if (!session) return null;
  if (callerId && session.callerId !== callerId) return null;

  const now = Date.now();
  if (now > session.expiresAt.getTime()) {
    await prisma.vaultSession.deleteMany({ where: { tokenHash } });
    return null;
  }

  // 滑動延長過期時間（使用 updateMany 避免併發刪除拋錯）
  await prisma.vaultSession.updateMany({
    where: { tokenHash },
    data: { expiresAt: new Date(now + VAULT_SESSION_TTL_MS) },
  });

  return session.ownerId;
}

/**
 * 驗證 vault session token 是否有效
 */
export async function validateVaultSession(token: string, callerId: string): Promise<boolean> {
  const ownerId = await getVaultSessionOwnerId(token, callerId);
  return ownerId !== null;
}

/**
 * 撤銷單一 vault session token
 */
export async function revokeVaultSession(token: string): Promise<void> {
  if (!token) return;
  await prisma.vaultSession.deleteMany({
    where: { tokenHash: hashVaultToken(token) },
  });
}

/**
 * 撤銷指定保險庫擁有者的所有 session（可保留當前操作者的 token）
 */
export async function revokeOwnerVaultSessions(
  ownerId: string,
  exceptToken?: string | null,
): Promise<void> {
  if (exceptToken) {
    await prisma.vaultSession.deleteMany({
      where: {
        ownerId,
        NOT: { tokenHash: hashVaultToken(exceptToken) },
      },
    });
    return;
  }

  await prisma.vaultSession.deleteMany({ where: { ownerId } });
}

/**
 * 檢查帳號目前是否處於鎖定冷卻期間（不預先累計失敗次數，避免冷卻到期後永遠鎖死）
 */
export function checkVaultLockout(userId: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const record = unlockAttempts.get(userId);
  if (!record) return { allowed: true };

  if (record.lockedUntil && now < record.lockedUntil) {
    return { allowed: false, retryAfter: Math.ceil((record.lockedUntil - now) / 1000) };
  }

  if (record.lockedUntil && now >= record.lockedUntil) {
    // 鎖定到期：清除 lockedUntil，給予新的嘗試視窗
    record.lockedUntil = 0;
    record.resetAt = now + 60_000;
  } else if (now > record.resetAt) {
    unlockAttempts.delete(userId);
  }

  return { allowed: true };
}

/**
 * 僅在密碼實際驗證失敗時累計失敗次數並套用指數退避鎖定
 * 5 次失敗 → 鎖定 1 分鐘
 * 10 次失敗 → 鎖定 5 分鐘
 * 15 次失敗 → 鎖定 15 分鐘
 * 20+ 次失敗 → 鎖定 60 分鐘
 */
export function recordVaultFailure(userId: string): { locked: boolean; retryAfter?: number } {
  const now = Date.now();
  let record = unlockAttempts.get(userId);

  if (!record || (now > record.resetAt && !record.lockedUntil)) {
    record = { count: 1, resetAt: now + 60_000, lockedUntil: 0 };
    unlockAttempts.set(userId, record);
    return { locked: false };
  }

  record.count += 1;
  record.resetAt = now + 60_000;

  if (record.count >= 20) {
    record.lockedUntil = now + 60 * 60_000;
    return { locked: true, retryAfter: 3600 };
  }
  if (record.count >= 15) {
    record.lockedUntil = now + 15 * 60_000;
    return { locked: true, retryAfter: 900 };
  }
  if (record.count >= 10) {
    record.lockedUntil = now + 5 * 60_000;
    return { locked: true, retryAfter: 300 };
  }
  if (record.count >= 5) {
    record.lockedUntil = now + 60_000;
    return { locked: true, retryAfter: 60 };
  }

  return { locked: false };
}

/** 向後相容別名 */
export const checkRateLimit = checkVaultLockout;

/** 登入/解鎖成功後重設失敗紀錄 */
export function resetRateLimit(userId: string): void {
  unlockAttempts.delete(userId);
}
