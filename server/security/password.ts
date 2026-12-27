import crypto from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
) => Promise<Buffer>;

const HASH_VERSION = "v1";
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_LEN = 16;
const MAX_MEM = 32 * 1024 * 1024; // 32 MiB — safe under Render 512 MB RAM

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

export function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== "string") return "Password must be a string.";
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`;
  }
  return null;
}

/**
 * Produces a versioned, salted scrypt hash:
 * scrypt$v1$N=16384$r=8$p=1$<salt_b64url>$<hash_b64url>
 */
export async function hashPassword(password: string): Promise<string> {
  const err = validatePasswordStrength(password);
  if (err) throw new Error(err);

  const salt = crypto.randomBytes(SALT_LEN);
  const derived = await scryptAsync(password, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  });

  return [
    "scrypt",
    HASH_VERSION,
    `N=${SCRYPT_N}`,
    `r=${SCRYPT_R}`,
    `p=${SCRYPT_P}`,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

/**
 * Verifies a password against a stored versioned scrypt hash using timingSafeEqual.
 * Rejects plaintext or malformed hashes unconditionally.
 */
export async function verifyPassword(
  password: unknown,
  storedHash: unknown,
): Promise<boolean> {
  if (typeof password !== "string" || typeof storedHash !== "string") {
    return false;
  }
  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 7 || parts[0] !== "scrypt" || parts[1] !== HASH_VERSION) {
    return false;
  }

  const nMatch = /^N=(\d+)$/.exec(parts[2]);
  const rMatch = /^r=(\d+)$/.exec(parts[3]);
  const pMatch = /^p=(\d+)$/.exec(parts[4]);
  if (!nMatch || !rMatch || !pMatch) return false;

  const N = Number(nMatch[1]);
  const r = Number(rMatch[1]);
  const p = Number(pMatch[1]);
  // Keep parameter upper bounds consistent with MAX_MEM (32 MiB)
  if (!Number.isInteger(N) || N < 1024 || N > 32768) return false;
  if (!Number.isInteger(r) || r < 1 || r > 8) return false;
  if (!Number.isInteger(p) || p < 1 || p > 2) return false;
  if (128 * N * r > MAX_MEM) return false;

  try {
    const salt = Buffer.from(parts[5], "base64url");
    const expected = Buffer.from(parts[6], "base64url");
    if (salt.length < 8 || expected.length === 0) return false;

    const derived = await scryptAsync(password, salt, expected.length, {
      N,
      r,
      p,
      maxmem: MAX_MEM,
    });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Dummy hash used to equalize login timing when an email does not exist.
 */
let _dummyHashPromise: Promise<string> | null = null;
export function getDummyHash(): Promise<string> {
  if (!_dummyHashPromise) {
    _dummyHashPromise = hashPassword(crypto.randomBytes(24).toString("hex"));
  }
  return _dummyHashPromise;
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}
