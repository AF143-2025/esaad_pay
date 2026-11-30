import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FilePurpose, StoredFile } from "@prisma/client";
import { prisma } from "@/database/client";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { decryptBuffer, encryptBuffer, sha256Hex } from "@/lib/crypto";

/**
 * Secure file storage for KYC documents and support attachments:
 * - size limit (MAX_UPLOAD_MB), content type detected from magic bytes (never trusted from the client)
 * - random storage names outside the public web root, permissions 0600
 * - AES-256-GCM encryption at rest bound to the file id, SHA-256 integrity check on read
 * Swap LocalEncryptedStorage for object storage (S3-compatible, server-side encryption + KMS) in production.
 */
export const ALLOWED_MIME_TYPES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
export type AllowedMime = keyof typeof ALLOWED_MIME_TYPES;

export function detectMimeType(data: Buffer): AllowedMime | null {
  if (data.length >= 5 && data.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 12 && data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export function sanitizeFilename(name: string): string {
  return name.normalize("NFKC").replace(/[^\p{L}\p{N}._ -]/gu, "_").replace(/\.{2,}/g, ".").slice(0, 120);
}

function storageRoot(): string {
  return path.resolve(process.cwd(), getEnv().UPLOAD_DIR);
}

export async function storeEncryptedFile(input: {
  ownerUserId?: string;
  uploadedByAdminId?: string;
  purpose: FilePurpose;
  data: Buffer;
  originalName?: string;
}): Promise<StoredFile> {
  const maxBytes = getEnv().MAX_UPLOAD_MB * 1024 * 1024;
  if (input.data.length === 0) throw new AppError("VALIDATION_ERROR", "The file is empty");
  if (input.data.length > maxBytes) throw new AppError("PAYLOAD_TOO_LARGE", `Files must be ${getEnv().MAX_UPLOAD_MB} MB or smaller`);
  const mimeType = detectMimeType(input.data);
  if (!mimeType) throw new AppError("UNSUPPORTED_MEDIA", "Only PDF, JPEG, PNG or WebP files are accepted");

  const id = randomUUID();
  const now = new Date();
  const relative = path.join(String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0"), `${id}.bin`);
  const absolute = path.join(storageRoot(), relative);
  await mkdir(path.dirname(absolute), { recursive: true, mode: 0o700 });
  await writeFile(absolute, encryptBuffer(input.data, `file:${id}`), { mode: 0o600 });

  return prisma.storedFile.create({
    data: {
      id,
      ownerUserId: input.ownerUserId ?? null,
      uploadedByAdminId: input.uploadedByAdminId ?? null,
      purpose: input.purpose,
      mimeType,
      sizeBytes: input.data.length,
      sha256: sha256Hex(input.data),
      storageKey: relative,
      originalName: input.originalName ? sanitizeFilename(input.originalName) : null,
    },
  });
}

export async function readDecryptedFile(file: Pick<StoredFile, "id" | "storageKey" | "sha256">): Promise<Buffer> {
  const root = storageRoot();
  const absolute = path.resolve(root, file.storageKey);
  if (!absolute.startsWith(root + path.sep)) throw new AppError("FORBIDDEN", "Invalid file path");
  const data = decryptBuffer(await readFile(absolute), `file:${file.id}`);
  if (sha256Hex(data) !== file.sha256) throw new AppError("INTERNAL_ERROR", "File integrity check failed");
  return data;
}

export function fileResponseHeaders(file: Pick<StoredFile, "mimeType">): Record<string, string> {
  const ext = ALLOWED_MIME_TYPES[file.mimeType as AllowedMime] ?? "bin";
  return {
    "content-type": file.mimeType,
    "content-disposition": `inline; filename="document.${ext}"`,
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
    "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
  };
}
