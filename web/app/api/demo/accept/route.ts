// POST /api/demo/accept {order}: the demo maker accepts a visitor's booked order on its translation card,
// staking a tenth of the price from its own credit. Only an order id goes in; nothing a visitor typed is signed.

import { sendAccept } from "@/lib/demo-server";
import { parseOrderId } from "@/lib/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "cache-control": "no-store" };

export async function POST(request: Request) {
  let order = "";
  try {
    const text = await request.text();
    if (text.length > 200) throw new Error("too long");
    const body = JSON.parse(text) as { order?: unknown };
    order = typeof body.order === "string" ? parseOrderId(body.order) : "";
  } catch {
    order = "";
  }
  if (!order) return Response.json({ ok: false, reason: 'send {"order": "O7"}' }, { status: 400, headers: noStore });
  const client = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "local";
  const answer = await sendAccept(order, client);
  return Response.json(answer.body, { status: answer.status, headers: noStore });
}
