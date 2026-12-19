import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withAdmin } from '@/lib/auth/middleware';
import {
  bindTerminalDirectly,
  createTerminalPairing,
  setTerminalCookie,
} from '@/lib/auth/terminal';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';

/**
 * GET /api/admin/terminals
 * 列出所有家庭公用終端裝置授權紀錄（不含任何 secret）
 */
export const GET = withAdmin(async () => {
  const terminals = await prisma.familyTerminal.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      pairedAt: true,
      pairingExpiresAt: true,
      lastUsedAt: true,
      expiresAt: true,
      revokedAt: true,
      createdAt: true,
      createdBy: {
        select: { displayName: true },
      },
    },
  });

  return NextResponse.json({ terminals });
});

/**
 * POST /api/admin/terminals
 * 新增家庭公用終端授權：
 * - mode === 'pairing'（預設）：產生 15 分鐘一次性配對連結，給家裡公用電腦/平板點開綁定
 * - mode === 'direct'：直接把「目前正在操作的這台瀏覽器」綁定為家庭公用終端
 */
export const POST = withAdmin(async ({ user }, req: NextRequest) => {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無效的請求格式' }, { status: 400 });
  }

  const rawName = typeof body.name === 'string' ? body.name.trim() : '';
  const mode = body.mode === 'direct' ? 'direct' : 'pairing';

  if (!rawName || rawName.length > 40) {
    return NextResponse.json(
      { error: '裝置名稱為必填（最多 40 字）' },
      { status: 400 },
    );
  }

  if (mode === 'direct') {
    const { terminal, token } = await bindTerminalDirectly(user.id, rawName);

    await logAudit({
      actorId: user.id,
      action: AuditActions.USER_UPDATE,
      resourceType: ResourceTypes.SYSTEM,
      resourceId: terminal.id,
      outcome: Outcomes.SUCCESS,
      requestId: `terminal-direct:${rawName}`,
    });

    const response = NextResponse.json(
      {
        terminal: {
          id: terminal.id,
          name: terminal.name,
          pairedAt: terminal.pairedAt,
          expiresAt: terminal.expiresAt,
        },
        mode: 'direct',
      },
      { status: 201 },
    );

    const cookie = setTerminalCookie(token);
    response.cookies.set(cookie.name, cookie.value, {
      httpOnly: cookie.httpOnly,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
      path: cookie.path,
      maxAge: cookie.maxAge,
    });

    return response;
  }

  const { terminal, pairingCode } = await createTerminalPairing(user.id, rawName);

  await logAudit({
    actorId: user.id,
    action: AuditActions.USER_CREATE,
    resourceType: ResourceTypes.SYSTEM,
    resourceId: terminal.id,
    outcome: Outcomes.SUCCESS,
    requestId: `terminal-pairing:${rawName}`,
  });

  return NextResponse.json(
    {
      terminal: {
        id: terminal.id,
        name: terminal.name,
        pairingExpiresAt: terminal.pairingExpiresAt,
        expiresAt: terminal.expiresAt,
      },
      pairingPath: `/terminal/pair?code=${encodeURIComponent(pairingCode)}`,
      mode: 'pairing',
    },
    { status: 201 },
  );
});
