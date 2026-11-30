import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { decideKyc, getKycApplicationDetail, startKycReview } from "@/modules/kyc/kyc.service";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start_review") }),
  z.object({ action: z.literal("approve"), reason: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(5).max(1000), customerMessage: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal("request_info"), customerMessage: z.string().trim().min(5).max(1000), reason: z.string().trim().max(1000).optional() }),
]);

/** GET /api/v1/admin/kyc/:id — application detail for the reviewer. */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  await requireAdmin(req, "kyc.read");
  const detail = await getKycApplicationDetail(params.id);
  const { passwordHash: _p, ...user } = detail.app.user;
  return jsonData({ ...detail, app: { ...detail.app, user } });
});

/** POST /api/v1/admin/kyc/:id — start review, approve, reject or request information. Never automatic. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const input = await parseJson(req, actionSchema);
  if (input.action === "start_review") {
    const auth = await requireAdmin(req, "kyc.review");
    return jsonData(await startKycReview({ adminId: auth.admin.id, adminEmail: auth.admin.email, applicationId: params.id, context }));
  }
  const auth = await requireAdmin(req, "kyc.decide");
  const decision = input.action === "approve" ? "APPROVE" : input.action === "reject" ? "REJECT" : "REQUEST_INFO";
  return jsonData(
    await decideKyc({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      permissions: auth.permissions,
      applicationId: params.id,
      decision,
      reason: input.reason,
      customerMessage: "customerMessage" in input ? input.customerMessage : undefined,
      context,
    }),
  );
});
