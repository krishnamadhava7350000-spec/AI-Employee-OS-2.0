import { expect, it } from "vitest";
import { readInventory, pageNumber } from "@/lib/data/pages";
import { callCsv } from "@/lib/call-report";

it("reads every inventory item once even when the server caps at 37 records", async () => {
  const items = Array.from({length: 1109}, (_, id) => id);
  const get = async (from: number, to: number) => ({
    data: items.slice(from, Math.min(from + 37, to + 1)), error: null, count: items.length,
  });
  const failure = () => new Error("query failed");
  expect((await readInventory(get, failure)).rows).toEqual(items);
  const pages = await Promise.all(Array.from({ length: 23 }, (_, i) => readInventory(get, failure, i + 1)));
  expect(pages.flatMap((p) => p.rows)).toEqual(items);
  expect(pageNumber("-1")).toBe(1);
  expect(pageNumber("21")).toBe(21);
});

it("keeps displayed call IDs and values and neutralizes spreadsheet formula fields", () => {
  const csv = callCsv([{ id: "c1", employee: '   =bad,"x"\nTelugu', direction: "outbound",
    status: "failed", event: "2026-12-13T00:00:00.000Z", seconds: 0, hangup: "uncertain" }]);
  expect(csv.trim().split("\r\n")).toHaveLength(2);
  expect(csv).toContain(`"c1","'   =bad,""x"" Telugu","outbound","failed","2026-12-13T00:00:00.000Z","0","uncertain"`);
});
