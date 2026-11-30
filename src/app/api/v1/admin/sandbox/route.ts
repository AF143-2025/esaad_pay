import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { runSandboxSimulation, sandboxActionSchema } from "@/providers/sandbox/simulator";

/** POST /api/v1/admin/sandbox — SANDBOX MODE ONLY: simulate partner/issuer events via signed webhooks. */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireAdmin(req, "sandbox.simulate");
  const action = await parseJson(req, sandboxActionSchema);
  return jsonData({ results: await runSandboxSimulation(action, { id: auth.admin.id, email: auth.admin.email }, context) });
});
