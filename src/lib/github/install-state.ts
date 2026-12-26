import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const statePayloadSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  orgId: z.string().uuid(),
  expiresAt: z.number().int().positive(),
});

export type GitHubInstallState = z.infer<typeof statePayloadSchema>;

export function signInstallState(payload: GitHubInstallState, secret: string): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifyInstallState(state: string, secret: string): GitHubInstallState | null {
  const [encodedPayload, suppliedSignature, extra] = state.split(".");
  if (!encodedPayload || !suppliedSignature || extra) return null;

  const expectedSignature = createHmac("sha256", secret).update(encodedPayload).digest();
  let receivedSignature: Buffer;
  try {
    receivedSignature = Buffer.from(suppliedSignature, "base64url");
  } catch {
    return null;
  }
  if (receivedSignature.length !== expectedSignature.length || !timingSafeEqual(receivedSignature, expectedSignature)) return null;

  try {
    const payload = statePayloadSchema.safeParse(JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as unknown);
    if (!payload.success || payload.data.expiresAt <= Date.now()) return null;
    return payload.data;
  } catch {
    return null;
  }
}
