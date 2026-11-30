import { apiRoute, jsonData, parseQuery } from "@/lib/http/api";
import { z } from "zod";
import { phoneSchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { lookupRecipient } from "@/modules/wallet/transfer.service";

/** GET /api/v1/transfers/recipient?phone= — masked recipient name for confirmation. */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  const { phone } = parseQuery(req, z.object({ phone: phoneSchema }));
  return jsonData(await lookupRecipient(user.id, phone));
});
