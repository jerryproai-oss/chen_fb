import { NextRequest, NextResponse } from 'next/server';
import { validateOrigin } from '@/lib/auth/middleware';
import {
  consumePairingCode,
  deleteTerminalCookie,
  setTerminalCookie,
} from '@/lib/auth/terminal';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';

/**
 * POST /api/terminal/pair
 * 兌換一次性 15 分鐘配對碼並將裝置綁定為家庭公用終端（設定長效 HttpOnly Cookie）。
 * 採 POST 而非 GET 自動兌換，防止聊天軟體連結預覽爬蟲提前消耗配對碼。
 */
export async function POST(req: NextRequest) {
  const originError = validateOrigin(req);
  if (originError) return originError;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!code) {
    return NextResponse.json({ error: '缺少配對碼' }, { status: 400 });
  }

  const result = await consumePairingCode(code);
  if (!result) {
    return NextResponse.json(
      { error: '配對連結無效、已過期或已被使用過，請管理員重新產生' },
      { status: 400 },
    );
  }

  await logAudit({
    actorId: result.terminal.createdById,
    action: AuditActions.USER_UPDATE,
    resourceType: ResourceTypes.SYSTEM,
    resourceId: result.terminal.id,
    outcome: Outcomes.SUCCESS,
    requestId: `terminal-pair:${result.terminal.name}`,
  });

  const response = NextResponse.json(
    {
      terminal: {
        id: result.terminal.id,
        name: result.terminal.name,
        expiresAt: result.terminal.expiresAt,
      },
    },
    { status: 200 },
  );

  const cookie = setTerminalCookie(result.token);
  response.cookies.set(cookie.name, cookie.value, {
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
    path: cookie.path,
    maxAge: cookie.maxAge,
  });

  return response;
}

/**
 * DELETE /api/terminal/pair
 * 解除目前瀏覽器的公用終端綁定（清除 Cookie）
 */
export async function DELETE(req: NextRequest) {
  const originError = validateOrigin(req);
  if (originError) return originError;

  const response = NextResponse.json({ success: true });
  const cookie = deleteTerminalCookie();
  response.cookies.set(cookie.name, cookie.value, {
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
    path: cookie.path,
    maxAge: cookie.maxAge,
  });
  return response;
}
