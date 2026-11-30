import { apiRoute, jsonData } from "@/lib/http/api";
import { AppError } from "@/lib/errors";
import { getEnv } from "@/lib/env";
import { enforceRateLimit } from "@/services/rate-limit";
import { storeEncryptedFile } from "@/services/storage/file-storage";
import { requireCustomer } from "@/modules/auth/session.service";

/** POST /api/v1/files — multipart upload (field "file", field "purpose": KYC_DOCUMENT | SUPPORT_ATTACHMENT). */
export const POST = apiRoute(async (req) => {
  const { user } = await requireCustomer(req);
  const maxBytes = getEnv().MAX_UPLOAD_MB * 1024 * 1024;
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes + 64 * 1024) throw new AppError("PAYLOAD_TOO_LARGE", `Files must be ${getEnv().MAX_UPLOAD_MB} MB or smaller`);
  await enforceRateLimit(`upload:${user.id}`, 30, 3600, "Too many uploads. Try again later.");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Expected multipart/form-data");
  }
  const file = form.get("file");
  const purpose = form.get("purpose");
  if (!(file instanceof File)) throw new AppError("VALIDATION_ERROR", "Missing file");
  if (purpose !== "KYC_DOCUMENT" && purpose !== "SUPPORT_ATTACHMENT") throw new AppError("VALIDATION_ERROR", "Invalid purpose");
  const stored = await storeEncryptedFile({
    ownerUserId: user.id,
    purpose,
    data: Buffer.from(await file.arrayBuffer()),
    originalName: file.name,
  });
  return jsonData({ id: stored.id, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, name: stored.originalName }, 201);
});
