import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb } from "./helpers/db";

let db: PGlite;

describe("operational health probe", () => {
  beforeAll(async () => {
    db = await createTestDb();
  }, 60_000);

  afterAll(async () => {
    await db.close();
  });

  it("is callable by anon and returns only a boolean", async () => {
    await db.exec("reset role");
    await db.exec("set role anon");
    try {
      const result = await db.query<{ health_check: boolean }>(
        "select public.health_check()",
      );
      expect(result.rows).toEqual([{ health_check: true }]);
    } finally {
      await db.exec("reset role");
    }
  });

  it("still denies anon access to tenant tables", async () => {
    await db.exec("reset role");
    await db.exec("set role anon");
    try {
      await expect(
        db.query("select id from public.organizations"),
      ).rejects.toThrow(/permission denied/i);
    } finally {
      await db.exec("reset role");
    }
  });
});
