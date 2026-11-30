import { apiRoute } from "@/lib/http/api";
import { AppError } from "@/lib/errors";
import { prisma } from "@/database/client";
import { fileResponseHeaders, readDecryptedFile } from "@/services/storage/file-storage";
import { requireAdmin } from "@/modules/auth/session.service";
import { recordAudit } from "@/modules/audit/audit.service";

/** GET /api/v1/admin/files/:id — identity documents (kyc.read) and support attachments (support.read). Every view is audited. */
export const GET = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req);
  if (!auth.permissions.has("kyc.read") && !auth.permissions.has("support.read")) {
    throw new AppError("FORBIDDEN", "You do not have permission to perform this action");
  }
  const file = await prisma.storedFile.findFirst({ where: { id: params.id, deletedAt: null } });
  if (!file) throw new AppError("NOT_FOUND", "File not found");
  const needed = file.purpose === "KYC_DOCUMENT" ? "kyc.read" : "support.read";
  if (!auth.permissions.has(needed)) {
    throw new AppError("FORBIDDEN", "You do not have permission to perform this action", { permission: needed });
  }
  await recordAudit(prisma, {
    actorType: "ADMIN",
    actorId: auth.admin.id,
    actorLabel: auth.admin.email,
    action: file.purpose === "KYC_DOCUMENT" ? "kyc.document_viewed" : "support.attachment_viewed",
    entityType: "StoredFile",
    entityId: file.id,
    metadata: { ownerUserId: file.ownerUserId },
    context,
  });
  const data = await readDecryptedFile(file);
  return new Response(new Uint8Array(data), { headers: fileResponseHeaders(file) });
});
