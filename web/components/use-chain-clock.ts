"use client";

import * as React from "react";

import { readChainClock } from "@/lib/chain";

/**
 * The chain's clock in seconds, ticking every second. It is read from stats().now once a minute and run
 * forward locally in between, so every countdown follows the chain and not the visitor's own clock. Until
 * the first read answers the page's own clock stands in; 0 only before the first effect has run.
 */
export function useChainClock(enabled = true): number {
  const [now, setNow] = React.useState(0);
  React.useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let base = { now: Math.floor(Date.now() / 1000), readAt: Date.now() };
    const show = () => setNow(base.now + Math.floor((Date.now() - base.readAt) / 1000));
    const read = () =>
      readChainClock().then(
        (c) => {
          if (stopped) return;
          base = c;
          show();
        },
        () => undefined,
      );
    show();
    void read();
    const every = setInterval(read, 60_000);
    const tick = setInterval(show, 1000);
    return () => {
      stopped = true;
      clearInterval(every);
      clearInterval(tick);
    };
  }, [enabled]);
  return now;
}
