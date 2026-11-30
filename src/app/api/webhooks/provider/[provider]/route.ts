import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/http/api";
import { receiveProviderWebhook } from "@/modules/webhooks/webhook.service";

/**
 * POST /api/webhooks/provider/:provider — inbound partner events.
 * Authenticated by signature (not cookies), so the CSRF check is disabled for this route only.
 * The raw body is verified BEFORE parsing.
 */
export const POST = apiRoute<{ provider: string }>(
  async (req, { params }) => {
    const rawBody = await req.text();
    const outcome = await receiveProviderWebhook(params.provider, rawBody, req.headers);
    return NextResponse.json(outcome.body, { status: outcome.httpStatus, headers: { "cache-control": "no-store" } });
  },
  { csrf: false },
);
