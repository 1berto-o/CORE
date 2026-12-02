import { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';

export async function sweepControlPlaneLifecycle(prisma: PrismaClient, logger: Logger) {
  const now = new Date();

  // 1. Update local installation heartbeat so Control Plane health stays accurate
  const localKey = process.env.CORE_INSTALLATION_KEY?.trim() || 'core-saas-primary';
  await prisma.platformInstallation.updateMany({
    where: { installationKey: localKey, status: 'PROVISIONED' },
    data: { lastHeartbeatAt: now, healthStatus: 'HEALTHY' },
  });

  // 2. Transition expired non-auto-renew subscriptions & ended trials
  const expiredSubs = await prisma.tenantSubscription.findMany({
    where: {
      OR: [
        { status: 'TRIAL', trialEndsAt: { lt: now } },
        { status: 'ACTIVE', autoRenew: false, endsAt: { lt: now } },
      ],
    },
    take: 50,
  });

  for (const sub of expiredSubs) {
    const res = await prisma.tenantSubscription.updateMany({
      where: { id: sub.id, status: sub.status },
      data: { status: 'EXPIRED' },
    });
    if (res.count > 0) {
      await prisma.tenantSubscriptionHistory.create({
        data: {
          subscriptionId: sub.id,
          organizationId: sub.organizationId,
          action: 'AUTO_EXPIRED',
          fromStatus: sub.status,
          toStatus: 'EXPIRED',
          reason: 'Vigência da assinatura ou período de avaliação encerrada.',
          snapshotJson: { checkedAt: now.toISOString() },
        },
      });
    }
  }

  // 3. Recompute license token statuses (ACTIVE -> GRACE_PERIOD -> EXPIRED)
  const activeOrGraceLicenses = await prisma.platformLicenseToken.findMany({
    where: { status: { in: ['ACTIVE', 'GRACE_PERIOD'] }, revokedAt: null },
    take: 100,
  });

  for (const lic of activeOrGraceLicenses) {
    const expiresAtMs = lic.expiresAt.getTime();
    const graceUntilMs = expiresAtMs + Math.max(0, lic.gracePeriodHours) * 3600_000;
    const nowMs = now.getTime();

    let nextStatus: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' = 'ACTIVE';
    if (nowMs > graceUntilMs) {
      nextStatus = 'EXPIRED';
    } else if (nowMs > expiresAtMs) {
      nextStatus = 'GRACE_PERIOD';
    }

    if (nextStatus !== lic.status) {
      await prisma.platformLicenseToken.update({
        where: { id: lic.id },
        data: {
          status: nextStatus,
          lastOutcome: nextStatus === 'GRACE_PERIOD' ? 'GRACE_PERIOD' : 'EXPIRED',
        },
      });
      logger.info(
        { licenseNumber: lic.licenseNumber, previous: lic.status, next: nextStatus },
        'License status transitioned during Control Plane sweep',
      );
    }
  }
}
