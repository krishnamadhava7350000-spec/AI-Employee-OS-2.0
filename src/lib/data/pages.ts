export const PAGE_SIZE = 50;

export function pageNumber(value: unknown) {
  const n = typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 && n <= 1_000_000 ? n : 1;
}

// Directory views request a single page. Existing selectors need the full
// inventory to preserve previously selected IDs when a manager edits a form.
export async function readInventory<T>(
  load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>,
  failure: (error: unknown) => Error,
  page?: number,
) {
  const start = page ? (page - 1) * PAGE_SIZE : 0;
  const rows: T[] = [];
  let total = 0;
  do {
    const from = start + rows.length;
    const { data, count, error } = await load(from, page ? start + PAGE_SIZE - 1 : from + 249);
    if (error) throw failure(error);
    if (count === null) throw failure(new Error("No inventory count returned"));
    total = count;
    if (!data?.length) break;
    rows.push(...data);
  } while (start + rows.length < total && (!page || rows.length < PAGE_SIZE));
  return { rows, total };
}
