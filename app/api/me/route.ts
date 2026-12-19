import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withAuth, withTerminalOrAuth } from '@/lib/auth/middleware';
import {
  COOKIE_NAME,
  REMEMBER_DEVICE_SECONDS,
  setSessionCookie,
} from '@/lib/auth/session';
import { TERMINAL_COOKIE_NAME, setTerminalCookie } from '@/lib/auth/terminal';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';
import { VALID_PALETTE_HEXES } from '@/lib/constants/calendar-colors';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/me
 *
 * 取得目前登入使用者（或已授權家庭公用終端）的基本資訊。
 * 若為不限天數長效登入或公用終端，順帶自動續期瀏覽器 Cookie，確保長期不登出。
 */
export const GET = withTerminalOrAuth(
  async (actor, req: NextRequest) => {
    if (actor.kind === 'terminal') {
      const res = NextResponse.json({
        actorMode: 'terminal',
        id: null,
        username: null,
        displayName: actor.terminal.name,
        role: 'TERMINAL',
        avatarUrl: null,
        calendarColor: null,
        terminal: {
          id: actor.terminal.id,
          name: actor.terminal.name,
        },
      });
      const rawTerminalToken = req.cookies.get(TERMINAL_COOKIE_NAME)?.value;
      if (rawTerminalToken) {
        const cookie = setTerminalCookie(rawTerminalToken);
        res.cookies.set(cookie.name, cookie.value, {
          httpOnly: cookie.httpOnly,
          secure: cookie.secure,
          sameSite: cookie.sameSite,
          path: cookie.path,
          maxAge: cookie.maxAge,
        });
      }
      return res;
    }

    const { user, session } = actor;
    const res = NextResponse.json({
      actorMode: 'user',
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      avatarUrl: user.avatarUrl,
      calendarColor: user.calendarColor,
      birthday: user.birthday ? user.birthday.toISOString().split('T')[0] : null,
      mustChangePassword: user.mustChangePassword,
      createdAt: user.createdAt,
    });

    if (session.idleSeconds >= REMEMBER_DEVICE_SECONDS) {
      const rawSessionToken = req.cookies.get(COOKIE_NAME)?.value;
      if (rawSessionToken) {
        const cookie = setSessionCookie(rawSessionToken, REMEMBER_DEVICE_SECONDS);
        res.cookies.set(cookie.name, cookie.value, {
          httpOnly: cookie.httpOnly,
          secure: cookie.secure,
          sameSite: cookie.sameSite,
          path: cookie.path,
          maxAge: cookie.maxAge,
        });
      }
    }

    return res;
  },
  { allowRestricted: true },
);

/**
 * PATCH /api/me
 *
 * 更新個人資料（支援生日設定、姓名等）
 */
export const PATCH = withAuth(async ({ user }, req: NextRequest) => {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const { birthday, displayName, calendarColor } = body;
  const updateData: { birthday?: Date | null; displayName?: string; calendarColor?: string | null } = {};

  if (birthday !== undefined) {
    if (birthday === null || birthday === '') {
      updateData.birthday = null;
    } else if (typeof birthday === 'string' && DATE_PATTERN.test(birthday)) {
      const parsed = new Date(birthday + 'T00:00:00Z');
      if (isNaN(parsed.getTime())) {
        return NextResponse.json({ error: '無效的日期格式' }, { status: 400 });
      }
      updateData.birthday = parsed;
    } else {
      return NextResponse.json(
        { error: '生日格式必須為 YYYY-MM-DD 或 null' },
        { status: 400 },
      );
    }
  }

  if (displayName !== undefined) {
    if (typeof displayName !== 'string' || displayName.trim().length === 0) {
      return NextResponse.json({ error: '顯示名稱不能為空' }, { status: 400 });
    }
    if (displayName.trim().length > 50) {
      return NextResponse.json({ error: '顯示名稱不可超過 50 字' }, { status: 400 });
    }
    updateData.displayName = displayName.trim();
  }

  if (calendarColor !== undefined) {
    if (calendarColor === null || calendarColor === '') {
      updateData.calendarColor = null;
    } else if (typeof calendarColor === 'string' && VALID_PALETTE_HEXES.has(calendarColor)) {
      // 檢查是否已被其他使用者使用
      const existingUser = await prisma.user.findFirst({
        where: { calendarColor, id: { not: user.id } },
        select: { id: true },
      });
      if (existingUser) {
        return NextResponse.json({ error: '此顏色已被其他家人選用' }, { status: 409 });
      }
      updateData.calendarColor = calendarColor;
    } else {
      return NextResponse.json({ error: '無效的行事曆顏色' }, { status: 400 });
    }
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json({ error: '無有效的更新欄位' }, { status: 400 });
  }

  try {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: updateData,
    });

    await logAudit({
      actorId: user.id,
      action: AuditActions.PROFILE_UPDATE,
      resourceType: ResourceTypes.USER,
      resourceId: user.id,
      outcome: Outcomes.SUCCESS,
    });

    return NextResponse.json({
      id: updated.id,
      username: updated.username,
      displayName: updated.displayName,
      role: updated.role,
      avatarUrl: updated.avatarUrl,
      calendarColor: updated.calendarColor,
      birthday: updated.birthday ? updated.birthday.toISOString().split('T')[0] : null,
      mustChangePassword: updated.mustChangePassword,
      createdAt: updated.createdAt,
    });
  } catch (error) {
    console.error('[PATCH /api/me] 更新失敗:', error instanceof Error ? error.message : 'unknown error');
    await logAudit({
      actorId: user.id,
      action: AuditActions.PROFILE_UPDATE,
      resourceType: ResourceTypes.USER,
      resourceId: user.id,
      outcome: Outcomes.FAILURE,
    });
    return NextResponse.json({ error: '更新失敗' }, { status: 500 });
  }
});
