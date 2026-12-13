"use client";

import * as React from "react";
import { AlertTriangle, Boxes, RefreshCw } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { clearWorkspace } from "@/lib/db/indexeddb-store";

/**
 * Route-level safety net. Without this file a render throw anywhere below the
 * root layout blanks the whole app (and takes the in-memory SQLite database
 * with it), so offer a reload plus an escape hatch that clears the saved blob.
 */
export default function AppError({ error, reset }: { error: Error; reset: () => void }) {
  const [confirmFresh, setConfirmFresh] = React.useState(false);
  const [clearing, setClearing] = React.useState(false);

  async function startFresh() {
    if (!confirmFresh) {
      setConfirmFresh(true);
      return;
    }
    setClearing(true);
    try {
      await clearWorkspace();
    } finally {
      window.location.reload();
    }
  }

  return (
    <div className="grid-dots flex min-h-dvh flex-col items-center justify-center bg-background px-6">
      <div className="w-full max-w-md rounded-xl border border-danger/40 bg-danger-soft/30 p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-foreground">
              <Boxes className="size-3.5" />
              Backend Studio crashed while rendering
            </p>
            <p className="mt-1 break-words font-mono text-[10.5px] leading-relaxed text-muted-foreground">
              {error.message || String(error)}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={reset} disabled={clearing}>
                <RefreshCw />
                Try again
              </Button>
              <Button variant="ghost" size="sm" onClick={() => window.location.reload()} disabled={clearing}>
                Reload app
              </Button>
              <Button
                variant={confirmFresh ? "destructive" : "ghost"}
                size="sm"
                onClick={() => void startFresh()}
                disabled={clearing}
              >
                Start from a fresh workspace
              </Button>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
              &ldquo;Start fresh&rdquo; deletes the saved database and workspace metadata in this browser; snapshots stay.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
