import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { starterTables } from "../src/lib/starter/coursehub-seed";
import { buildDatabaseDDL, buildRebuildPlan } from "../src/lib/db/schema-compiler";

const sqlite3 = await sqlite3InitModule({ print: () => undefined });
const flags =
  sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;

const db = new sqlite3.oo1.DB(":memory:");
db.exec("PRAGMA foreign_keys = ON;");
db.exec("CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE child(id INTEGER PRIMARY KEY, pid INTEGER REFERENCES parent(id) ON DELETE CASCADE);");
db.exec("INSERT INTO parent(id) VALUES (1), (2); INSERT INTO child(id, pid) VALUES (10, 1);");
const bytes = sqlite3.capi.sqlite3_js_db_export(db);
db.close();

const db2 = new sqlite3.oo1.DB(":memory:");
const pointer = sqlite3.wasm.allocFromTypedArray(bytes);
const rc = sqlite3.capi.sqlite3_deserialize(
  db2.pointer,
  "main",
  pointer,
  bytes.byteLength,
  bytes.byteLength,
  flags,
);
console.log("deserialize rc", rc);
db2.exec("PRAGMA foreign_keys = ON;");
console.log("rows", db2.selectObjects("SELECT * FROM child"));

// Grow the deserialized (resizeable) database.
db2.exec("INSERT INTO parent(id) VALUES (3), (4), (5);");
console.log("grown size", sqlite3.capi.sqlite3_js_db_export(db2).byteLength >= bytes.byteLength);

const violations = db2.exec({
  sql: "PRAGMA foreign_key_check;",
  rowMode: "object",
  returnValue: "resultRows",
});
console.log("fk violations", violations);
const checkFk = db2.exec({ sql: "PRAGMA foreign_keys;", rowMode: "object", returnValue: "resultRows" });
console.log("fk pragma", checkFk, "src", db2.selectValue("SELECT COUNT(*) FROM child"));

// Migration transaction + rollback with an FK violation introduced.
db2.exec("PRAGMA foreign_keys = OFF;");
try {
  db2.exec("BEGIN IMMEDIATE;");
  db2.exec("CREATE TABLE child_new(id INTEGER PRIMARY KEY, pid INTEGER REFERENCES parent(id));");
  db2.exec("INSERT INTO child_new(id, pid) SELECT id, 999 FROM child;");
  const bad = db2.exec({ sql: "PRAGMA foreign_key_check;", rowMode: "object", returnValue: "resultRows" });
  console.log("detected violations", bad.length);
  if (bad.length > 0) throw new Error("migration rejected");
  db2.exec("COMMIT;");
} catch (error) {
  db2.exec("ROLLBACK;");
  console.log("rollback ok", error.message);
} finally {
  db2.exec("PRAGMA foreign_keys = ON;");
}
const after = db2.exec({ sql: "PRAGMA foreign_keys;", rowMode: "object", returnValue: "resultRows" });
console.log("fk after", after, "tables", db2.selectObjects("SELECT name FROM sqlite_master WHERE type='table'"));
db2.close();

// Rebuild migration: preserved data by stable column id + renamed column.
const workspace = new sqlite3.oo1.DB(":memory:");
workspace.exec("PRAGMA foreign_keys = ON;");
workspace.exec(buildDatabaseDDL(starterTables(), "sqlite"));
workspace.exec(
  "INSERT INTO users (id, email, password_hash, role, created_at) VALUES (1, 'a@b.dev', 'pbkdf2$x', 'user', datetime('now'))",
);
workspace.exec(
  "INSERT INTO courses (id, owner_id, title, price, status) VALUES (1, 1, 'Original title', 19.5, 'published')",
);
const oldCourses = starterTables().find((table) => table.name === "courses")!;
const newCourses = structuredClone(oldCourses);
const title = newCourses.columns.find((column) => column.name === "title")!;
title.name = "headline";
newCourses.columns.push({
  id: "courses_level",
  name: "level",
  type: "INTEGER",
  primaryKey: false,
  autoIncrement: false,
  notNull: true,
  unique: false,
  default: "0",
  foreignKey: null,
  validation: {},
  transform: "none",
  hash: "none",
  hidden: false,
});
const plan = buildRebuildPlan(oldCourses, newCourses);
workspace.exec("PRAGMA foreign_keys = OFF;");
workspace.exec("BEGIN IMMEDIATE;");
for (const statement of plan.statements) workspace.exec(statement);
const rebuildViolations = workspace.exec({
  sql: "PRAGMA foreign_key_check;",
  rowMode: "object",
  returnValue: "resultRows",
});
if (rebuildViolations.length > 0) throw new Error("rebuild introduced FK violations");
workspace.exec("COMMIT;");
workspace.exec("PRAGMA foreign_keys = ON;");
const migrated = workspace.selectObjects("SELECT * FROM courses");
console.log("migrated", migrated[0], "violations", rebuildViolations.length);
if (migrated[0]?.headline !== "Original title" || Number(migrated[0]?.level) !== 0) {
  throw new Error("rebuild lost column data");
}
console.log("REBUILD MIGRATION OK");
workspace.close();

