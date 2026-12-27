import type { Metadata } from "next";
import { Source } from "./source";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOrganizationContext } from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import { PageHeader } from "@/components/workspace/page-header";
import { PageLinks } from "@/components/workspace/page-links";
import { SubmitButton } from "@/components/submit-button";
import { pageNumber, PAGE_SIZE } from "@/lib/data/pages";
import { uuidSchema } from "@/lib/validation/chat";
import { screenInput } from "@/lib/security/screen";

export const metadata: Metadata = { title: "Fact review" };

const path = "/knowledge/facts";
async function manager() {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) redirect("/knowledge");
  return context;
}

async function changeFacts(form: FormData) {
  "use server";
  const {
    supabase,
    activeOrganization: { id },
  } = await manager();
  const action = form.get("decision");
  if (form.get("org") !== id) redirect(path + "?notice=stale");
  if (action === "submit") {
    const items = String(form.get("facts") ?? "")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (
      !items.length ||
      items.length > 500 ||
      items.some((x) => Array.from(x).length > 1000 || screenInput(x).blocked)
    ) {
      redirect(path + "?notice=invalid");
    }
    const source = form.get("source") ?? "text";
    const digest = form.get("digest");
    if (
      source !== "text" &&
      (!["image", "voice", "website", "pdf"].includes(String(source)) ||
        typeof digest !== "string" ||
        !/^[0-9a-f]{64}$/.test(digest))
    )
      redirect(path + "?notice=invalid");
    const { error } =
      source === "text"
        ? await supabase.rpc("propose_facts", { p_org: id, p_items: items })
        : await supabase.rpc("propose_source_facts", {
            p_org: id,
            p_items: items,
            p_kind: source,
            p_digest: digest,
          });
    if (error) redirect(path + (error.code === "23514" ? "?notice=limit" : "?notice=stale"));
  } else {
    const fact = uuidSchema.safeParse(form.get("id"));
    if (!fact.success || (action !== "approve" && action !== "reject")) redirect(path + "?notice=stale");
    const { error } = await supabase.rpc("review_fact", {
      p_org: id,
      p_id: fact.data,
      p_approve: action === "approve",
    });
    if (error) redirect(path + "?notice=stale");
  }
  revalidatePath(path);
  redirect(path + "?notice=" + action);
}

const notices = new Map([
  ["submit", "Saved for review. Employees can only use facts you approve."],
  ["approve", "Fact approved for employees with full knowledge access."],
  ["reject", "Fact excluded from future searches. Earlier transcripts are unchanged."],
  ["limit", "This batch exceeds the library limits. No facts were added."],
  ["invalid", "Enter one business fact per line, up to 1,000 characters each. Remove unsafe instructions."],
  ["stale", "The workspace or facts changed, or the save failed. Check the list and try again."],
]);

export default async function Facts({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; notice?: string }>;
}) {
  const {
    supabase,
    activeOrganization: { id },
  } = await manager();
  const params = await searchParams;
  const page = pageNumber(params.page);
  const { data, error } = await supabase
    .from("reviewed_facts")
    .select("id,status,content,source_kind,source_digest")
    .eq("organization_id", id)
    .neq("status", "rejected")
    .order("status", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .limit(500);
  if (error) throw Error("Unable to load the fact library");
  const chars = data.reduce((sum, item) => sum + Array.from(item.content).length, 0);
  const notice = notices.get(params.notice ?? "");
  return (
    <>
      <PageHeader
        eyebrow="Knowledge"
        title="Fact review"
        description="Only approved facts reach employees with full knowledge access. Employees limited to selected documents cannot use this library."
        actions={
          <Link href="/knowledge" className="btn btn-ghost btn-sm">
            Back to knowledge
          </Link>
        }
      />
      {notice && (
        <p role="status" className="notice mb-4">
          {notice}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[2fr_3fr]">
        <section className="panel space-y-4 p-5">
          <h2 className="font-semibold">Propose facts</h2>
          <div className="flex flex-wrap gap-2">
            <span className="badge">{data.length} / 500 items</span>
            <span className="badge">{chars.toLocaleString("en-US")} / 30,000 characters</span>
          </div>
          <form action={changeFacts} className="space-y-3">
            <input type="hidden" name="org" value={id} />
            <input type="hidden" name="decision" value="submit" />
            <Source key={data.length} organizationId={id} />
            <p className="text-xs text-muted">
              Up to 1,000 characters per fact. Pending facts count toward the limits. Omit personal data and
              secrets.
            </p>
            <SubmitButton>Submit for review</SubmitButton>
          </form>
        </section>
        <section className="panel min-w-0">
          <div className="panel-head">
            <h2 className="font-semibold">Library</h2>
            <span className="badge">{data.filter((x) => x.status === "pending").length} pending</span>
          </div>
          {!data.length && <p className="p-5 text-sm text-muted">New facts will appear here for approval.</p>}
          {data.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((item) => (
            <article key={item.id} className="space-y-3 border-t border-line p-4">
              <p className="break-words text-sm">{item.content}</p>
              {item.source_digest && (
                <p className="text-xs text-muted">
                  {item.source_kind} · {item.source_digest.slice(0, 12)}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge mr-auto">{item.status}</span>
                {(item.status === "pending" ? ["approve", "reject"] : ["reject"]).map((decision) => (
                  <form key={decision} action={changeFacts}>
                    <input type="hidden" name="org" value={id} />
                    <input type="hidden" name="id" value={item.id} />
                    <input type="hidden" name="decision" value={decision} />
                    <SubmitButton
                      className={decision === "approve" ? "btn btn-sm btn-primary" : "btn btn-sm btn-ghost"}
                    >
                      {decision === "approve" ? "Approve" : item.status === "pending" ? "Reject" : "Withdraw"}
                    </SubmitButton>
                  </form>
                ))}
              </div>
            </article>
          ))}
          <div className="px-4">
            <PageLinks path={path} total={data.length} page={page} />
          </div>
        </section>
      </div>
    </>
  );
}
