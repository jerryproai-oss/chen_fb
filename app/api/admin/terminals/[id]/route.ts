import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/client';
import { withAdmin } from '@/lib/auth/middleware';
import { logAudit, AuditActions, ResourceTypes, Outcomes } from '@/lib/audit';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/admin/terminals/[id]
 * 撤銷指定家庭公用終端授權（立即生效）
 */
export const DELETE = withAdmin(async ({ user }, _req: NextRequest, routeCtx) => {
  const { id } = await routeCtx.params;

  if (!id || !UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: '無效的終端 ID' }, { status: 400 });
  }

  const existing = await prisma.familyTerminal.findUnique({
    where: { id },
    select: { id: true, name: true, revokedAt: true },
  });

  if (!existing) {
    return NextResponse.json({ error: '找不到該終端設定' }, { status: 404 });
  }

  if (!existing.revokedAt) {
    await prisma.familyTerminal.update({
      where: { id },
      data: {
        revokedAt: new Date(),
        pairingCodeHash: null,
        pairingExpiresAt: null,
      },
    });
  }

  await logAudit({
    actorId: user.id,
    action: AuditActions.USER_DISABLE,
    resourceType: ResourceTypes.SYSTEM,
    resourceId: existing.id,
    outcome: Outcomes.SUCCESS,
    requestId: `terminal-revoke:${existing.name}`,
  });

  return NextResponse.json({ success: true });
});
