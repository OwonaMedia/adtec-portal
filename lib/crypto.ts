import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("hex"); // 256 Bit
}

// Format: s1$<salt hex>$<hash hex>
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `s1$${salt.toString("hex")}$${hash.toString("hex")}`;
}

const DUMMY = hashPassword("dummy-password-for-timing");

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  const parts = (stored ?? DUMMY).split("$");
  if (parts.length !== 3 || parts[0] !== "s1") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  const actual = scryptSync(password, salt, expected.length, { N: 16384, r: 8, p: 1 });
  const ok = timingSafeEqual(actual, expected);
  return stored ? ok : false;
}

export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}
