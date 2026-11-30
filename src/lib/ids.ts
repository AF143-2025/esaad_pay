import { randomInt, randomUUID } from "node:crypto";

// Human-readable references without ambiguous characters (no 0/O/1/I).
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type ReferencePrefix =
  | "EP" // payment transaction
  | "LT" // ledger transaction
  | "TR" // transfer
  | "DP" // deposit
  | "WD" // withdrawal
  | "CR" // card request
  | "KYC"
  | "AP" // approval request
  | "AML"
  | "CASE";

export function generateReference(prefix: ReferencePrefix, length = 10): string {
  let body = "";
  for (let i = 0; i < length; i++) body += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${body}`;
}

export function generateCustomerNumber(): string {
  return `EP${randomInt(10_000_000, 100_000_000)}`;
}

export function formatTicketNumber(n: number): string {
  return `TCK-${String(n).padStart(6, "0")}`;
}

export function newId(): string {
  return randomUUID();
}
