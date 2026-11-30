import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { kycSubmitSchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { getKycOverview, submitKyc } from "@/modules/kyc/kyc.service";

/** GET /api/v1/kyc — verification status. */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  return jsonData(await getKycOverview(user.id));
});

/** POST /api/v1/kyc — submit identity verification (always reviewed by a human). */
export const POST = apiRoute(async (req, { context }) => {
  const { user } = await requireCustomer(req);
  const input = await parseJson(req, kycSubmitSchema);
  const application = await submitKyc(user.id, input, context);
  return jsonData({ reference: application.reference, status: application.status }, 201);
});
