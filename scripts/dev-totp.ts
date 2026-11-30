/**
 * Development helper: prints the current TOTP code for a seeded sandbox administrator.
 * Usage: npm run totp -- super@esaadpay.test      (or pass a base32 secret directly)
 */
import { existsSync, readFileSync } from "node:fs";
import { generateTotp } from "@/lib/security/totp";

const arg = process.argv[2];
if (!arg) {
  console.error("Usage: npm run totp -- <admin e-mail | base32 secret>");
  process.exit(1);
}
let secret = arg;
if (arg.includes("@")) {
  if (!existsSync(".seed-credentials.local.json")) {
    console.error("No .seed-credentials.local.json found — run `npm run db:seed` first.");
    process.exit(1);
  }
  const data = JSON.parse(readFileSync(".seed-credentials.local.json", "utf8")) as { admins: Array<{ email: string; totpSecret: string }> };
  const found = data.admins.find((a) => a.email === arg.toLowerCase());
  if (!found) {
    console.error(`No seeded administrator ${arg}`);
    process.exit(1);
  }
  secret = found.totpSecret;
}
const remaining = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`${generateTotp(secret)}  (valid for ~${remaining}s)`);
