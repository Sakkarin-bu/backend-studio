/**
 * Best-effort MySQL → SQLite source translation for hand-written SQL pasted
 * into the SQL console. Covers the dialect surface people commonly copy
 * from MySQL tutorials: AUTO_INCREMENT, integer display widths, VARCHAR(n),
 * ENUM columns, inline KEY/INDEX lines, ENGINE=/CHARSET table options,
 * `UNSIGNED`/`ZEROFILL`, ON UPDATE timestamps, column COMMENTs, `#` line
 * comments, and SERIAL.
 *
 * Only DDL statements are rewritten. The same words inside DML string
 * literals are data, not syntax: rewriting them used to silently corrupt
 * pasted INSERT/UPDATE rows ("VARCHAR(50) rules" → "TEXT rules").
 */
export function translateMysqlToSqlite(sql: string): string {
  // `# comment` lines are MySQL-only and safe to drop anywhere outside a
  // string; they are stripped per line, so a literal that starts a line with
  // `#` is the only lossy case (accept it, as before).
  const withoutHashComments = sql.replace(/^\s*#.*$/gm, "");
  const statements = splitSqlStatements(withoutHashComments);
  if (statements.length === 0) return withoutHashComments;
  return statements
    .map((statement) => {
      const keyword = firstKeyword(statement);
      return keyword === "CREATE" || keyword === "ALTER" ? translateDdl(statement) : statement;
    })
    .join(";\n");
}

function translateDdl(sql: string): string {
  let out = sql;

  // Integer modifiers SQLite does not know.
  out = out.replace(/\bUNSIGNED\b/gi, "");
  out = out.replace(/\bZEROFILL\b/gi, "");

  // AUTO_INCREMENT: normalize spelling, then fold the canonical primary-key
  // form into SQLite's only legal shape, then drop any strays.
  out = out.replace(/AUTO_INCREMENT/gi, "AUTOINCREMENT");
  out = out.replace(
    /\b(?:TINYINT|SMALLINT|MEDIUMINT|BIGINT|INT)\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi,
    "INTEGER PRIMARY KEY AUTOINCREMENT",
  );
  out = out.replace(/\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b/gi, "INTEGER PRIMARY KEY AUTOINCREMENT");
  out = out.replace(/INTEGER PRIMARY KEY AUTOINCREMENT|\bAUTOINCREMENT\b/gi, (match) =>
    match.toUpperCase().includes("PRIMARY") ? "INTEGER PRIMARY KEY AUTOINCREMENT" : "",
  );

  // Display widths and sized strings.
  out = out.replace(/\b(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT)\(\d+\)/gi, "INTEGER");
  out = out.replace(/\bVARCHAR\s*\(\d+\)/gi, "TEXT");
  out = out.replace(/\bCHAR\s*\(\d+\)/gi, "TEXT");
  out = out.replace(/\bBINARY\s*\(\d+\)/gi, "BLOB");
  out = out.replace(/\bVARBINARY\s*\(\d+\)/gi, "BLOB");

  // ENUM('a','b',...) -> TEXT (values stay valid data; constraint is dropped).
  out = out.replace(/\bENUM\s*\((?:[^()']|'[^']*')*\)/gi, "TEXT");

  // SERIAL is MySQL shorthand for an auto-incrementing BIGINT key.
  out = out.replace(/\bSERIAL\b/gi, "INTEGER");

  // Inline index definitions are not valid inside SQLite CREATE TABLE.
  out = out.replace(/^[ \t]*(?:KEY|INDEX)\s+(?:`[^`]+`|[A-Za-z_][\w$]*)\s*\([^)]*\)[ \t]*,?[ \t]*$/gim, "");

  // MySQL-only column attributes.
  out = out.replace(/\bON\s+UPDATE\s+CURRENT_TIMESTAMP(?:\s*\(\s*\))?/gi, "");
  out = out.replace(/\bCOMMENT\s+'(?:[^']|'')*'/gi, "");

  // Table options after the closing paren: ENGINE=..., DEFAULT CHARSET=...
  out = out.replace(/\)\s*ENGINE\b[^;]*/gi, ")");
  out = out.replace(/\bDEFAULT\s+CHARSET\s*=\s*\w+/gi, "");
  out = out.replace(/\bCHARSET\s*=\s*\w+/gi, "");

  return out;
}

/**
 * Split a script into statements on semicolons that are not inside string
 * literals, quoted identifiers, or comments.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1] ?? "";

    if (inLineComment) {
      current += ch;
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      current += ch;
      if (ch === "*" && next === "/") {
        current += next;
        i += 1;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingle) {
      current += ch;
      if (ch === "'") {
        if (next === "'") {
          current += next;
          i += 1;
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '"') inDouble = false;
      continue;
    }
    if (inBacktick) {
      current += ch;
      if (ch === "`") inBacktick = false;
      continue;
    }

    if (ch === "-" && next === "-") {
      inLineComment = true;
      current += ch;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      current += ch;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      current += ch;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      current += ch;
      continue;
    }
    if (ch === "`") {
      inBacktick = true;
      current += ch;
      continue;
    }
    if (ch === ";") {
      const statement = current.trim();
      if (statement) statements.push(statement);
      current = "";
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

export function firstKeyword(statement: string): string {
  const withoutComments = statement
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim();
  const match = /^[A-Za-z]+/.exec(withoutComments);
  return match ? match[0].toUpperCase() : "";
}
