import { apiRoute } from "@/lib/http/api";
import { AppError } from "@/lib/errors";
import { prisma } from "@/database/client";
import { fileResponseHeaders, readDecryptedFile } from "@/services/storage/file-storage";
import { requireCustomer } from "@/modules/auth/session.service";

/** GET /api/v1/files/:id — the owner downloads their own file (decrypted on the fly). */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  const file = await prisma.storedFile.findFirst({ where: { id: params.id, ownerUserId: user.id, deletedAt: null } });
  if (!file) throw new AppError("NOT_FOUND", "File not found");
  const data = await readDecryptedFile(file);
  return new Response(new Uint8Array(data), { headers: fileResponseHeaders(file) });
});
