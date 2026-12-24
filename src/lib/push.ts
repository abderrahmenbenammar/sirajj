import webpush from "web-push";
import { prisma } from "@/lib/prisma";

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
}

export interface PushDeliveryReport {
  configured: boolean;
  subscriptionCount: number;
  successCount: number;
  failureCount: number;
  removedCount: number;
  errors: string[];
}

let vapidConfigured = false;

export function getVapidPublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function isWebPushConfigured(): boolean {
  const publicKey = getVapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  return Boolean(publicKey && privateKey);
}

function ensureVapid(): boolean {
  if (vapidConfigured) return true;
  const publicKey = getVapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) {
    console.warn("[push] VAPID keys missing (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) — skipping web push");
    return false;
  }
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT?.trim() || "mailto:syraj.me@gmail.com",
      publicKey,
      privateKey,
    );
    vapidConfigured = true;
    return true;
  } catch (error) {
    console.error("[push] invalid VAPID configuration", error);
    return false;
  }
}

export async function sendPushToUsersWithReport(
  userIds: string[],
  payload: PushPayload,
): Promise<PushDeliveryReport> {
  const report: PushDeliveryReport = {
    configured: false,
    subscriptionCount: 0,
    successCount: 0,
    failureCount: 0,
    removedCount: 0,
    errors: [],
  };

  try {
    if (userIds.length === 0) return report;
    if (!ensureVapid()) return report;
    report.configured = true;

    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId: { in: userIds } },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    report.subscriptionCount = subscriptions.length;
    if (subscriptions.length === 0) return report;

    const message = JSON.stringify(payload);
    await Promise.all(
      subscriptions.map(async (subscription) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: { p256dh: subscription.p256dh, auth: subscription.auth },
            },
            message,
          );
          report.successCount += 1;
        } catch (error) {
          const statusCode = (error as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            report.removedCount += 1;
            await prisma.pushSubscription
              .delete({ where: { id: subscription.id } })
              .catch(() => undefined);
          } else {
            report.failureCount += 1;
            const codeLabel = statusCode ? `HTTP_${statusCode}` : "SEND_ERROR";
            report.errors.push(codeLabel);
            console.error("[push] failed to deliver notification", subscription.id, error);
          }
        }
      }),
    );
  } catch (error) {
    report.errors.push("INTERNAL_ERROR");
    console.error("[push] sendPushToUsers failed", userIds, error);
  }

  return report;
}

export async function sendPushToUsers(userIds: string[], payload: PushPayload): Promise<void> {
  await sendPushToUsersWithReport(userIds, payload);
}