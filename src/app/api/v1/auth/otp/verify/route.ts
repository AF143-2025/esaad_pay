import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { otpVerifySchema } from "@/lib/validation";
import { verifyContact } from "@/modules/auth/auth.service";
import { requireCustomer } from "@/modules/auth/session.service";

/** POST /api/v1/auth/otp/verify — confirm the phone number or e-mail address with a one-time code. */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireCustomer(req, { requireVerified: false });
  const { purpose, code } = await parseJson(req, otpVerifySchema);
  return jsonData(await verifyContact(auth.user.id, purpose, code, context));
});
