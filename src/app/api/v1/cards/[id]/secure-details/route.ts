import { apiRoute, jsonData } from "@/lib/http/api";
import { requireCustomer } from "@/modules/auth/session.service";
import { getSecureCardDetails } from "@/modules/cards/card.service";

/**
 * GET /api/v1/cards/:id/secure-details — a short-lived session for the issuer's PCI DSS compliant
 * hosted card-details view. ESAAD PAY servers never see the PAN or CVV. Sandbox returns "unavailable".
 */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  return jsonData(await getSecureCardDetails(user.id, params.id));
});
