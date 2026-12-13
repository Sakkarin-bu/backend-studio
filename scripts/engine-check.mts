import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { seedStarterWorkspace } from "@/lib/starter/coursehub-seed";
import { executeMockRequest } from "@/lib/engine/request-executor";
import { createActorToken, pbkdf2Hash, sha256Hex, verifyPassword } from "@/lib/crypto/hash-engine";
import { prepareRecord } from "@/lib/engine/validator";
import { syncTablesFromDb, type DbTableInfo } from "@/lib/db/schema-sync";
import { splitSqlStatements, translateMysqlToSqlite } from "@/lib/db/mysql-compat";
import { buildCreateTable, defaultLiteral } from "@/lib/db/schema-compiler";
import { DEFAULT_AUTH_SETTINGS, resolveUsersSpec } from "@/lib/engine/auth-service";
import { parseCsv, parseJsonRows, toCsv } from "@/lib/db/csv";
import { evaluateAssertion, extractValue, getPathValue, renderTemplate, templateVars, type AssertionResult } from "@/lib/engine/scenario";
import { generateExportBundle } from "@/lib/exporter/generators";
import type { MockApiRequest, MockApiResponse, QueryResult, ScenarioAssertion } from "@/types/studio";

const sqlite3 = await sqlite3InitModule({ print: () => undefined });
const db = new sqlite3.oo1.DB(":memory:");
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA journal_mode = MEMORY;");

function execOne(sql: string, bind: unknown[] = []): QueryResult {
  const startedAt = performance.now();
  const stmt = db.prepare(sql);
  const rows: Record<string, unknown>[] = [];
  let columns: string[] = [];
  let changes = 0;
  let lastInsertRowid = 0;
  try {
    if (bind.length > 0) stmt.bind(bind as never);
    try {
      columns = stmt.getColumnNames();
    } catch {
      columns = [];
    }
    while (stmt.step()) {
      const row: Record<string, unknown> = {};
      for (let index = 0; index < columns.length; index += 1) {
        row[columns[index]] = stmt.get(index);
      }
      rows.push(row);
    }
    changes = Number(db.changes());
    lastInsertRowid = Number(sqlite3.capi.sqlite3_last_insert_rowid(db));
  } finally {
    stmt.finalize();
  }
  return {
    columns,
    rows,
    changes,
    lastInsertRowid,
    durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
  };
}

const adapter = {
  exec: async (sql: string, bind: unknown[] = []) => execOne(sql, bind),
  execScript: async (sql: string) => {
    db.exec(sql);
    return {
      columns: [],
      rows: [],
      changes: Number(db.changes()),
      lastInsertRowid: Number(sqlite3.capi.sqlite3_last_insert_rowid(db)),
      durationMs: 0,
    };
  },
};

let failures = 0;
function check(name: string, condition: boolean, detail?: unknown) {
  if (condition) {
    console.log(`PASS ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL ${name}`, detail === undefined ? "" : detail);
  }
}

const meta = await seedStarterWorkspace(adapter);
const alice = meta.actors.find((actor) => actor.id === "actor_alice")!;
const bob = meta.actors.find((actor) => actor.id === "actor_bob")!;
const root = meta.actors.find((actor) => actor.id === "actor_root")!;
const guest = meta.actors.find((actor) => actor.id === "actor_guest")!;

const aliceToken = await createActorToken(alice, "valid");
const bobToken = await createActorToken(bob, "valid");
const rootToken = await createActorToken(root, "valid");
const expiredToken = await createActorToken(alice, "expired");
const tamperedToken = await createActorToken(alice, "tampered");

const context = {
  db: { exec: adapter.exec },
  tables: meta.tables,
  routes: meta.routes,
  policies: meta.policies,
  actors: meta.actors,
  authSettings: { ...DEFAULT_AUTH_SETTINGS, lockoutThreshold: 3 },
};

async function call(
  method: MockApiRequest["method"],
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<MockApiResponse> {
  return executeMockRequest(
    {
      method,
      path,
      body: options.body,
      headers: options.token ? { authorization: `Bearer ${options.token}` } : undefined,
    },
    context as never,
  );
}

const users = execOne("SELECT * FROM users ORDER BY id");
check("seed users", users.rows.length === 4, users.rows.length);
check(
  "PBKDF2 password hash",
  String(users.rows[0]?.password_hash ?? "").startsWith("pbkdf2$"),
  users.rows[0]?.password_hash,
);

const courses = execOne("SELECT * FROM courses ORDER BY id");
check("password verify accepts correct", await verifyPassword("hunter2-rocks", await pbkdf2Hash("hunter2-rocks")));
check("password verify rejects wrong", !(await verifyPassword("nope-nope", await pbkdf2Hash("hunter2-rocks"))));
check("password verify accepts sha256 fallback", await verifyPassword("hunter2-rocks", await sha256Hex("hunter2-rocks")));
check("password verify rejects garbage stored", !(await verifyPassword("hunter2-rocks", "not-a-hash")));
check("seed courses", courses.rows.length >= 3, courses.rows.length);
check("course owners", courses.rows.some((row) => row.owner_id === 1) && courses.rows.some((row) => row.owner_id === 2));

const showcaseSeed = execOne("SELECT COUNT(*) AS n FROM showcase");
check("showcase gallery seeded", showcaseSeed.rows[0]?.n === 4, showcaseSeed.rows[0]);

const guestList = await call("GET", "/courses?limit=2&page=1&sort=-id&include=lessons");
check("guest public list 200", guestList.status === 200, guestList.status);
check("list pagination meta", (guestList.body as any)?.meta?.limit === 2, guestList.body);
check("list include lessons", Array.isArray((guestList.body as any)?.data?.[0]?.lessons), (guestList.body as any)?.data?.[0]);
check("list sql executed", guestList.sql.length >= 2, guestList.sql.length);

const filtered = await call("GET", "/courses?filter[status]=published&limit=50");
check(
  "filter only matches",
  filtered.status === 200 &&
    ((filtered.body as any)?.data ?? []).every((row: any) => row.status === "published"),
  filtered.body,
);

const nested = await call("GET", "/courses/1/lessons");
check(
  "nested list 200",
  nested.status === 200 &&
    ((nested.body as any)?.data ?? []).every((row: any) => row.course_id === 1),
  nested.body,
);

const nestedMissing = await call("GET", "/courses/9999/lessons");
check("nested missing parent 404", nestedMissing.status === 404, nestedMissing.status);

// Includes must not bypass RBAC on the related table.
meta.policies["guest::lessons::read"] = "DENY";
const includeDenied = await call("GET", "/courses/1?include=lessons");
check(
  "include respects denied child read",
  includeDenied.status === 200 && !("lessons" in ((includeDenied.body as any)?.data ?? {})),
  includeDenied.body,
);
delete meta.policies["guest::lessons::read"];

meta.policies["user::users::read"] = "DENY";
const parentIncludeDenied = await call("GET", "/orders?include=users&limit=10", { token: aliceToken });
check(
  "include respects denied parent read",
  parentIncludeDenied.status === 200 &&
    ((parentIncludeDenied.body as any)?.data ?? []).length > 0 &&
    ((parentIncludeDenied.body as any)?.data ?? []).every((row: any) => !("users" in row)),
  parentIncludeDenied.body,
);
meta.policies["user::users::read"] = "OWN_ONLY";

const ownIncludes = await call("GET", "/orders?include=users&limit=10", { token: aliceToken });
check(
  "include scopes parent ownership",
  ownIncludes.status === 200 &&
    ((ownIncludes.body as any)?.data ?? []).some((row: any) => row.users === null) &&
    ((ownIncludes.body as any)?.data ?? []).every(
      (row: any) => row.buyer_id !== 1 || row.users?.id === 1,
    ),
  ownIncludes.body,
);

// Nested lists must also apply the OWN_ONLY scope of the child table.
meta.policies["user::courses::read"] = "OWN_ONLY";
const nestedOwn = await call("GET", "/users/2/courses", { token: aliceToken });
check(
  "nested list scopes ownership",
  nestedOwn.status === 200 && ((nestedOwn.body as any)?.data ?? []).length === 0,
  nestedOwn.body,
);
meta.policies["user::courses::read"] = "ALLOW_ALL";

// OWN_ONLY create must force the owner column to the authenticated actor.
meta.policies["user::courses::create"] = "OWN_ONLY";
const ownCreate = await call("POST", "/courses", {
  token: aliceToken,
  body: { title: "Spoofed owner", price: 10, status: "draft", owner_id: 2 },
});
const ownCreateRow = execOne("SELECT owner_id FROM courses WHERE id = ?", [
  (ownCreate.body as any)?.data?.id,
]);
check(
  "OWN_ONLY create forces owner",
  ownCreate.status === 201 && Number(ownCreateRow.rows[0]?.owner_id) === 1,
  { status: ownCreate.status, body: ownCreate.body, row: ownCreateRow.rows[0] },
);
meta.policies["user::courses::create"] = "ALLOW_ALL";

meta.policies["user::orders::delete"] = "DENY";
const authenticatedDeny = await call("DELETE", "/orders/1", { token: aliceToken });
check("authenticated deny 403", authenticatedDeny.status === 403, authenticatedDeny.status);
meta.policies["user::orders::delete"] = "OWN_ONLY";

const injection = await call("GET", "/courses?sort=id%3BDROP%20TABLE%20courses");
const courseTable = execOne("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name='courses'");
check("sort injection ignored", injection.status === 200 && Number(courseTable.rows[0]?.c) === 1, injection.status);

const methodNotAllowed = await call("DELETE", "/courses");
check(
  "method not allowed 405",
  methodNotAllowed.status === 405 && Boolean(methodNotAllowed.headers.allow),
  { status: methodNotAllowed.status, headers: methodNotAllowed.headers },
);

const faultRoute = meta.routes.find((route) => route.id === "courses_find")!;
faultRoute.fault = "429";
const fault = await call("GET", "/courses/1");
check(
  "fault injection 429",
  fault.status === 429 && fault.headers["x-fault-injected"] === "true" && !fault.mutated,
  { status: fault.status, headers: fault.headers },
);
faultRoute.fault = "none";

const guestCreate = await call("POST", "/courses", { body: { title: "Nope" } });
check("guest create 401", guestCreate.status === 401, guestCreate.status);

const expired = await call("GET", "/courses", { token: expiredToken });
check("expired token 401", expired.status === 401, expired.status);

const tampered = await call("GET", "/courses", { token: tamperedToken });
check("tampered token 401", tampered.status === 401, tampered.status);

const aliceList = await call("GET", "/courses", { token: aliceToken });
check("user list 200", aliceList.status === 200, aliceList.status);

const ownCourse = courses.rows.find((row) => row.owner_id === 1);
const otherCourse = courses.rows.find((row) => row.owner_id === 2);
check("ownership fixtures", Boolean(ownCourse && otherCourse));

const idor = await call("PATCH", `/courses/${String(otherCourse?.id)}`, {
  token: aliceToken,
  body: { title: "IDOR attempt" },
});
check("IDOR patch 403", idor.status === 403, idor.status);
const otherAfter = execOne("SELECT title FROM courses WHERE id = ?", [otherCourse?.id]);
check("IDOR row untouched", otherAfter.rows[0]?.title === otherCourse?.title, otherAfter.rows[0]);

// OWN_ONLY may not hand a row to another owner, even from the owner themself.
const transfer = await call("PATCH", `/courses/${String(ownCourse?.id)}`, {
  token: aliceToken,
  body: { owner_id: 2, title: "Transfer attempt" },
});
const transferRow = execOne("SELECT owner_id FROM courses WHERE id = ?", [ownCourse?.id]);
check(
  "OWN_ONLY update cannot transfer ownership",
  Number(transferRow.rows[0]?.owner_id) === 1,
  { status: transfer.status, owner: transferRow.rows[0] },
);

// Numeric filters must reject junk instead of binding NaN (→ NULL → empty 200).
const badFilter = await call("GET", "/courses?filter[price]=abc");
check("numeric filter rejects junk", badFilter.status === 400, badFilter.status);

// Malformed percent-encoding must not escape matchRoute as a 500.
const badEscape = await call("GET", "/courses/%E0%A4%A");
check("malformed path escape is not a 500", badEscape.status < 500, badEscape.status);

// A client echoing the stored hash back must not get it hashed twice.
const storedHash = String(execOne("SELECT password_hash FROM users WHERE id = 1").rows[0]?.password_hash ?? "");
const echoHash = await call("PATCH", "/users/1", {
  token: rootToken,
  body: { password_hash: storedHash },
});
const rehashed = execOne("SELECT password_hash FROM users WHERE id = 1");
check(
  "echoed hash is not hashed twice",
  echoHash.status === 200 && String(rehashed.rows[0]?.password_hash ?? "") === storedHash,
  { status: echoHash.status, before: storedHash, after: rehashed.rows[0]?.password_hash },
);

const ownPatch = await call("PATCH", `/courses/${String(ownCourse?.id)}`, {
  token: aliceToken,
  body: { title: "Alice patched title" },
});
check("owner patch 200", ownPatch.status === 200, ownPatch.status);

const emptyPatch = await call("PATCH", `/courses/${String(ownCourse?.id)}`, {
  token: aliceToken,
  body: {},
});
check("empty patch 422", emptyPatch.status === 422, emptyPatch.status);

const putMissing = await call("PUT", `/courses/${String(ownCourse?.id)}`, {
  token: aliceToken,
  body: { title: "Only title" },
});
check("PUT missing fields 422", putMissing.status === 422, { status: putMissing.status, body: putMissing.body });

const putFull = await call("PUT", `/courses/${String(ownCourse?.id)}`, {
  token: aliceToken,
  body: {
    title: "Full replace",
    price: 12.5,
    status: "published",
    owner_id: 1,
  },
});
check("PUT full 200", putFull.status === 200, { status: putFull.status, body: putFull.body });

const invalidCreate = await call("POST", "/courses", {
  token: aliceToken,
  body: { title: "" },
});
check("validation 422", invalidCreate.status === 422, invalidCreate.status);

const hidden = await call("GET", "/users/1", { token: rootToken });
const hiddenBody = hidden.body as any;
check("hidden password stripped", hiddenBody?.data && !("password_hash" in hiddenBody.data), hiddenBody);

const isolate = await call("PATCH", "/users/1", {
  token: rootToken,
  body: { password_hash: "plaintext" },
});
check("password hash transform", isolate.status === 200, isolate.status);
const hashAfter = execOne("SELECT password_hash FROM users WHERE id = 1");
check(
  "password never stored plaintext",
  String(hashAfter.rows[0]?.password_hash ?? "").startsWith("pbkdf2$"),
  hashAfter.rows[0],
);

const cascadeSource = execOne(
  "SELECT c.id FROM courses c JOIN lessons l ON l.course_id = c.id LIMIT 1",
);
if (cascadeSource.rows[0]) {
  const cascadeId = cascadeSource.rows[0].id;
  const rootDelete = await call("DELETE", `/courses/${String(cascadeId)}`, { token: rootToken });
  check("admin delete 200", rootDelete.status === 200, rootDelete.status);
  const lessonsAfter = execOne("SELECT COUNT(*) AS c FROM lessons WHERE course_id = ?", [cascadeId]);
  check("cascade removed lessons", Number(lessonsAfter.rows[0]?.c) === 0, lessonsAfter.rows[0]);
}

const restrictedDelete = await call("DELETE", "/users/1", { token: rootToken });
check("restrict conflict 409", restrictedDelete.status === 409, {
  status: restrictedDelete.status,
  body: restrictedDelete.body,
});

const disabledRoute = meta.routes[0];
if (disabledRoute) {
  const before = disabledRoute.enabled;
  disabledRoute.enabled = false;
  const disabled = await call(disabledRoute.method, disabledRoute.path.replace(":id", "1"), { token: rootToken });
  check("disabled route falls through", disabled.status === 405 || disabled.status === 404, disabled.status);
  disabledRoute.enabled = before;
}

const foreignKeyCheck = execOne("PRAGMA foreign_key_check");
check("no FK violations", foreignKeyCheck.rows.length === 0, foreignKeyCheck.rows);

// --- Full Access (bypass) actor: no token, no role, every table ----------
const bypass = meta.actors.find((actor) => actor.id === "actor_bypass")!;
check("bypass actor seeded", Boolean(bypass) && bypass.role === "bypass", bypass?.role);
const bypassContext = { ...context, activeActor: bypass };
async function bypassCall(
  method: MockApiRequest["method"],
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<MockApiResponse> {
  return executeMockRequest(
    {
      method,
      path,
      body: options.body,
      headers: options.token ? { authorization: `Bearer ${options.token}` } : undefined,
    },
    bypassContext as never,
  );
}

const guestUsers = await call("GET", "/users?limit=50");
check("guest still denied users list", guestUsers.status === 401, guestUsers.status);

const bypassUsers = await bypassCall("GET", "/users?limit=50");
const bypassUsersData = (bypassUsers.body as { data?: Record<string, unknown>[] })?.data ?? [];
check(
  "bypass reads DENY table without any token",
  bypassUsers.status === 200 && bypassUsersData.length === 4,
  { status: bypassUsers.status, rows: bypassUsersData.length },
);
check(
  "bypass still strips schema-hidden columns",
  bypassUsersData.length > 0 && !("password_hash" in bypassUsersData[0]),
  bypassUsersData[0] ? Object.keys(bypassUsersData[0]) : null,
);

const bypassCourses = await bypassCall("GET", "/courses?limit=50&include=lessons");
const bypassCoursesBody = bypassCourses.body as { data?: { lessons?: unknown[] }[]; meta?: { total?: number } };
check(
  "bypass reads all courses plus includes without token",
  bypassCourses.status === 200 && (bypassCoursesBody.meta?.total ?? 0) >= 3 && Array.isArray(bypassCoursesBody.data?.[0]?.lessons),
  { status: bypassCourses.status, total: bypassCoursesBody.meta?.total },
);

const bypassPatch = await bypassCall("PATCH", "/courses/2", { body: { title: "Edited by bypass" } });
check("bypass patches another owner's row (no IDOR)", bypassPatch.status === 200, { status: bypassPatch.status, body: bypassPatch.body });

const bypassCreate = await bypassCall("POST", "/courses", {
  body: { owner_id: 1, title: "Bypass course", price: 12.5, status: "draft" },
});
check("bypass creates without token", bypassCreate.status === 201, { status: bypassCreate.status, body: bypassCreate.body });

const bypassTampered = await bypassCall("GET", "/users?limit=1", { token: tamperedToken });
check("bypass ignores even a tampered token header", bypassTampered.status === 200, bypassTampered.status);

const bypassBundle = generateExportBundle({
  tables: meta.tables,
  routes: meta.routes,
  policies: meta.policies,
  activeActor: bypass,
  token: null,
  baseUrl: "http://localhost:3000",
});
check("export curl omits auth for bypass", !bypassBundle.curl.includes("-H 'Authorization"), bypassBundle.curl);
check(
  "export fetch omits auth for bypass",
  !bypassBundle.fetch.includes("Bearer") && bypassBundle.fetch.includes("BYPASS"),
  bypassBundle.fetch.slice(0, 400),
);

// --- Manual form insert (Data tab): typed strings through the same pipeline -
const coursesTable = meta.tables.find((table) => table.name === "courses")!;
const typed = await prepareRecord(
  coursesTable,
  { owner_id: "1", title: "_TYPED ROW_", price: "9.99", status: "draft" },
  "create",
);
check(
  "manual typed payload coerces and validates",
  typed.issues.length === 0 && typed.values.owner_id === 1 && typed.values.price === 9.99,
  { issues: typed.issues, values: typed.values },
);
const typedBad = await prepareRecord(coursesTable, { owner_id: "abc", price: "x" }, "create");
check("manual typed payload rejects bad numbers", typedBad.issues.length > 0, typedBad.issues);

// --- SQL -> schema sync (tables/columns created by raw SQL join the studio) -
const fakeDbTables: DbTableInfo[] = meta.tables
  .filter((table) => table.name !== "lessons")
  .map((table) => ({
    name: table.name,
    columns: [
      ...table.columns.map((column) => ({
        name: column.name,
        type: column.type,
        notNull: column.notNull,
        defaultValue: column.default,
        pk: column.primaryKey ? 1 : 0,
      })),
      ...(table.name === "users"
        ? [{ name: "nickname", type: "TEXT", notNull: false, defaultValue: null, pk: 0 }]
        : []),
    ],
    foreignKeys: table.columns
      .filter((column) => column.foreignKey)
      .map((column) => ({
        from: column.name,
        toTable: column.foreignKey!.table,
        toColumn: column.foreignKey!.column,
        onDelete: column.foreignKey!.onDelete,
      })),
    uniqueColumns: table.columns.filter((column) => column.unique).map((column) => column.name),
  }));
fakeDbTables.push({
  name: "notes",
  columns: [
    { name: "id", type: "INTEGER", notNull: true, defaultValue: null, pk: 1 },
    { name: "owner_id", type: "INTEGER", notNull: true, defaultValue: null, pk: 0 },
    { name: "body", type: "TEXT", notNull: false, defaultValue: null, pk: 0 },
  ],
  foreignKeys: [{ from: "owner_id", toTable: "users", toColumn: "id", onDelete: "CASCADE" }],
  uniqueColumns: [],
});
const synced = syncTablesFromDb(meta.tables, fakeDbTables);
fakeDbTables.push({
  name: "_auth_sessions",
  columns: [
    { name: "id", type: "TEXT", notNull: true, defaultValue: null, pk: 1 },
    { name: "user_id", type: "INTEGER", notNull: true, defaultValue: null, pk: 0 },
  ],
  foreignKeys: [],
  uniqueColumns: [],
});
const syncedWithAuth = syncTablesFromDb(meta.tables, fakeDbTables);
check(
  "sql sync hides _auth system tables",
  !syncedWithAuth.addedNames.includes("_auth_sessions") &&
    !syncedWithAuth.tables.some((table) => table.name === "_auth_sessions"),
  syncedWithAuth.addedNames,
);
check("sql sync adds new table", synced.addedNames.includes("notes"), synced.addedNames);
check("sql sync removes dropped table", synced.removedNames.includes("lessons"), synced.removedNames);
check(
  "sql sync adds new column",
  synced.tables.find((table) => table.name === "users")?.columns.some((column) => column.name === "nickname") ?? false,
);
check(
  "sql sync infers owner column",
  synced.tables.find((table) => table.name === "notes")?.ownerColumn === "owner_id",
  synced.tables.find((table) => table.name === "notes")?.ownerColumn,
);
check(
  "sql sync keeps existing column metadata",
  synced.tables.find((table) => table.name === "courses")?.columns.find((column) => column.name === "price")?.validation.min === 0,
);

// --- Scenario helpers: templating, dot-paths, assertions -------------------
{
  check("scenario template renders", renderTemplate("/x/{{ id }}", { id: "7" }) === "/x/7");
  check("scenario template vars listed", JSON.stringify(templateVars("/{{a}}/{{b}}/{{a}}")) === JSON.stringify(["a", "b"]));
  check("scenario path resolves array index", getPathValue({ data: [{ id: 3 }] }, "data.0.id") === 3);
  check("scenario path missing is undefined", getPathValue({ a: 1 }, "a.b.c") === undefined);
  const simCtx = { status: 201, body: { data: { title: "Hi", price: 42 } }, headers: { "x-actor-role": "user" } };
  const simAssert = (partial: Partial<ScenarioAssertion>): AssertionResult =>
    evaluateAssertion({ id: "a", type: "field", path: "", op: "eq", expected: "", ...partial }, simCtx);
  check("scenario assert status eq", simAssert({ type: "status", op: "eq", expected: "201" }).passed);
  check("scenario assert field eq", simAssert({ path: "data.title", op: "eq", expected: "Hi" }).passed);
  check("scenario assert field gt", simAssert({ path: "data.price", op: "gt", expected: "10" }).passed);
  check("scenario assert field contains", simAssert({ path: "data.title", op: "contains", expected: "H" }).passed);
  check("scenario assert field exists", simAssert({ path: "data.title", op: "exists" }).passed);
  check("scenario assert field missing fails", !simAssert({ path: "data.nope", op: "exists" }).passed);
  check("scenario assert header case-insensitive", simAssert({ type: "header", path: "X-Actor-Role", op: "eq", expected: "user" }).passed);
  check("scenario assert failure message has actual", simAssert({ path: "data.price", op: "eq", expected: "1" }).message.includes("42"));
  check("scenario extract stringifies", extractValue({ id: "e1", varName: "v", source: "body", path: "data.price" }, simCtx) === "42");
  check("scenario extract missing undefined", extractValue({ id: "e2", varName: "v", source: "body", path: "nope" }, simCtx) === undefined);

  // Simulated end-to-end: register -> login -> extract token -> authorized create -> assert.
  // (A fresh user: earlier checks in this suite already rotated alice's password.)
  await call("POST", "/auth/register", { body: { email: "sim@x.dev", password: "hunter2-rocks" } });
  const simLogin = await call("POST", "/auth/login", { body: { email: "sim@x.dev", password: "hunter2-rocks" } });
  const simToken = extractValue(
    { id: "s1", varName: "token", source: "body", path: "accessToken" },
    { status: simLogin.status, body: simLogin.body, headers: simLogin.headers },
  );
  check("scenario sim login extracts token", typeof simToken === "string" && simToken.length > 0, simLogin.status);
  const simCreate = await call("POST", "/courses", {
    token: simToken,
    body: { title: "Scenario sim course", price: 10, status: "draft", owner_id: 1 },
  });
  check(
    "scenario sim create asserts 201",
    evaluateAssertion(
      { id: "s2", type: "status", path: "", op: "eq", expected: "201" },
      { status: simCreate.status, body: simCreate.body, headers: simCreate.headers },
    ).passed,
    simCreate.status,
  );
  const simCourseId = extractValue(
    { id: "s3", varName: "courseId", source: "body", path: "data.id" },
    { status: simCreate.status, body: simCreate.body, headers: simCreate.headers },
  );
  check("scenario sim extracts created id", simCourseId !== undefined, simCreate.body);
}

check("miniapp users spec resolves", resolveUsersSpec(meta.tables)?.passwordColumn.name === "password_hash");
check(
  "miniapp users spec rejects users-less workspace",
  resolveUsersSpec(meta.tables.filter((table) => table.name !== "users")) === null,
);
check(
  "seeded miniapp project exists",
  (meta.miniApps?.length ?? 0) >= 1 &&
    meta.miniApps[0].html.includes("App.login") &&
    meta.miniApps[0].html.includes("App.me"),
  meta.miniApps?.length,
);

// --- Auth lifecycle: register / login / refresh / logout -------------------
// Tokens issued here behave like a real backend session: rotating refresh
// tokens, theft detection on reuse, lockout after repeated failures, and
// access tokens that die the moment their session is revoked.
{
  const bodyOf = (response: MockApiResponse): any => (response.body ?? {}) as any;
  const codeOf = (response: MockApiResponse): string => bodyOf(response)?.error?.code ?? "";

  const reg = await call("POST", "/auth/register", {
    body: { email: "new@x.dev", password: "hunter2-rocks", role: "admin" },
  });
  check("auth register creates user", reg.status === 201, reg.status);
  const regRow = execOne("SELECT password_hash, role FROM users WHERE email = 'new@x.dev'");
  check(
    "auth register hashes password and blocks escalation",
    String(regRow.rows[0]?.password_hash ?? "").startsWith("pbkdf2$") && regRow.rows[0]?.role === "user",
    regRow.rows[0],
  );
  check(
    "auth register duplicate 409",
    (await call("POST", "/auth/register", { body: { email: "new@x.dev", password: "hunter2-rocks" } })).status === 409,
  );

  const badLogin = await call("POST", "/auth/login", { body: { email: "new@x.dev", password: "wrong-password" } });
  check("auth login wrong password generic 401", badLogin.status === 401 && codeOf(badLogin) === "invalid_credentials", badLogin.status);
  const ghostLogin = await call("POST", "/auth/login", { body: { email: "ghost@x.dev", password: "whatever-123" } });
  check("auth login unknown email same 401", ghostLogin.status === 401 && codeOf(ghostLogin) === "invalid_credentials", ghostLogin.status);

  const login = await call("POST", "/auth/login", { body: { email: "new@x.dev", password: "hunter2-rocks" } });
  const pair1 = bodyOf(login);
  check("auth login issues token pair", login.status === 200 && typeof pair1.accessToken === "string" && typeof pair1.refreshToken === "string", login.status);
  const me = await call("GET", "/users?limit=1", { token: pair1.accessToken });
  check("auth access token authenticates", me.status === 200, me.status);

  const refreshed = await call("POST", "/auth/refresh", { body: { refreshToken: pair1.refreshToken } });
  const pair2 = bodyOf(refreshed);
  check("auth refresh rotates tokens", refreshed.status === 200 && pair2.refreshToken !== pair1.refreshToken, refreshed.status);
  const reuse = await call("POST", "/auth/refresh", { body: { refreshToken: pair1.refreshToken } });
  check("auth refresh reuse detected", reuse.status === 401 && codeOf(reuse) === "token_reuse_detected", reuse.status);
  const afterReuse = await call("GET", "/users?limit=1", { token: pair2.accessToken });
  check("auth reuse revokes all sessions", afterReuse.status === 401 && codeOf(afterReuse) === "session_revoked", afterReuse.status);

  const login3 = await call("POST", "/auth/login", { body: { email: "new@x.dev", password: "hunter2-rocks" } });
  const pair3 = bodyOf(login3);
  const logout = await call("POST", "/auth/logout", { body: { refreshToken: pair3.refreshToken } });
  check("auth logout ok", logout.status === 200, logout.status);
  const afterLogout = await call("GET", "/users?limit=1", { token: pair3.accessToken });
  check("auth logout revokes access token", afterLogout.status === 401 && codeOf(afterLogout) === "session_revoked", afterLogout.status);

  await call("POST", "/auth/register", { body: { email: "lock@x.dev", password: "hunter2-rocks" } });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await call("POST", "/auth/login", { body: { email: "lock@x.dev", password: "wrong-password" } });
  }
  const locked = await call("POST", "/auth/login", { body: { email: "lock@x.dev", password: "hunter2-rocks" } });
  check("auth lockout after threshold", locked.status === 423 && codeOf(locked) === "account_locked", locked.status);

  const noUsersContext = {
    ...context,
    tables: meta.tables.filter((table) => table.name !== "users"),
  };
  const noUsers = await executeMockRequest(
    { method: "POST", path: "/auth/login", body: { email: "a@b.dev", password: "whatever-123" } },
    noUsersContext as never,
  );
  check("auth without users table 503", noUsers.status === 503 && codeOf(noUsers) === "auth_not_configured", noUsers.status);

  const login4 = await call("POST", "/auth/login", { body: { email: "new@x.dev", password: "hunter2-rocks" } });
  const pair4 = bodyOf(login4);
  execOne("DROP TABLE _auth_sessions");
  const afterDrop = await call("GET", "/users?limit=1", { token: pair4.accessToken });
  check("auth dropped session store revokes not 500", afterDrop.status === 401 && codeOf(afterDrop) === "session_revoked", afterDrop.status);
}

// --- CSV / JSON row parsing --------------------------------------------------
{
  const csvRows = parseCsv('name,note\r\n"สมชาย, ใจดี","พูด ""สวัสดี"""\nplain,x\n');
  check("csv parses quoted comma + thai + escapes", csvRows[0]?.name === "สมชาย, ใจดี" && csvRows[0]?.note === 'พูด "สวัสดี"', csvRows[0]);
  check("csv parses crlf and plain rows", csvRows.length === 2 && csvRows[1]?.name === "plain", csvRows.length);
  check("csv strips bom", parseCsv("\uFEFFa,b\n1,2")[0]?.a === "1");
  const back = parseCsv(toCsv(["name", "note"], [{ name: 'a"b', note: "x,y" }, { name: "สมหญิง", note: null }]));
  check(
    "csv round trip escapes",
    back[0]?.name === 'a"b' && back[0]?.note === "x,y" && back[1]?.name === "สมหญิง" && back[1]?.note === "",
    back,
  );
  check("json rows array", parseJsonRows('[{"a":1}]')[0]?.a === 1);
  check("json rows data wrapper", parseJsonRows('{"data":[{"a":2}]}')[0]?.a === 2);
  let jsonThrew = false;
  try {
    parseJsonRows("{nope");
  } catch {
    jsonThrew = true;
  }
  check("json rows malformed throws", jsonThrew);
}

// --- MySQL-flavoured script pasted into the SQL console ---------------------
const mysqlScript = `
-- 1. create table
CREATE TABLE mysql_users (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- 2. insert rows
INSERT INTO mysql_users (name, email) VALUES
  ('สมชาย ใจดี', 'somchai@example.com'),
  ('สมหญิง เก่งมาก', 'somying@example.com');
-- 3. read back
SELECT * FROM mysql_users;
`;
const translatedMysql = translateMysqlToSqlite(mysqlScript);
check(
  "mysql AUTO_INCREMENT translated",
  translatedMysql.includes("INTEGER PRIMARY KEY AUTOINCREMENT") && !/AUTO_INCREMENT/.test(translatedMysql),
  translatedMysql.slice(0, 200),
);
check(
  "mysql script splits into 3 statements",
  splitSqlStatements(translatedMysql).length === 3,
  splitSqlStatements(translatedMysql).length,
);
await adapter.execScript(translatedMysql);
const mysqlRows = execOne("SELECT name, email FROM mysql_users ORDER BY id");
check(
  "mysql script runs in sqlite",
  mysqlRows.rows.length === 2 && mysqlRows.rows[0]?.name === "สมชาย ใจดี",
  mysqlRows.rows,
);
const mysqlDdl = execOne("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'mysql_users'");
check(
  "mysql table has autoincrement pk",
  /INTEGER PRIMARY KEY AUTOINCREMENT/.test(String(mysqlDdl.rows[0]?.sql ?? "")),
  mysqlDdl.rows[0]?.sql,
);

const dmlWithMysqlWords =
  "INSERT INTO mysql_users (name, email) VALUES ('AUTO_INCREMENT and VARCHAR(50) rules', 'x@y.z')";
check(
  "mysql shim leaves DML string literals untouched",
  translateMysqlToSqlite(dmlWithMysqlWords) === dmlWithMysqlWords,
  translateMysqlToSqlite(dmlWithMysqlWords),
);

const injectedDefault = "'x'); DROP TABLE orders; --'";
check(
  "defaultLiteral re-quotes an injected statement",
  defaultLiteral(injectedDefault) === "'x''); DROP TABLE orders; --'",
  defaultLiteral(injectedDefault),
);
const injectDdl = buildCreateTable({
  id: "tbl_inject",
  name: "inject_demo",
  ownerColumn: null,
  position: { x: 0, y: 0 },
  columns: [
    { id: "c_pk", name: "id", type: "INTEGER", primaryKey: true, autoIncrement: true, notNull: false, unique: false, default: null, foreignKey: null, validation: {}, transform: "none", hash: "none", hidden: false },
    { id: "c_body", name: "body", type: "TEXT", primaryKey: false, autoIncrement: false, notNull: false, unique: false, default: injectedDefault, foreignKey: null, validation: {}, transform: "none", hash: "none", hidden: false },
  ],
} as never);
check("generated DDL cannot inject a second statement", !injectDdl.includes("'x'); DROP"), injectDdl);

const counts = execOne("SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM courses) AS courses, (SELECT COUNT(*) FROM orders) AS orders");
const bundle = generateExportBundle({
  tables: meta.tables,
  routes: meta.routes,
  policies: meta.policies,
  activeActor: root,
  token: rootToken,
  baseUrl: "http://localhost:3000",
});

check("export sqlite DDL", bundle.sqlite.includes("CREATE TABLE") && bundle.sqlite.includes("REFERENCES"));
check("export postgres DDL", bundle.postgres.includes("CREATE TABLE") && !bundle.postgres.includes("AUTOINCREMENT"));
const openapi = JSON.parse(bundle.openapi) as { openapi?: string; paths?: Record<string, unknown> };
check("export openapi 3.1", openapi.openapi === "3.1.0" && Boolean(openapi.paths && Object.keys(openapi.paths).length > 0), openapi.openapi);
check("export curl", bundle.curl.includes("curl -X") && bundle.curl.includes("/mock-api"));
check("export fetch", bundle.fetch.includes("/mock-api") && bundle.fetch.includes("Bearer"));
check("export middleware", bundle.middleware.includes("OWN_ONLY") || bundle.middleware.includes("authorize"));

// Round-trip: the exported SQLite DDL must create a usable, FK-enforced database.
const fresh = new sqlite3.oo1.DB(":memory:");
fresh.exec("PRAGMA foreign_keys = ON;");
fresh.exec(bundle.sqlite);
const freshTables = fresh.selectObjects("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
check(
  "DDL round-trips all tables",
  freshTables.length === meta.tables.length,
  { expected: meta.tables.length, got: freshTables.length },
);
fresh.exec("INSERT INTO users (email, password_hash, role, created_at) VALUES ('x@y.dev', 'pbkdf2$x', 'user', datetime('now'))");
const fkRejected = (() => {
  try {
    fresh.exec("INSERT INTO courses (owner_id, title, price, status) VALUES (999, 'Bad', 0, 'draft')");
    return false;
  } catch {
    return true;
  }
})();
check("DDL enforces foreign keys", fkRejected);
fresh.close();

console.log("COUNTS", counts.rows[0]);

console.log(failures === 0 ? "ALL ENGINE CHECKS PASSED" : `${failures} ENGINE CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
