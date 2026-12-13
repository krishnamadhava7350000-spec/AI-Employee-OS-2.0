export const MAX_JSON_BYTES = 16 * 1024;

export async function readBoundedJson(request: Request): Promise<{ status: number } | { payload: unknown }> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return { status: 415 };
  }

  const reader = request.body?.getReader();
  if (!reader) return { status: 400 };
  let total = 0;
  const chunks: Uint8Array[] = [];
  let payload: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_JSON_BYTES) {
        await reader.cancel();
        return { status: 413 };
      }
      chunks.push(value);
    }
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return { status: 400 };
  } finally {
    reader.releaseLock();
  }
  return { payload };
}
