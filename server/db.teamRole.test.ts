import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import fs from "node:fs";

const query = vi.hoisted(() => ({
  values: vi.fn(),
  conflict: vi.fn(),
  insertDirect: vi.fn(),
  returning: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
}));

vi.mock("postgres", () => ({ default: () => ({}) }));
vi.mock("drizzle-orm/postgres-js", () => ({
  drizzle: () => ({
    insert: () => ({
      values: (value: any) => {
        query.values(value);
        const chain: any = {
          onConflictDoUpdate: (arg: any) => {
            query.conflict(arg);
            return Promise.resolve([]);
          },
          onConflictDoNothing: (arg: any) => {
            query.conflict(arg);
            return {
              returning: (sel: any) => {
                query.returning(sel);
                return Promise.resolve(query.insertDirect(value));
              },
            };
          },
          returning: (sel: any) => {
            query.returning(sel);
            return Promise.resolve(query.insertDirect(value));
          },
          then: (resolve: any, reject: any) => Promise.resolve(query.insertDirect(value)).then(resolve, reject),
        };
        return chain;
      },
    }),
    update: () => ({
      set: (value: any) => {
        query.set(value);
        return {
          where: (condition: any) => ({
            returning: (sel: any) => {
              query.where(condition);
              query.returning(sel);
              return Promise.resolve(query.whereResult ?? [{ id: 1 }]);
            },
          }),
        };
      },
    }),
  }),
}));

let db: typeof import("./db");
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/nalia_test");
  vi.stubEnv("OWNER_OPEN_ID", "site-owner");
  query.whereResult = [{ id: 1 }];
  query.insertDirect.mockResolvedValue([{ id: 1 }]);
  db = await import("./db");
});
afterEach(() => vi.unstubAllEnvs());

describe("nullable team role persistence (postgres)", () => {
  it.each([undefined, null, "member", "admin", "owner"])("upsert role %s obeys undefined-preserve/null-clear", async teamRole => {
    await db.upsertUser({ openId: "test-user", teamRole });
    const values = query.values.mock.calls[0][0];
    const update = query.conflict.mock.calls[0][0].set;
    if (teamRole === undefined) {
      expect(values).not.toHaveProperty("teamRole");
      expect(update).not.toHaveProperty("teamRole");
    } else {
      expect(values.teamRole).toBe(teamRole);
      expect(update.teamRole).toBe(teamRole);
    }
  });

  it("retains site-admin and lastSignedIn semantics independent of teamRole", async () => {
    const date = new Date("2026-01-01T00:00:00Z");
    await db.upsertUser({ openId: "site-owner", teamRole: "member", lastSignedIn: date });
    expect(query.conflict.mock.calls[0][0].set).toMatchObject({ role: "admin", teamRole: "member", lastSignedIn: date });
  });

  it("createUserIfAbsent inserts without onConflictDoUpdate, handles unique violation cleanly, and rethrows other errors", async () => {
    query.insertDirect.mockResolvedValueOnce([{ id: 1 }]);
    const created = await db.createUserIfAbsent({ openId: "site-owner", teamRole: "owner", name: "Alice" });
    expect(created).toEqual({ inserted: true });
    expect(query.conflict).toHaveBeenCalledWith({ target: expect.anything() });

    query.insertDirect.mockResolvedValueOnce([]);
    expect(await db.createUserIfAbsent({ openId: "site-owner", teamRole: "member" })).toEqual({ inserted: false });

    query.insertDirect.mockRejectedValueOnce({ code: "23505" });
    expect(await db.createUserIfAbsent({ openId: "site-owner", teamRole: "member" })).toEqual({ inserted: false });

    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    query.insertDirect.mockRejectedValueOnce({ message: "Failed query", cause: { code: "42P01" } });
    await expect(db.createUserIfAbsent({ openId: "site-owner", teamRole: "member" })).rejects.toMatchObject({ cause: { code: "42P01" } });
    log.mockRestore();
  });

  it.each([null, "admin"])("conditions a refresh on openId and observed role %s and checks returning rows", async previous => {
    const date = new Date("2026-01-01T00:00:00Z");
    query.whereResult = [{ id: 1 }];
    expect(await db.updateUserTeamRole("test-user", previous, "member", date)).toEqual({ updated: true });
    expect(query.set).toHaveBeenCalledWith({ teamRole: "member", lastSignedIn: date });
    const sql = new PgDialect().sqlToQuery(query.where.mock.calls[0][0]);
    expect(sql.sql).toContain('"users"."openId" = ');
    expect(sql.params).toContain("test-user");

    query.whereResult = [];
    expect(await db.updateUserTeamRole("test-user", previous, null, date)).toEqual({ updated: false });
  });

  it("keeps schema aligned with nullable teamRole and postgres types", async () => {
    const { users } = await import("../drizzle/schema");
    expect(users.teamRole.getSQLType()).toBe("varchar(64)");
    expect(users.teamRole.notNull).toBe(false);
    expect(users.teamRole.hasDefault).toBe(false);
    expect("teamRoleRevision" in users).toBe(false);
    const sql = fs.readFileSync(new URL("../drizzle/0000_supabase_init.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/"teamRole" varchar\(64\)/);
    expect(sql).not.toContain("teamRoleRevision");
  });
});
