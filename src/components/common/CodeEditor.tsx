"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { sql } from "@codemirror/lang-sql";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import type { Extension } from "@codemirror/state";
import { cn } from "@/lib/utils";

const CodeMirror = dynamic(() => import("@uiw/react-codemirror"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center bg-surface-sunken/40 text-[11px] text-muted-foreground">
      Loading editor…
    </div>
  ),
});

export type CodeLanguage = "sql" | "json" | "html" | "text";

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: CodeLanguage;
  readOnly?: boolean;
  height?: string;
  minHeight?: string;
  placeholder?: string;
  className?: string;
  wrap?: boolean;
  ariaLabel?: string;
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
}

export function CodeEditor({
  value,
  onChange,
  language = "text",
  readOnly = false,
  height = "100%",
  minHeight = "120px",
  placeholder,
  className,
  wrap = false,
  ariaLabel,
  onKeyDown,
}: CodeEditorProps) {
  const { resolvedTheme } = useTheme();
  const extensions = React.useMemo<Extension[]>(() => {
    const base: Extension[] = [];
    if (language === "sql") base.push(sql());
    if (language === "json") base.push(json());
    if (language === "html") base.push(html());
    return base;
  }, [language]);

  return (
    <div
      className={cn(
        "min-h-0 min-w-0 overflow-hidden rounded-md border border-border bg-surface-sunken/60",
        className,
      )}
      data-code-editor
      onKeyDown={onKeyDown}
    >
      <CodeMirror
        value={value}
        height={height}
        minHeight={minHeight}
        theme={resolvedTheme === "light" ? "light" : "dark"}
        extensions={extensions}
        editable={!readOnly}
        readOnly={readOnly}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(next) => onChange?.(next)}
        basicSetup={{
          lineNumbers: true,
          foldGutter: false,
          highlightActiveLine: !readOnly,
          highlightActiveLineGutter: !readOnly,
          bracketMatching: true,
          closeBrackets: true,
          autocompletion: true,
          tabSize: 2,
        }}
        className={cn(wrap && "[&_.cm-content]:whitespace-pre-wrap")}
      />
    </div>
  );
}
