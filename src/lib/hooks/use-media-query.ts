"use client";

import * as React from "react";

/**
 * Shared media-query subscription. Starts unmatched so the first client
 * render matches the server render (desktop split panes); the effect then
 * applies the real value. This also re-fires when a foldable folds/unfolds
 * or a window is resized across the breakpoint.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = React.useState(false);

  React.useEffect(() => {
    const media = window.matchMedia(query);
    const apply = () => setMatches(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [query]);

  return matches;
}

/** Below lg the studios switch from split panes to sheets/tabs. */
export function useCompactLayout(): boolean {
  return useMediaQuery("(max-width: 1023px)");
}
