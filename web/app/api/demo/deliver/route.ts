// POST /api/demo/deliver {order, page}: the demo maker names one of its commit-pinned delivery pages
// (lib/demo-maker.ts DEMO_PAGES, by id) on an accepted order of its translation card. Only an order id and
// a page id go in; the address signed is always one of the maker's own.

import { sendDeliver } from "@/lib/demo-server";
import { parseOrderId } from "@/lib/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "cache-control": "no-store" };

export async function POST(request: Request) {
  let order = "";
  let page = "";
  try {
    const text = await request.text();
    if (text.length > 200) throw new Error("too long");
    const body = JSON.parse(text) as { order?: unknown; page?: unknown };
    order = typeof body.order === "string" ? parseOrderId(body.order) : "";
    page = typeof body.page === "string" && /^[a-z]{1,20}$/.test(body.page) ? body.page : "";
  } catch {
    order = "";
  }
  if (!order || !page) return Response.json({ ok: false, reason: 'send {"order": "O7", "page": "spanish"}' }, { status: 400, headers: noStore });
  const answer = await sendDeliver(order, page);
  return Response.json(answer.body, { status: answer.status, headers: noStore });
}
