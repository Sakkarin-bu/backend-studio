"use client";

import * as React from "react";
import { detectLanguage, UI_TEXT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { TriangleAlert } from "@/components/ui/icons";

interface BoundaryState {
  error: Error | null;
}

/**
 * Keeps a render-time throw inside one studio instead of blanking the whole
 * shell (which would also drop the in-memory SQLite database). The fallback
 * offers a remount; a reload is the last resort.
 */
export class StudioBoundary extends React.Component<
  { name: string; children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[studio:${this.props.name}] render failed`, error);
  }

  private retry = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const text = UI_TEXT[detectLanguage()];
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-danger/40 bg-danger-soft/30 p-4">
          <div className="flex items-start gap-3">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium text-foreground">
                {text.studioCrash.title.replace("{studio}", this.props.name)}
              </p>
              <p className="mt-1 break-words font-mono text-[10.5px] leading-relaxed text-muted-foreground">
                {error.message || String(error)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={this.retry}>
                  {text.studioCrash.retry}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => window.location.reload()}>
                  {text.studioCrash.reload}
                </Button>
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                {text.studioCrash.hint}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
