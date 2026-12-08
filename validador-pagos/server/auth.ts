import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

export const SESSION_COOKIE_NAME = "vp_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 horas

export interface AuthPayload {
  id: number;
  email: string;
  nombre: string;
  rol: string;
  solicitudes?: boolean;
  iat: number;
  exp: number;
}

function getJwtSecret(): string {
  const secret = (process.env.SESSION_SECRET || process.env.JWT_SECRET || "").trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("CRITICAL: SESSION_SECRET or JWT_SECRET is required in production.");
    }
    return "dev-only-validador-ephemeral-secret";
  }
  return secret;
}

function b64urlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64url");
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signSessionToken(user: {
  id: number;
  email: string;
  nombre: string;
  rol: string;
  solicitudes?: boolean;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64urlEncode(
    JSON.stringify({
      id: user.id,
      email: user.email,
      nombre: user.nombre,
      rol: user.rol,
      solicitudes: !!user.solicitudes,
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    })
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${sig}`;
}

export function verifySessionToken(token: string): AuthPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac("sha256", getJwtSecret())
      .update(signingInput)
      .digest();
    const actualSig = Buffer.from(sigB64, "base64url");
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const payload = JSON.parse(b64urlDecode(payloadB64)) as AuthPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    process.env.NODE_ENV === "production" ||
    req.secure ||
    req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    process.env.NODE_ENV === "production" ||
    req.secure ||
    req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (isHttps) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

// Formato compatible compartido con conciliador-pagos: scrypt$<saltHex>$<hashHex>
export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(plain, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, stored: string): { valid: boolean; needsUpgrade: boolean } {
  if (!plain || !stored) return { valid: false, needsUpgrade: false };
  if (stored.startsWith("scrypt$")) {
    const parts = stored.split("$");
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const [, salt, hashHex] = parts;
    try {
      const expected = Buffer.from(hashHex, "hex");
      const actual = crypto.scryptSync(plain, salt, 64);
      if (expected.length !== actual.length) return { valid: false, needsUpgrade: false };
      return { valid: crypto.timingSafeEqual(expected, actual), needsUpgrade: false };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }
  const a = Buffer.from(plain, "utf8");
  const b = Buffer.from(stored, "utf8");
  if (a.length !== b.length) return { valid: false, needsUpgrade: false };
  return { valid: crypto.timingSafeEqual(a, b), needsUpgrade: true };
}

export function extractRequestToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || null;
}

export function isValidConciliadorToken(req: Request): boolean {
  const expected = (process.env.CONCILIADOR_SECRET || "").trim();
  if (!expected) return false;
  const provided = String(req.headers["x-conciliador-token"] || (req.body as any)?.conciliadorToken || "").trim();
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (isValidConciliadorToken(req)) {
    (req as any).authUser = { id: 0, email: "conciliador@service.local", nombre: "Conciliador", rol: "service" };
    return next();
  }
  const token = extractRequestToken(req);
  if (!token) {
    return res.status(401).json({ message: "No autorizado" });
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({ message: "Sesión expirada o inválida" });
  }
  (req as any).authUser = payload;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const authUser = (req as any).authUser as AuthPayload | undefined;
  if (!authUser || authUser.rol !== "admin") {
    return res.status(403).json({ message: "Requiere permisos de administrador" });
  }
  next();
}
