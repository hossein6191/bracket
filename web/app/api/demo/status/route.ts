// GET /api/demo/status: whether the demo maker can act now, its public address, the register it works on,
// its two open demo cards and its credit, and exactly why not when it cannot: "no key set", "the key set is
// not a 0x private key of 64 hex characters", no contract, Studio's RPC not answering, no GEN on its account,
// or its cards and credit still being put up. The key is never echoed.

import { demoStatusNow } from "@/lib/demo-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  return Response.json(await demoStatusNow(), { headers: { "cache-control": "no-store" } });
}
