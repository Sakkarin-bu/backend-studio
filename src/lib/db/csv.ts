/**
 * Minimal CSV/JSON row parsing for table import. Dependency-free: handles
 * quoted fields, `""` escapes, CRLF/LF, and a UTF-8 BOM. Parsing is total —
 * malformed CSV yields best-effort rows, while malformed JSON throws so the
 * caller can surface the parser's message.
 */

export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === ",") {
      pushField();
    } else if (ch === "\r") {
      if (src[i + 1] === "\n") i += 1;
      pushRow();
    } else if (ch === "\n") {
      pushRow();
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) pushRow();
  while (rows.length > 0 && (rows[rows.length - 1] as string[]).every((cell) => cell === "")) {
    rows.pop();
  }
  if (rows.length === 0) return [];

  const headers = (rows[0] as string[]).map((header) => header.trim());
  return rows
    .slice(1)
    .filter((cells) => !(cells.length === 1 && cells[0] === ""))
    .map((cells) => {
      const out: Record<string, string> = {};
      headers.forEach((header, index) => {
        if (header) out[header] = cells[index] ?? "";
      });
      return out;
    });
}

function escapeCell(value: unknown): string {
  let text = "";
  if (value === null || value === undefined) text = "";
  else if (value instanceof Uint8Array) text = `<blob ${value.byteLength}>`;
  else if (typeof value === "object") text = JSON.stringify(value);
  else text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serializes rows to CSV (CRLF line endings, trailing newline). */
export function toCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const lines = [headers.map((header) => escapeCell(header)).join(",")];
  for (const row of rows) {
    lines.push(headers.map((header) => escapeCell(row[header])).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Parses a JSON array of row objects (or a `{ data: [...] }` wrapper).
 * Throws with the JSON parser's message on malformed input.
 */
export function parseJsonRows(text: string): Record<string, unknown>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "Invalid JSON");
  }
  let list: unknown;
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (
    parsed !== null &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { data?: unknown }).data)
  ) {
    list = (parsed as { data: unknown[] }).data;
  } else {
    throw new Error("JSON must be an array of rows (or { data: [...] }).");
  }
  return (list as unknown[])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({ ...item }));
}
