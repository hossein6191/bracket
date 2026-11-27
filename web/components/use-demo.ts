"use client";

import * as React from "react";

import { isMock } from "@/lib/chain";
import type { DemoStatus } from "@/lib/demo-maker";

let shared: { at: number; value: Promise<DemoStatus | null> } | null = null;

/** GET /api/demo/status, shared by every component on the page and reused for 30 s. null when it did not answer. */
export function fetchDemoStatus(fresh = false): Promise<DemoStatus | null> {
  if (isMock) return Promise.resolve(null);
  if (!fresh && shared && Date.now() - shared.at < 30_000) return shared.value;
  const value = fetch("/api/demo/status", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<DemoStatus>) : null))
    .catch(() => null);
  shared = { at: Date.now(), value };
  return value;
}

export function useDemoStatus(): DemoStatus | null {
  const [s, setS] = React.useState<DemoStatus | null>(null);
  React.useEffect(() => {
    let live = true;
    void fetchDemoStatus().then((v) => live && setS(v));
    return () => {
      live = false;
    };
  }, []);
  return s;
}

export type DemoAsk = { ok: true; hash: string } | { ok: false; reason: string };

/** POST to one of the demo maker's routes. */
export async function askDemo(path: "accept" | "deliver", body: Record<string, string>): Promise<DemoAsk> {
  try {
    const r = await fetch("/api/demo/" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json()) as DemoAsk;
    return j && typeof j === "object" ? j : { ok: false, reason: "the demo maker gave no answer" };
  } catch {
    return { ok: false, reason: "the demo maker could not be reached; try again in a minute" };
  }
}
