import {
  buildDefaultPolicies,
  policyKey,
} from "@/lib/engine/rbac-evaluator";
import type {
  Actor,
  ApiRoute,
  ColumnSchema,
  ColumnValidation,
  ForeignKeyRef,
  HashKind,
  TableSchema,
  TransformKind,
  WorkspaceMeta,
} from "@/types/studio";
import { pbkdf2Hash } from "@/lib/crypto/hash-engine";
import { STARTER_MINIAPP_HTML } from "@/lib/miniapp/template";
import { buildDatabaseDDL } from "@/lib/db/schema-compiler";
import { quoteIdent } from "@/lib/utils";

interface ColumnInit {
  id: string;
  name: string;
  type: ColumnSchema["type"];
  primaryKey?: boolean;
  autoIncrement?: boolean;
  notNull?: boolean;
  unique?: boolean;
  default?: string | null;
  foreignKey?: ForeignKeyRef | null;
  validation?: ColumnValidation;
  transform?: TransformKind;
  hash?: HashKind;
  hidden?: boolean;
}

function column(init: ColumnInit): ColumnSchema {
  return {
    id: init.id,
    name: init.name,
    type: init.type,
    primaryKey: init.primaryKey ?? false,
    autoIncrement: init.autoIncrement ?? false,
    notNull: init.notNull ?? false,
    unique: init.unique ?? false,
    default: init.default ?? null,
    foreignKey: init.foreignKey ?? null,
    validation: init.validation ?? {},
    transform: init.transform ?? "none",
    hash: init.hash ?? "none",
    hidden: init.hidden ?? false,
  };
}

function idColumn(table: string): ColumnSchema {
  return column({
    id: `${table}_id`,
    name: "id",
    type: "INTEGER",
    primaryKey: true,
    autoIncrement: true,
    notNull: true,
  });
}

export function starterTables(): TableSchema[] {
  return [
    {
      id: "tbl_users",
      name: "users",
      position: { x: 80, y: 60 },
      ownerColumn: "id",
      columns: [
        idColumn("users"),
        column({
          id: "users_email",
          name: "email",
          type: "TEXT",
          notNull: true,
          unique: true,
          validation: { required: true, email: true },
          transform: "trim",
        }),
        column({
          id: "users_password_hash",
          name: "password_hash",
          type: "TEXT",
          notNull: true,
          validation: { required: true, minLength: 8 },
          hash: "pbkdf2",
          hidden: true,
        }),
        column({
          id: "users_role",
          name: "role",
          type: "TEXT",
          notNull: true,
          default: "user",
          validation: { enumValues: ["user", "moderator", "admin"] },
        }),
        column({
          id: "users_created_at",
          name: "created_at",
          type: "DATETIME",
          notNull: true,
          transform: "now",
        }),
      ],
    },
    {
      id: "tbl_courses",
      name: "courses",
      position: { x: 440, y: 60 },
      ownerColumn: "owner_id",
      columns: [
        idColumn("courses"),
        column({
          id: "courses_owner_id",
          name: "owner_id",
          type: "INTEGER",
          notNull: true,
          foreignKey: { table: "users", column: "id", onDelete: "CASCADE" },
        }),
        column({
          id: "courses_title",
          name: "title",
          type: "TEXT",
          notNull: true,
          validation: { required: true, minLength: 3 },
          transform: "trim",
        }),
        column({
          id: "courses_price",
          name: "price",
          type: "REAL",
          notNull: true,
          default: "0",
          validation: { min: 0 },
        }),
        column({
          id: "courses_status",
          name: "status",
          type: "TEXT",
          notNull: true,
          default: "draft",
          validation: { enumValues: ["draft", "published", "archived"] },
        }),
      ],
    },
    {
      id: "tbl_lessons",
      name: "lessons",
      position: { x: 800, y: 60 },
      ownerColumn: null,
      columns: [
        idColumn("lessons"),
        column({
          id: "lessons_course_id",
          name: "course_id",
          type: "INTEGER",
          notNull: true,
          foreignKey: { table: "courses", column: "id", onDelete: "CASCADE" },
        }),
        column({
          id: "lessons_title",
          name: "title",
          type: "TEXT",
          notNull: true,
          validation: { required: true, minLength: 2 },
          transform: "trim",
        }),
        column({
          id: "lessons_duration_min",
          name: "duration_min",
          type: "INTEGER",
          notNull: true,
          default: "10",
          validation: { min: 1 },
        }),
      ],
    },
    {
      id: "tbl_orders",
      name: "orders",
      position: { x: 440, y: 400 },
      ownerColumn: "buyer_id",
      columns: [
        idColumn("orders"),
        column({
          id: "orders_buyer_id",
          name: "buyer_id",
          type: "INTEGER",
          notNull: true,
          foreignKey: { table: "users", column: "id", onDelete: "RESTRICT" },
        }),
        column({
          id: "orders_status",
          name: "status",
          type: "TEXT",
          notNull: true,
          default: "pending",
          validation: { enumValues: ["pending", "paid", "cancelled"] },
        }),
        column({
          id: "orders_total",
          name: "total",
          type: "REAL",
          notNull: true,
          default: "0",
          validation: { min: 0 },
        }),
      ],
    },
    {
      id: "tbl_order_items",
      name: "order_items",
      position: { x: 800, y: 400 },
      ownerColumn: null,
      columns: [
        idColumn("order_items"),
        column({
          id: "order_items_order_id",
          name: "order_id",
          type: "INTEGER",
          notNull: true,
          foreignKey: { table: "orders", column: "id", onDelete: "RESTRICT" },
        }),
        column({
          id: "order_items_course_id",
          name: "course_id",
          type: "INTEGER",
          foreignKey: { table: "courses", column: "id", onDelete: "SET NULL" },
        }),
        column({
          id: "order_items_unit_price",
          name: "unit_price",
          type: "REAL",
          notNull: true,
          validation: { min: 0 },
        }),
      ],
    },
    {
      // Capability gallery: one table exercising every column type, transform,
      // hash kind, validation rule, and both FK delete actions. Try creating a
      // row via POST /showcase or Data → Add row to see them all fire at once.
      id: "tbl_showcase",
      name: "showcase",
      position: { x: 80, y: 740 },
      ownerColumn: "owner_id",
      columns: [
        idColumn("showcase"),
        column({
          id: "showcase_uuid_code",
          name: "uuid_code",
          type: "TEXT",
          unique: true,
          transform: "uuid",
        }),
        column({
          id: "showcase_owner_id",
          name: "owner_id",
          type: "INTEGER",
          notNull: true,
          foreignKey: { table: "users", column: "id", onDelete: "CASCADE" },
        }),
        column({
          id: "showcase_title",
          name: "title",
          type: "TEXT",
          notNull: true,
          validation: { required: true, minLength: 3, maxLength: 60 },
          transform: "trim",
        }),
        column({
          id: "showcase_slug",
          name: "slug",
          type: "TEXT",
          notNull: true,
          unique: true,
          validation: { required: true, regex: "^[a-z0-9]+(?:-[a-z0-9]+)*$" },
          transform: "slugify",
        }),
        column({
          id: "showcase_email",
          name: "email",
          type: "TEXT",
          unique: true,
          validation: { email: true },
          transform: "lowercase",
        }),
        column({
          id: "showcase_website",
          name: "website",
          type: "TEXT",
          validation: { url: true },
        }),
        column({
          id: "showcase_phone",
          name: "phone",
          type: "TEXT",
          validation: { regex: "^\\+?[0-9][0-9 ()-]{6,}$" },
        }),
        column({
          id: "showcase_price",
          name: "price",
          type: "REAL",
          notNull: true,
          default: "0",
          validation: { min: 0, max: 100000 },
        }),
        column({
          id: "showcase_stock",
          name: "stock",
          type: "INTEGER",
          notNull: true,
          default: "0",
          validation: { min: 0 },
        }),
        column({
          id: "showcase_rating",
          name: "rating",
          type: "REAL",
          validation: { min: 0, max: 5 },
        }),
        column({
          id: "showcase_is_active",
          name: "is_active",
          type: "BOOLEAN",
          notNull: true,
          default: "1",
        }),
        column({
          id: "showcase_status",
          name: "status",
          type: "TEXT",
          notNull: true,
          default: "draft",
          validation: { enumValues: ["draft", "published", "archived"] },
        }),
        column({
          id: "showcase_category_id",
          name: "category_id",
          type: "INTEGER",
          foreignKey: { table: "courses", column: "id", onDelete: "SET NULL" },
        }),
        column({
          id: "showcase_metadata",
          name: "metadata",
          type: "JSON",
        }),
        column({
          id: "showcase_code",
          name: "code",
          type: "TEXT",
          validation: { maxLength: 12 },
          transform: "uppercase",
        }),
        column({
          id: "showcase_created_at",
          name: "created_at",
          type: "DATETIME",
          notNull: true,
          transform: "now",
        }),
        column({
          id: "showcase_access_token",
          name: "access_token",
          type: "TEXT",
          notNull: true,
          validation: { required: true, minLength: 8 },
          hash: "sha256",
          hidden: true,
        }),
        column({
          id: "showcase_api_secret",
          name: "api_secret",
          type: "TEXT",
          notNull: true,
          validation: { required: true, minLength: 8 },
          hash: "sha512",
          hidden: true,
        }),
        column({
          id: "showcase_password_hash",
          name: "password_hash",
          type: "TEXT",
          notNull: true,
          validation: { required: true, minLength: 8 },
          hash: "pbkdf2",
          hidden: true,
        }),
      ],
    },
  ];
}

export function starterRoutes(tables: TableSchema[]): ApiRoute[] {
  const routes: ApiRoute[] = [];
  for (const table of tables) {
    const base = table.name;
    const common = {
      table: base,
      parentTable: null,
      parentForeignKey: null,
      hiddenFields: [] as string[],
      latencyMs: 45,
      fault: "none" as const,
      enabled: true,
    };
    routes.push(
      { ...common, id: `${base}_list`, method: "GET", path: `/${base}`, kind: "list" },
      { ...common, id: `${base}_find`, method: "GET", path: `/${base}/:id`, kind: "find" },
      { ...common, id: `${base}_create`, method: "POST", path: `/${base}`, kind: "create" },
      { ...common, id: `${base}_replace`, method: "PUT", path: `/${base}/:id`, kind: "replace" },
      { ...common, id: `${base}_patch`, method: "PATCH", path: `/${base}/:id`, kind: "patch" },
      { ...common, id: `${base}_delete`, method: "DELETE", path: `/${base}/:id`, kind: "delete" },
    );
  }

  routes.push(
    {
      id: "courses_lessons_nested",
      method: "GET",
      path: "/courses/:id/lessons",
      table: "lessons",
      kind: "nested-list",
      parentTable: "courses",
      parentForeignKey: "course_id",
      hiddenFields: [],
      latencyMs: 45,
      fault: "none",
      enabled: true,
    },
    {
      id: "orders_items_nested",
      method: "GET",
      path: "/orders/:id/order_items",
      table: "order_items",
      kind: "nested-list",
      parentTable: "orders",
      parentForeignKey: "order_id",
      hiddenFields: [],
      latencyMs: 45,
      fault: "none",
      enabled: true,
    },
    {
      id: "users_courses_nested",
      method: "GET",
      path: "/users/:id/courses",
      table: "courses",
      kind: "nested-list",
      parentTable: "users",
      parentForeignKey: "owner_id",
      hiddenFields: [],
      latencyMs: 45,
      fault: "none",
      enabled: true,
    },
    {
      id: "users_orders_nested",
      method: "GET",
      path: "/users/:id/orders",
      table: "orders",
      kind: "nested-list",
      parentTable: "users",
      parentForeignKey: "buyer_id",
      hiddenFields: [],
      latencyMs: 45,
      fault: "none",
      enabled: true,
    },
  );

  return routes;
}

export function starterActors(): Actor[] {
  return [
    {
      id: "actor_guest",
      name: "Anonymous",
      userId: 0,
      role: "guest",
      email: "guest@coursehub.dev",
      description: "No token. Read-only public courses.",
      builtIn: true,
    },
    {
      id: "actor_bypass",
      name: "Full Access",
      userId: 0,
      role: "bypass",
      email: "bypass@backend-studio.local",
      description:
        "Bypass mode: no token, no role checks, no ownership scoping. Unrestricted API and data access to every table.",
      builtIn: true,
    },
    {
      id: "actor_alice",
      name: "Alice",
      userId: 1,
      role: "user",
      email: "alice@coursehub.dev",
      description: "Owns courses 1 and 3; can be blocked by IDOR on Bob's rows.",
      builtIn: true,
    },
    {
      id: "actor_bob",
      name: "Bob",
      userId: 2,
      role: "user",
      email: "bob@coursehub.dev",
      description: "Owns course 2 and orders 1 and 3.",
      builtIn: true,
    },
    {
      id: "actor_mira",
      name: "Mira",
      userId: 3,
      role: "moderator",
      email: "mira@coursehub.dev",
      description: "Can moderate any course; cannot delete users.",
      builtIn: true,
    },
    {
      id: "actor_root",
      name: "Root",
      userId: 4,
      role: "admin",
      email: "root@coursehub.dev",
      description: "Full access across every table and action.",
      builtIn: true,
    },
  ];
}

export function starterMeta(tables: TableSchema[], now = new Date().toISOString()): WorkspaceMeta {
  const routes = starterRoutes(tables);
  const policies = buildDefaultPolicies(tables);
  // Make the ownership demo explicit in code as well as in the matrix defaults.
  policies[policyKey("user", "courses", "update")] = "OWN_ONLY";
  policies[policyKey("user", "courses", "delete")] = "OWN_ONLY";
  policies[policyKey("user", "orders", "update")] = "OWN_ONLY";
  policies[policyKey("user", "orders", "delete")] = "OWN_ONLY";
  // Showcase gallery: readable by everyone, mutable only by its owner.
  policies[policyKey("guest", "showcase", "read")] = "ALLOW_ALL";
  policies[policyKey("user", "showcase", "read")] = "ALLOW_ALL";
  policies[policyKey("user", "showcase", "create")] = "ALLOW_ALL";
  policies[policyKey("user", "showcase", "update")] = "OWN_ONLY";
  policies[policyKey("user", "showcase", "delete")] = "OWN_ONLY";
  return {
    version: 1,
    tables,
    routes,
    policies,
    actors: starterActors(),
    activeActorId: "actor_bypass",
    tokenMode: "valid",
    authSettings: {
      jwtSecret: "backend-studio-demo-secret-v1",
      accessTtlSec: 900,
      refreshTtlSec: 604800,
      lockoutThreshold: 5,
      lockoutMinutes: 15,
    },
    scenarios: [
      {
        id: "scn_auth_course_flow",
        name: "Auth + create + read back",
        stopOnFailure: true,
        steps: [
          {
            id: "step_scn_login",
            name: "Login as alice",
            method: "POST",
            path: "/auth/login",
            body: JSON.stringify({ email: "alice@coursehub.dev", password: "alice12345" }, null, 2),
            auth: "none",
            tokenVar: "",
            assertions: [{ id: "a_login_200", type: "status", path: "", op: "eq", expected: "200" }],
            extractions: [{ id: "e_token", varName: "token", source: "body", path: "accessToken" }],
          },
          {
            id: "step_scn_create",
            name: "Create a course",
            method: "POST",
            path: "/courses",
            body: JSON.stringify(
              { title: "Scenario-created course", price: 42, status: "draft", owner_id: 1 },
              null,
              2,
            ),
            auth: "variable",
            tokenVar: "token",
            assertions: [{ id: "a_create_201", type: "status", path: "", op: "eq", expected: "201" }],
            extractions: [{ id: "e_course", varName: "courseId", source: "body", path: "data.id" }],
          },
          {
            id: "step_scn_read",
            name: "Read it back",
            method: "GET",
            path: "/courses/{{courseId}}",
            body: "",
            auth: "variable",
            tokenVar: "token",
            assertions: [
              { id: "a_read_200", type: "status", path: "", op: "eq", expected: "200" },
              { id: "a_title", type: "field", path: "data.title", op: "eq", expected: "Scenario-created course" },
            ],
            extractions: [],
          },
        ],
      },
    ],
    variables: {},
    miniApps: [
      {
        id: "miniapp_shop_demo",
        name: "Shop demo",
        html: STARTER_MINIAPP_HTML,
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

interface SeedContext {
  exec: (sql: string, bind?: unknown[]) => Promise<unknown>;
  execScript: (sql: string) => Promise<unknown>;
}

/**
 * Demo rows for the showcase gallery. Also used by the workspace migration
 * that adds the showcase table to workspaces saved before it existed.
 * Hash columns are pre-hashed for the seed; rows created through the API or
 * the manual Add-row form get hashed by the validator from plain input.
 */
export async function seedShowcaseRows(context: SeedContext): Promise<void> {
  const [showcasePasswordA, showcasePasswordB] = await Promise.all([
    pbkdf2Hash("showcase123"),
    pbkdf2Hash("showcase456"),
  ]);
  const rows: unknown[][] = [
    [
      1, "11111111-2222-4333-8444-555555555555", 1, "Showcase starter kit", "showcase-starter-kit",
      "demos@coursehub.dev", "https://coursehub.dev/showcase", "+66 81-234-5678", 129.5, 12, 4.8, 1,
      "published", 1, '{"tags":["demo","sqlite"],"featured":true}', "SHOW-001", "2026-02-01T10:00:00.000Z",
      "sha256$9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "sha512$ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423b1f9f3a3",
      showcasePasswordA,
    ],
    [
      2, "22222222-3333-4444-8555-666666666666", 2, "Draft playground row", "draft-playground-row",
      "playground@coursehub.dev", null, null, 0, 0, null, 0,
      "draft", null, '{"tags":["wip"],"notes":null}', "SHOW-002", "2026-02-03T11:30:00.000Z",
      "sha256$2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
      "sha512$cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e",
      showcasePasswordB,
    ],
    [
      3, "33333333-4444-4555-8666-777777777777", 1, "Archived legacy entry", "archived-legacy-entry",
      "legacy@coursehub.dev", "https://example.com/legacy", "+1 (555) 010-2030", 49, 3, 5, 0,
      "archived", 4, '{"tags":["legacy"]}', "SHOW-003", "2025-11-20T09:15:00.000Z",
      "sha256$e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "sha512$aa317b20ef6e9b1a5d7ea5b1a5d7ea5b1a5d7ea5b1a5d7ea5b1a5d7ea5b1a5d7ea5b1a5d7ea5b1a5d7ea5b1a5d7ea5b1a5d7ea",
      showcasePasswordA,
    ],
    [
      4, "44444444-5555-4666-8777-888888888888", 3, "Moderator review pick", "moderator-review-pick",
      "review@coursehub.dev", "https://coursehub.dev/review", null, 79.99, 40, 3.5, 1,
      "published", 2, '{"tags":["review"],"featured":false}', "SHOW-004", "2026-02-10T16:45:00.000Z",
      "sha256$ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
      "sha512$1f40f2f76dd473edb295a797d6dacdd4a9782c2f74d69532fa6b8614620d4e26d0cd97bd4fa26a8defda37a40d3804b47937a4a35c9aecd56c5b53ee0b34b9e0a2e7f14d55c0f5b3",
      showcasePasswordB,
    ],
  ];
  // Bind demo rows to whatever users/courses actually exist right now so a
  // migration into a trimmed-down workspace can never trip foreign keys.
  async function existingIds(table: string): Promise<number[]> {
    try {
      const result = (await context.exec(`SELECT id FROM ${quoteIdent(table)} ORDER BY id`)) as {
        rows?: Record<string, unknown>[];
      };
      return (result.rows ?? []).map((row) => Number(row.id)).filter((value) => Number.isFinite(value));
    } catch {
      return [];
    }
  }
  const userIds = await existingIds("users");
  if (userIds.length === 0) return;
  const courseIds = await existingIds("courses");
  const resolvedRows = rows.map((row) => {
    const copy = [...row];
    const owner = Number(copy[2]);
    copy[2] = userIds.includes(owner) ? owner : userIds[0];
    const category = copy[13] === null ? null : Number(copy[13]);
    copy[13] = category !== null && courseIds.includes(category) ? category : null;
    return copy;
  });
  for (const row of resolvedRows) {
    await context.exec(
      `INSERT INTO ${quoteIdent("showcase")} (id, uuid_code, owner_id, title, slug, email, website, phone, price, stock, rating, is_active, status, category_id, metadata, code, created_at, access_token, api_secret, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row,
    );
  }
}

export async function seedStarterWorkspace(context: SeedContext): Promise<WorkspaceMeta> {
  const tables = starterTables();
  await context.execScript(buildDatabaseDDL(tables, "sqlite"));

  const passwords = await Promise.all([
    pbkdf2Hash("alice12345"),
    pbkdf2Hash("bob12345"),
    pbkdf2Hash("mira12345"),
    pbkdf2Hash("root12345"),
  ]);

  const users: unknown[][] = [
    [1, "alice@coursehub.dev", passwords[0], "user", "2026-01-10T09:15:00.000Z"],
    [2, "bob@coursehub.dev", passwords[1], "user", "2026-01-11T14:20:00.000Z"],
    [3, "mira@coursehub.dev", passwords[2], "moderator", "2026-01-12T08:05:00.000Z"],
    [4, "root@coursehub.dev", passwords[3], "admin", "2026-01-12T08:30:00.000Z"],
  ];
  for (const user of users) {
    await context.exec(
      `INSERT INTO ${quoteIdent("users")} (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)`,
      user,
    );
  }

  const courses: unknown[][] = [
    [1, 1, "Design Systems with React", 79, "published"],
    [2, 2, "SQLite in the Browser", 49.5, "published"],
    [3, 1, "Advanced TypeScript Patterns", 0, "draft"],
    [4, 3, "Calm API Security", 59, "published"],
  ];
  for (const course of courses) {
    await context.exec(
      `INSERT INTO ${quoteIdent("courses")} (id, owner_id, title, price, status) VALUES (?, ?, ?, ?, ?)`,
      course,
    );
  }

  const lessons: unknown[][] = [
    [1, 1, "Tokens, spacing, and rhythm", 18],
    [2, 1, "Composing primitives", 24],
    [3, 1, "Accessible color systems", 21],
    [4, 1, "Motion with restraint", 16],
    [5, 1, "Shipping the system", 27],
    [6, 2, "WASM boot sequence", 32],
    [7, 2, "Persisting binary snapshots", 28],
    [8, 3, "Type-level state machines", 35],
  ];
  for (const lesson of lessons) {
    await context.exec(
      `INSERT INTO ${quoteIdent("lessons")} (id, course_id, title, duration_min) VALUES (?, ?, ?, ?)`,
      lesson,
    );
  }

  const orders: unknown[][] = [
    [1, 2, "paid", 128.5],
    [2, 1, "paid", 49.5],
    [3, 2, "pending", 0],
  ];
  for (const order of orders) {
    await context.exec(
      `INSERT INTO ${quoteIdent("orders")} (id, buyer_id, status, total) VALUES (?, ?, ?, ?)`,
      order,
    );
  }

  const orderItems: unknown[][] = [
    [1, 1, 1, 79],
    [2, 1, 2, 49.5],
    [3, 2, 2, 49.5],
  ];
  for (const item of orderItems) {
    await context.exec(
      `INSERT INTO ${quoteIdent("order_items")} (id, order_id, course_id, unit_price) VALUES (?, ?, ?, ?)`,
      item,
    );
  }

  await seedShowcaseRows(context);

  return starterMeta(tables);
}
