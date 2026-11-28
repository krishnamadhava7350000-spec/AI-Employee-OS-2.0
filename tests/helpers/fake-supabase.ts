import { randomUUID } from "node:crypto";

/**
 * A small in-memory stand-in for the subset of the Supabase client the Brain
 * repository uses. It is not a database: it exists so the orchestration and
 * the tool lifecycle can be exercised in unit tests, including the SQL RPC
 * state transitions, without a live project.
 */

type Row = Record<string, unknown>;
type DbError = { code?: string; message: string; name?: string };
type Result = { data: unknown; error: DbError | null; count?: number | null };

type Filter = { column: string; value: unknown };

const TABLES = [
  "messages",
  "brain_actions",
  "handoffs",
  "conversations",
  "audit_events",
  "knowledge_documents",
  "knowledge_chunks",
] as const;

function nowIso(): string {
  return new Date().toISOString();
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

class FakeQuery implements PromiseLike<Result> {
  private mode: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private filters: Filter[] = [];
  private orderSpec: { column: string; ascending: boolean } | null = null;
  private limitCount: number | null = null;
  private countMode = false;
  private head = false;
  private uniqueColumns: string[] = [];

  constructor(
    private readonly client: FakeSupabase,
    private readonly table: string,
  ) {}

  select(
    _columns?: string,
    options?: { count?: "exact"; head?: boolean },
  ): this {
    this.countMode = options?.count === "exact";
    this.head = options?.head === true;
    return this;
  }

  insert(payload: Row | Row[]): this {
    this.mode = "insert";
    this.payload = payload;
    return this;
  }

  upsert(payload: Row[], options: { onConflict: string; ignoreDuplicates: true }): this {
    this.uniqueColumns = options.onConflict.split(",");
    return this.insert(payload);
  }

  update(payload: Row): this {
    this.mode = "update";
    this.payload = payload;
    return this;
  }

  delete(): this {
    this.mode = "delete";
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ column, value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orderSpec = { column, ascending: options?.ascending ?? true };
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  abortSignal(signal: AbortSignal): this {
    void signal;
    return this;
  }

  single(): Promise<Result> {
    return this.run(true);
  }

  maybeSingle(): Promise<Result> {
    return this.run(true);
  }

  then<TResult1 = Result, TResult2 = never>(
    onfulfilled?:
      | ((value: Result) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.run(false).then(onfulfilled, onrejected);
  }

  private matches(row: Row): boolean {
    return this.filters.every((filter) => row[filter.column] === filter.value);
  }

  private async run(single: boolean): Promise<Result> {
    const rows = this.client.table(this.table);

    if (this.mode === "insert") {
      const incoming = Array.isArray(this.payload)
        ? this.payload
        : [this.payload ?? {}];
      const created = incoming.flatMap((row) => {
        if (this.uniqueColumns.length && rows.some((existing) =>
          this.uniqueColumns.every((column) => existing[column] === row[column]))) return [];
        const record: Row = {
          id: randomUUID(),
          created_at: this.client.nextCreatedAt(),
          ...row,
        };
        if (this.table === "brain_actions") {
          record.fencing_token = record.fencing_token ?? 0;
        }
        rows.push(record);
        return [record];
      });
      this.client.log();
      return { data: single ? (created[0] ?? null) : created, error: null };
    }

    if (this.mode === "update") {
      const updated: Row[] = [];
      for (const row of rows) {
        if (!this.matches(row)) continue;
        Object.assign(row, this.payload ?? {}, { updated_at: nowIso() });
        updated.push({ ...row });
      }
      this.client.log();
      return { data: single ? (updated[0] ?? null) : updated, error: null };
    }

    const matched = rows.filter((row) => this.matches(row)).map((row) => ({ ...row }));

    if (this.mode === "delete") {
      this.client.replaceTable(
        this.table,
        rows.filter((row) => !this.matches(row)),
      );
      return { data: single ? (matched[0] ?? null) : matched, error: null };
    }

    if (this.countMode) {
      return { data: null, error: null, count: matched.length };
    }

    let result = matched;
    if (this.orderSpec) {
      const { column, ascending } = this.orderSpec;
      result.sort((a, b) => {
        const left = String(a[column] ?? "");
        const right = String(b[column] ?? "");
        return ascending
          ? left.localeCompare(right)
          : right.localeCompare(left);
      });
    }
    if (this.limitCount !== null) result = result.slice(0, this.limitCount);

    return {
      data: this.head ? null : single ? (result[0] ?? null) : result,
      error: null,
      count: this.countMode ? result.length : null,
    };
  }
}

export class FakeSupabase {
  private lastCreatedAt = 0;

  nextCreatedAt(): string {
    this.lastCreatedAt = Math.max(Date.now(), this.lastCreatedAt + 1);
    return new Date(this.lastCreatedAt).toISOString();
  }
  private readonly store = new Map<string, Row[]>();

  constructor() {
    for (const table of TABLES) this.store.set(table, []);
  }

  table(name: string): Row[] {
    const existing = this.store.get(name);
    if (existing) return existing;
    const created: Row[] = [];
    this.store.set(name, created);
    return created;
  }

  replaceTable(name: string, rows: Row[]): void {
    this.store.set(name, rows);
  }

  log(): void {
    // Deliberately silent; tests assert on row state instead.
  }

  from(name: string): FakeQuery {
    return new FakeQuery(this, name);
  }

  private action(id: unknown): Row | undefined {
    return this.table("brain_actions").find((row) => row.id === id);
  }

  private leaseExpired(action: Row): boolean {
    const expires = action.lease_expires_at;
    return (
      typeof expires !== "string" || new Date(expires).getTime() <= Date.now()
    );
  }

  async rpc(name: string, args: Row): Promise<Result> {
    if (name.startsWith("match_")) {
      return { data: [], error: null };
    }

    const actionId = asString(args.p_action_id);
    const action = this.action(actionId);
    const leaseOwner = asString(args.p_lease_owner);
    const fencingToken = Number(args.p_fencing_token ?? 0);

    if (name === "claim_brain_action") {
      if (
        !action ||
        action.status !== "confirmed" ||
        (action.lease_owner && !this.leaseExpired(action))
      ) {
        return { data: [], error: null };
      }
      action.status = "executing";
      action.lease_owner = leaseOwner;
      action.lease_expires_at = new Date(Date.now() + 30_000).toISOString();
      action.fencing_token = Number(action.fencing_token ?? 0) + 1;
      return { data: [{ ...action }], error: null };
    }

    if (name === "confirm_and_claim_brain_action") {
      const expires = action?.confirmation_expires_at;
      const validToken =
        action?.confirmation_token_hash === args.p_token_hash &&
        typeof expires === "string" &&
        new Date(expires).getTime() > Date.now();

      if (!action || action.status !== "proposed" || !validToken) {
        return { data: [], error: null };
      }
      action.status = "executing";
      action.confirmed_at = nowIso();
      action.lease_owner = leaseOwner;
      action.lease_expires_at = new Date(Date.now() + 30_000).toISOString();
      action.fencing_token = Number(action.fencing_token ?? 0) + 1;
      return { data: [{ ...action }], error: null };
    }

    if (name === "complete_brain_action") {
      if (
        !action ||
        action.status !== "executing" ||
        action.lease_owner !== leaseOwner ||
        Number(action.fencing_token ?? 0) !== fencingToken
      ) {
        return { data: false, error: null };
      }
      action.status = "executed";
      action.execution_result = args.p_result ?? null;
      action.executed_at = nowIso();
      action.lease_owner = null;
      action.lease_expires_at = null;
      return { data: true, error: null };
    }

    if (name === "fail_brain_action") {
      if (
        !action ||
        action.status !== "executing" ||
        action.lease_owner !== leaseOwner ||
        Number(action.fencing_token ?? 0) !== fencingToken
      ) {
        return { data: false, error: null };
      }
      action.status = "failed";
      action.error_message = args.p_error ?? null;
      action.lease_owner = null;
      return { data: true, error: null };
    }

    if (name === "mark_brain_action_uncertain") {
      if (
        !action ||
        action.status !== "executing" ||
        action.lease_owner !== leaseOwner ||
        Number(action.fencing_token ?? 0) !== fencingToken
      ) {
        return { data: false, error: null };
      }
      action.status = "uncertain";
      action.error_message = args.p_reason ?? null;
      action.lease_owner = null;
      return { data: true, error: null };
    }

    return { data: null, error: { message: `Unhandled RPC ${name}` } };
  }
}
