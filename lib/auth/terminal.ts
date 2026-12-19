import crypto from 'node:crypto';
import { prisma } from '@/lib/db/client';

/** 家庭公用終端 Cookie 名稱 */
export const TERMINAL_COOKIE_NAME = 'shiri_terminal';

/** 公用終端授權資料庫效期：10 年（配合自動滑動續期達成不限天數，直到管理員撤銷為止） */
export const TERMINAL_MAX_SECONDS = 10 * 365 * 24 * 60 * 60;

/** 瀏覽器 Cookie Max-Age 上限（400 天，每次使用自動續期） */
const TERMINAL_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

/** 一次性配對連結有效時間：15 分鐘（秒） */
export const PAIRING_TTL_SECONDS = 15 * 60;

export interface VerifiedTerminal {
  id: string;
  name: string;
  pairedAt: Date | null;
  expiresAt: Date;
  createdById: string;
}

function hashSecret(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function isSecureCookie(): boolean {
  const envValue = process.env.COOKIE_SECURE;
  if (envValue === 'false' || envValue === '0') return false;
  if (envValue === 'true' || envValue === '1') return true;
  return process.env.APP_ORIGIN?.startsWith('https://') ?? false;
}

export function setTerminalCookie(token: string) {
  return {
    name: TERMINAL_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: 'lax' as const,
    path: '/',
    maxAge: TERMINAL_COOKIE_MAX_AGE,
  };
}

export function deleteTerminalCookie() {
  return {
    name: TERMINAL_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
  };
}

/**
 * 驗證家庭公用終端 Cookie token
 */
export async function validateTerminal(token: string): Promise<VerifiedTerminal | null> {
  if (!token || token.length < 16) return null;

  const tokenHash = hashSecret(token);
  const now = new Date();

  const terminal = await prisma.familyTerminal.findUnique({
    where: { tokenHash },
    include: {
      createdBy: { select: { status: true } },
    },
  });

  if (!terminal) return null;
  if (terminal.revokedAt !== null) return null;
  if (terminal.expiresAt <= now) return null;
  if (terminal.createdBy.status !== 'ACTIVE') return null;

  // 節流更新最後使用時間並自動往後延長終端效期（每 5 分鐘至多寫入一次）
  if (!terminal.lastUsedAt || now.getTime() - terminal.lastUsedAt.getTime() > 5 * 60 * 1000) {
    prisma.familyTerminal
      .update({
        where: { id: terminal.id },
        data: {
          lastUsedAt: now,
          expiresAt: new Date(now.getTime() + TERMINAL_MAX_SECONDS * 1000),
        },
      })
      .catch(() => {});
  }

  return {
    id: terminal.id,
    name: terminal.name,
    pairedAt: terminal.pairedAt,
    expiresAt: terminal.expiresAt,
    createdById: terminal.createdById,
  };
}

/**
 * 管理員建立一次性配對連結碼（15 分鐘內有效，綁定一次後立即作廢）
 */
export async function createTerminalPairing(createdById: string, name: string) {
  const pairingCode = crypto.randomBytes(24).toString('base64url');
  const now = new Date();
  const pairingExpiresAt = new Date(now.getTime() + PAIRING_TTL_SECONDS * 1000);
  const expiresAt = new Date(now.getTime() + TERMINAL_MAX_SECONDS * 1000);

  const terminal = await prisma.familyTerminal.create({
    data: {
      name,
      pairingCodeHash: hashSecret(pairingCode),
      pairingExpiresAt,
      expiresAt,
      createdById,
    },
  });

  return { terminal, pairingCode };
}

/**
 * 管理員直接將「目前操作中的這台裝置」綁定為公用終端
 */
export async function bindTerminalDirectly(createdById: string, name: string) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TERMINAL_MAX_SECONDS * 1000);

  const terminal = await prisma.familyTerminal.create({
    data: {
      name,
      tokenHash: hashSecret(token),
      pairedAt: now,
      lastUsedAt: now,
      expiresAt,
      createdById,
    },
  });

  return { terminal, token };
}

/**
 * 兌換一次性配對碼並簽發正式終端憑證 token（原子防重複兌換）
 */
export async function consumePairingCode(
  code: string,
): Promise<{ terminal: VerifiedTerminal; token: string } | null> {
  if (!code || code.length < 16) return null;

  const pairingCodeHash = hashSecret(code);
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSecret(token);
  const now = new Date();

  const target = await prisma.familyTerminal.findUnique({
    where: { pairingCodeHash },
    include: { createdBy: { select: { status: true } } },
  });

  if (!target) return null;
  if (target.revokedAt !== null || target.pairedAt !== null) return null;
  if (!target.pairingExpiresAt || target.pairingExpiresAt <= now) return null;
  if (target.createdBy.status !== 'ACTIVE') return null;

  // 原子條件更新，確保同時兩個請求只有一個能兌換成功
  const updated = await prisma.familyTerminal.updateMany({
    where: {
      id: target.id,
      pairingCodeHash,
      pairedAt: null,
      revokedAt: null,
    },
    data: {
      tokenHash,
      pairingCodeHash: null,
      pairingExpiresAt: null,
      pairedAt: now,
      lastUsedAt: now,
    },
  });

  if (updated.count !== 1) return null;

  return {
    terminal: {
      id: target.id,
      name: target.name,
      pairedAt: now,
      expiresAt: target.expiresAt,
      createdById: target.createdById,
    },
    token,
  };
}
