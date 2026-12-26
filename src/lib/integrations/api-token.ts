import "server-only";
import { createHash, randomBytes } from "node:crypto";

export function createIntegrationToken() {
  const prefix = `ia_${randomBytes(8).toString("hex")}`;
  const token = `${prefix}.${randomBytes(32).toString("base64url")}`;
  return { prefix, token, hash: hashIntegrationToken(token) };
}

export function hashIntegrationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function readBearerToken(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice(7).trim();
  if (!/^ia_[a-f0-9]{16}\.[A-Za-z0-9_-]{40,50}$/.test(token)) return null;
  return token;
}

export function getIntegrationTokenParts(token: string) {
  const separator = token.indexOf(".");
  return { prefix: token.slice(0, separator), hash: hashIntegrationToken(token) };
}
