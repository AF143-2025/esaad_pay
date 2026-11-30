import { apiRoute, jsonData } from "@/lib/http/api";
import { requireCustomer } from "@/modules/auth/session.service";
import { getWalletSummaries } from "@/modules/wallet/wallet.service";

/** GET /api/v1/wallets — IQD and USD wallet balances (minor units as strings). */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req);
  return jsonData(await getWalletSummaries(user.id));
});
