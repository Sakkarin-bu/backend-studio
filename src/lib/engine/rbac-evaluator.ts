import type {
  Actor,
  PolicyAction,
  PolicyEffect,
  PolicyMap,
  TableSchema,
} from "@/types/studio";

export const POLICY_ACTIONS: PolicyAction[] = ["create", "read", "update", "delete"];

export const POLICY_EFFECTS: PolicyEffect[] = ["DENY", "ALLOW_ALL", "OWN_ONLY"];

/**
 * The built-in "Full Access" actor. Unlike admin it is not a role in the
 * policy matrix at all: it needs no token, has no role checks, and is
 * ALLOW_ALL on every table and action — including ownership-scoped rows.
 * It only exists as local studio state (see ExecutorContext.activeActor);
 * the request executor short-circuits identity resolution for it.
 */
export const BYPASS_ROLE = "bypass";

export function isBypassActor(actor: Actor | null | undefined): boolean {
  return Boolean(actor && actor.role === BYPASS_ROLE);
}

export function policyKey(role: string, table: string, action: PolicyAction): string {
  return `${role}::${table}::${action}`;
}

export function getPolicy(
  policies: PolicyMap,
  role: string,
  table: string,
  action: PolicyAction,
): PolicyEffect {
  if (role === BYPASS_ROLE) return "ALLOW_ALL";
  return policies[policyKey(role, table, action)] ?? "DENY";
}

export function isOwner(
  record: Record<string, unknown> | null | undefined,
  ownerColumn: string | null,
  actor: Actor,
): boolean {
  if (!record || !ownerColumn) return false;
  const value = record[ownerColumn];
  if (value === null || value === undefined) return false;
  return String(value) === String(actor.userId);
}

export interface AuthorizationInput {
  effect: PolicyEffect;
  action: PolicyAction;
  ownerColumn: string | null;
  actor: Actor;
  record?: Record<string, unknown> | null;
  isAuthenticated: boolean;
}

export interface AuthorizationResult {
  allowed: boolean;
  scope: "all" | "own" | "none";
  reason: string;
  status: 200 | 401 | 403;
}

export function authorize(input: AuthorizationInput): AuthorizationResult {
  const { effect, action, ownerColumn, actor, record, isAuthenticated } = input;

  if (isBypassActor(actor)) {
    return {
      allowed: true,
      scope: "all",
      status: 200,
      reason: `Bypass actor may ${action} any row on any table — no token or role required.`,
    };
  }

  if (effect === "DENY") {
    if (!isAuthenticated && actor.role === "guest") {
      return {
        allowed: false,
        scope: "none",
        status: 401,
        reason: "A Bearer token is required for this operation.",
      };
    }
    return {
      allowed: false,
      scope: "none",
      status: 403,
      reason: `Role "${actor.role}" is denied ${action} on this resource.`,
    };
  }

  if (effect === "ALLOW_ALL") {
    return {
      allowed: true,
      scope: "all",
      status: 200,
      reason: `Role "${actor.role}" may ${action} any row.`,
    };
  }

  // OWN_ONLY
  if (!ownerColumn) {
    return {
      allowed: false,
      scope: "none",
      status: 403,
      reason: "OWN_ONLY is configured but this table has no ownership column.",
    };
  }
  if (!isAuthenticated) {
    return {
      allowed: false,
      scope: "none",
      status: 401,
      reason: "Ownership checks require an authenticated actor.",
    };
  }

  if (action === "read" && !record) {
    return {
      allowed: true,
      scope: "own",
      status: 200,
      reason: `Results will be scoped to ${ownerColumn} = ${actor.userId}.`,
    };
  }

  if (!record) {
    return {
      allowed: true,
      scope: "own",
      status: 200,
      reason: `Ownership will be enforced on ${ownerColumn}.`,
    };
  }

  if (!isOwner(record, ownerColumn, actor)) {
    return {
      allowed: false,
      scope: "none",
      status: 403,
      reason: `IDOR blocked: ${ownerColumn}=${String(
        record[ownerColumn],
      )} does not belong to actor ${actor.name} (id ${actor.userId}).`,
    };
  }

  return {
    allowed: true,
    scope: "own",
    status: 200,
    reason: `Actor owns this row via ${ownerColumn}=${actor.userId}.`,
  };
}

function ownerColumnFor(table: TableSchema): string | null {
  if (table.ownerColumn) return table.ownerColumn;
  if (table.name === "users") return "id";
  if (table.name === "courses") return "owner_id";
  if (table.name === "orders") return "buyer_id";
  return null;
}

export function buildDefaultPolicies(tables: TableSchema[]): PolicyMap {
  const policies: PolicyMap = {};
  const roles = ["admin", "moderator", "user", "guest"];

  for (const table of tables) {
    const owner = ownerColumnFor(table);
    for (const role of roles) {
      for (const action of POLICY_ACTIONS) {
        let effect: PolicyEffect = "DENY";

        if (role === "admin") effect = "ALLOW_ALL";
        else if (role === "moderator") {
          effect = "ALLOW_ALL";
          if (table.name === "users" && action === "delete") effect = "DENY";
          if (table.name === "users" && action === "update") effect = "OWN_ONLY";
        } else if (role === "user") {
          if (table.name === "users") {
            effect = action === "read" || action === "update" ? "OWN_ONLY" : "DENY";
          } else if (table.name === "courses") {
            effect = action === "read" || action === "create" ? "ALLOW_ALL" : owner ? "OWN_ONLY" : "DENY";
          } else if (table.name === "orders") {
            effect = action === "read" || action === "create" ? "ALLOW_ALL" : owner ? "OWN_ONLY" : "DENY";
          } else if (table.name === "lessons" || table.name === "order_items") {
            effect = "ALLOW_ALL";
          }
        } else if (role === "guest") {
          if (table.name === "courses" || table.name === "lessons") {
            effect = action === "read" ? "ALLOW_ALL" : "DENY";
          } else if (table.name === "users" && action === "create") {
            effect = "ALLOW_ALL";
          }
        }

        policies[policyKey(role, table.name, action)] = effect;
      }
    }
  }

  return policies;
}

export function mergePolicies(defaults: PolicyMap, saved: PolicyMap | undefined): PolicyMap {
  return { ...defaults, ...(saved ?? {}) };
}

export function rolesFromActors(actors: Actor[]): string[] {
  const roles = new Set<string>(["guest"]);
  for (const actor of actors) {
    // Bypass is deliberately not a matrix role: it never reads the policy map.
    if (actor.role !== BYPASS_ROLE) roles.add(actor.role);
  }
  return Array.from(roles);
}

export type { PolicyAction, PolicyEffect };
