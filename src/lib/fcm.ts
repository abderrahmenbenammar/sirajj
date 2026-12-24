import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";
import { prisma } from "@/lib/prisma";

// Must match AndroidManifest.xml and PushNativeBootstrap.tsx.
export const FCM_CHANNEL_ID = "siraj_custom_v2";
export const FCM_SOUND_NAME = "siraj_notification";

export interface FcmPayload {
  title: string;
  body: string;
  url?: string;
}

export interface FcmDeliveryReport {
  configured: boolean;
  tokenCount: number;
  successCount: number;
  failureCount: number;
  removedCount: number;
  errorCodes: string[];
}

const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

let warnedMissingConfig = false;

export function isFcmConfigured(): boolean {
  return Boolean(
    (process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY) ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS,
  );
}

function getMessagingSafe(): ReturnType<typeof getMessaging> | null {
  try {
    if (getApps().length === 0) {
      const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
      const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
      const privateKey = process.env.FIREBASE_PRIVATE_KEY;
      if (projectId && clientEmail && privateKey) {
        initializeApp({
          projectId,
          credential: cert({
            projectId,
            clientEmail,
            privateKey: privateKey.replace(/\\n/g, "\n"),
          }),
        });
      } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        initializeApp({ credential: applicationDefault() });
      } else {
        if (!warnedMissingConfig) {
          warnedMissingConfig = true;
          console.warn(
            "[fcm] Firebase Admin not configured (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY) — skipping native push",
          );
        }
        return null;
      }
    }
    return getMessaging();
  } catch (error) {
    console.error("[fcm] failed to initialize Firebase Admin", error);
    return null;
  }
}

async function deliverWithReport(tokens: string[], payload: FcmPayload): Promise<FcmDeliveryReport> {
  const report: FcmDeliveryReport = {
    configured: false,
    tokenCount: tokens.length,
    successCount: 0,
    failureCount: 0,
    removedCount: 0,
    errorCodes: [],
  };

  const messaging = getMessagingSafe();
  if (!messaging) return report;
  report.configured = true;
  if (tokens.length === 0) return report;

  const message: MulticastMessage = {
    tokens,
    notification: { title: payload.title, body: payload.body },
    data: payload.url ? { url: payload.url } : {},
    android: {
      priority: "high",
      notification: {
        channelId: FCM_CHANNEL_ID,
        sound: FCM_SOUND_NAME,
        defaultSound: false,
        defaultVibrateTimings: true,
        visibility: "public",
      },
    },
  };

  const response = await messaging.sendEachForMulticast(message);
  report.successCount = response.successCount;
  report.failureCount = response.failureCount;

  response.responses.forEach((result, index) => {
    const token = tokens[index];
    if (result.error && DEAD_TOKEN_CODES.has(result.error.code)) {
      report.removedCount += 1;
      report.errorCodes.push(result.error.code);
      prisma.devicePushToken
        .deleteMany({ where: { token } })
        .catch((cleanupError) =>
          console.error("[fcm] failed to delete dead token", cleanupError),
        );
      console.warn(`[fcm] removed dead token ${token.slice(0, 16)}… (${result.error.code})`);
    } else if (result.error) {
      report.errorCodes.push(result.error.code);
      console.error(`[fcm] send failed for ${token.slice(0, 16)}… (${result.error.code})`);
    }
  });

  if (response.failureCount > 0) {
    console.warn(`[fcm] ${response.failureCount}/${tokens.length} tokens failed`);
  }

  return report;
}

export async function sendFcmToUsersWithReport(
  userIds: string[],
  payload: FcmPayload,
): Promise<FcmDeliveryReport> {
  const report: FcmDeliveryReport = {
    configured: isFcmConfigured(),
    tokenCount: 0,
    successCount: 0,
    failureCount: 0,
    removedCount: 0,
    errorCodes: [],
  };

  try {
    const unique = [...new Set(userIds)].filter(Boolean);
    if (unique.length === 0) return report;
    const rows = await prisma.devicePushToken.findMany({
      where: { userId: { in: unique } },
      select: { token: true },
    });
    if (rows.length === 0) return report;
    return await deliverWithReport(rows.map((row) => row.token), payload);
  } catch (error) {
    report.errorCodes.push("INTERNAL_ERROR");
    console.error("[fcm] sendFcmToUsers failed", error);
    return report;
  }
}

export async function sendFcmToUsers(userIds: string[], payload: FcmPayload): Promise<void> {
  await sendFcmToUsersWithReport(userIds, payload);
}

export async function sendFcmBroadcast(payload: FcmPayload): Promise<void> {
  try {
    const rows = await prisma.devicePushToken.findMany({ select: { token: true } });
    if (rows.length === 0) return;
    await deliverWithReport(rows.map((row) => row.token), payload);
  } catch (error) {
    console.error("[fcm] sendFcmBroadcast failed", error);
  }
}