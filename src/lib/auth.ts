import crypto from "crypto";
import { cookies } from "next/headers";
import fs from "fs";
import path from "path";

export const AUTH_COOKIE_NAME = "voilabs_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 hari

function isPlaceholderPassword(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    !lower ||
    lower.includes("isi_password") ||
    lower.includes("your_password") ||
    lower.includes("changeme")
  );
}

function readEnvLocalPassword(): string {
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) return "";
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      if (key === "APP_ACCESS_PASSWORD") {
        return trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
      }
    }
    return "";
  } catch {
    return "";
  }
}

export function getConfiguredAccessPassword(): string {
  const fromEnv = (process.env.APP_ACCESS_PASSWORD || "").trim();
  if (!isPlaceholderPassword(fromEnv)) return fromEnv;
  const fromFile = readEnvLocalPassword();
  return !isPlaceholderPassword(fromFile) ? fromFile : "";
}

export function isPasswordProtectionEnabled(): boolean {
  return getConfiguredAccessPassword().length > 0;
}

function getSigningSecret(): string {
  const password = getConfiguredAccessPassword();
  const explicitSecret = (process.env.AUTH_SECRET || "").trim();
  const apiKey = (process.env.VOI_API_KEY || "").trim();
  return crypto
    .createHash("sha256")
    .update(`voilabs-chat:${explicitSecret}:${password}:${apiKey}`)
    .digest("hex");
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAccessPassword(input: string): boolean {
  const expected = getConfiguredAccessPassword();
  if (!expected) return true;
  return safeCompareStrings(input, expected);
}

export function createSessionToken(): { token: string; maxAge: number } {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
  const payload = String(expiresAt);
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
  return {
    token: `${payload}.${sig}`,
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export function verifySessionToken(token?: string): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, providedSig] = parts;
  const expiresAt = Number(payload);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex");
  return safeCompareStrings(providedSig, expectedSig);
}

export async function isRequestAuthorized(): Promise<boolean> {
  if (!isPasswordProtectionEnabled()) {
    return true;
  }
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
    return verifySessionToken(token);
  } catch {
    return false;
  }
}
