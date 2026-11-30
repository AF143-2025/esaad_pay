import { hash, verify } from "@node-rs/argon2";

/**
 * Argon2id password hashing (OWASP minimum profile: m=19 MiB, t=2, p=1).
 * @node-rs/argon2 defaults to the Argon2id variant.
 */
const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: string | null = null;

/** Equalizes response time when an account does not exist (prevents user enumeration by timing). */
export async function dummyPasswordCheck(password: string): Promise<void> {
  dummyHash ??= await hash("esaad-pay-timing-equalizer", ARGON2_OPTIONS);
  await verify(dummyHash, password).catch(() => false);
}

const COMMON_PASSWORDS = new Set([
  "password123", "password1234", "1234567890", "qwerty12345", "iloveyou123", "admin12345",
  "welcome123", "abc1234567", "1q2w3e4r5t", "qwertyuiop1", "baghdad123", "iraq123456",
]);

/** Returns policy issue keys (i18n) for a candidate password. */
export function passwordPolicyIssues(password: string, context: { email?: string; phone?: string } = {}): string[] {
  const issues: string[] = [];
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) issues.push("password_weak");
  if (password.length > 128) issues.push("too_long");
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) issues.push("password_common");
  const local = context.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) issues.push("password_contains_identity");
  const phoneTail = context.phone?.slice(-7);
  if (phoneTail && password.includes(phoneTail)) issues.push("password_contains_identity");
  return [...new Set(issues)];
}
