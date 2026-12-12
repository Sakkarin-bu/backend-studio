import type { Actor, JwtClaims, JwtVerification, TokenMode } from "@/types/studio";
import { slugify } from "@/lib/utils";

export const MOCK_JWT_SECRET = "backend-studio-demo-secret-v1";
export const TAMPERED_JWT_SECRET = "backend-studio-attacker-secret";
export const JWT_ISSUER = "backend-studio";

const encoder = new TextEncoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(value.length / 4) * 4,
    "=",
  );
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export async function sha512Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-512", encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export async function pbkdf2Hash(
  value: string,
  iterations = 100_000,
  saltHex = randomHex(16),
): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(value), "PBKDF2", false, [
    "deriveBits",
  ]);
  const salt = new Uint8Array(saltHex.match(/.{1,2}/g)?.map((byte) => parseInt(byte, 16)) ?? []);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2$${iterations}$${saltHex}$${bytesToHex(new Uint8Array(bits))}`;
}

export async function hashValue(kind: "sha256" | "sha512" | "pbkdf2", value: string): Promise<string> {
  if (kind === "sha256") return sha256Hex(value);
  if (kind === "sha512") return sha512Hex(value);
  return pbkdf2Hash(value);
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return new Uint8Array(signature);
}

export async function signJwt(
  claims: Omit<JwtClaims, "iat" | "exp" | "iss">,
  secret: string,
  options: { issuedAt?: number; expiresInSeconds?: number; expiresAt?: number } = {},
): Promise<string> {
  const issuedAt = options.issuedAt ?? Math.floor(Date.now() / 1000);
  const exp = options.expiresAt ?? issuedAt + (options.expiresInSeconds ?? 3600);
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = bytesToBase64Url(
    encoder.encode(
      JSON.stringify({
        ...claims,
        iss: JWT_ISSUER,
        iat: issuedAt,
        exp,
      } satisfies JwtClaims),
    ),
  );
  const signature = bytesToBase64Url(await hmac(secret, `${header}.${payload}`));
  return `${header}.${payload}.${signature}`;
}

export async function decodeJwt(token: string): Promise<JwtClaims | null> {
  try {
    const [, payload] = token.split(".");
    if (!payload) return null;
    const decoded = new TextDecoder().decode(base64UrlToBytes(payload));
    const parsed = JSON.parse(decoded) as JwtClaims;
    if (typeof parsed.sub !== "string" || typeof parsed.role !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function verifyJwt(token: string, secret = MOCK_JWT_SECRET): Promise<JwtVerification> {
  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false, payload: null, error: "malformed" };
  const [header, payload, signature] = parts;
  try {
    const expected = bytesToBase64Url(await hmac(secret, `${header}.${payload}`));
    if (expected !== signature) {
      return { valid: false, payload: await decodeJwt(token), error: "signature" };
    }
    const decoded = await decodeJwt(token);
    if (!decoded) return { valid: false, payload: null, error: "malformed" };
    if (typeof decoded.exp !== "number" || decoded.exp * 1000 <= Date.now()) {
      return { valid: false, payload: decoded, error: "expired" };
    }
    return { valid: true, payload: decoded };
  } catch {
    return { valid: false, payload: null, error: "malformed" };
  }
}

export async function createActorToken(actor: Actor, mode: TokenMode): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const secret = mode === "tampered" ? TAMPERED_JWT_SECRET : MOCK_JWT_SECRET;
  return signJwt(
    {
      sub: String(actor.userId),
      id: actor.userId,
      name: actor.name,
      role: actor.role,
      email: actor.email,
    },
    secret,
    mode === "expired" ? { expiresAt: now - 90 } : { expiresInSeconds: 3600 },
  );
}

export { bytesToBase64Url, bytesToHex, base64UrlToBytes, slugify };
