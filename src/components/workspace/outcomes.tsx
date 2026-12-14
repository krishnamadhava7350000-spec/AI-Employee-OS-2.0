import { bookingRegression } from "@/lib/booking-regression";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOrganizationContext } from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import { SubmitButton } from "@/components/submit-button";

type Context = Awaited<ReturnType<typeof requireOrganizationContext>>;
const labels = {
  resolved: "Verified booking",
  escalated: "Escalated",
  unresolved: "Unresolved",
  abandoned: "Abandoned",
  unknown: "Unknown",
};
const reasons: Record<string, string> = {
  booking_unverified: "At least one booking lacks a verified action and matching booked slot.",
  booking_verified: "Every booking has a verified action and a matching booked slot.",
  action_incomplete: "An action is incomplete or lacks verification.",
  handoff: "The conversation has a recorded handoff.",
  no_customer_message: "The conversation closed without a customer message.",
  no_receipt: "There is no conclusive record of a booking or handoff.",
};
const sentiment = z.enum(["unknown", "positive", "neutral", "negative"]);

export async function OutcomeTotals({ context, days }: { context: Context; days: number }) {
  const { data, error } = await context.supabase.rpc("workspace_outcomes", {
    p_org: context.activeOrganization.id,
    p_days: days,
    p_conversation: null,
  });
  if (error || !data) return <p role="status">Conversation outcomes are unavailable.</p>;
  return (
    <section className="panel space-y-3 p-5" aria-label="Conversation outcomes">
      <h2 className="font-semibold">
        Outcomes across {data.total} customer conversation{data.total === 1 ? "" : "s"}
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {Object.entries(labels).map(([key, label]) => (
          <div key={key}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="text-2xl font-semibold">{data[key]}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">
        Each web or phone session counts once. An unverified booking takes priority over a handoff. Only
        verified bookings with no incomplete actions count as resolved. Closed sessions without customer
        messages or actions count as abandoned.
      </p>
    </section>
  );
}

async function recordReview(form: FormData) {
  "use server";
  const context = await requireOrganizationContext();
  const id = z.uuid().safeParse(form.get("conversation"));
  const choice = sentiment.safeParse(form.get("sentiment"));
  if (
    !id.success ||
    !choice.success ||
    !canManageOrganization(context.role) ||
    form.get("organization") !== context.activeOrganization.id
  )
    redirect("/conversations");
  const { error } = await context.supabase.rpc("review_outcome", {
    p_org: context.activeOrganization.id,
    p_id: id.data,
    p_sentiment: choice.data,
  });
  const path = "/conversations/" + id.data;
  revalidatePath(path);
  redirect(path + (error ? "?review=failed" : "?review=saved"));
}

export async function OutcomeReview({
  context,
  id,
  notice,
}: {
  context: Context;
  id: string;
  notice: unknown;
}) {
  if (!canManageOrganization(context.role)) return null;
  const org = context.activeOrganization.id;
  const [current, last] = await Promise.all([
    context.supabase.rpc("workspace_outcomes", { p_org: org, p_days: 7, p_conversation: id }),
    context.supabase
      .from("conversation_reviews")
      .select("sentiment,verdict,reason")
      .eq("organization_id", org)
      .eq("conversation_id", id)
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (current.error || !current.data || last.error)
    return <p role="status">Outcome review is unavailable.</p>;
  const regression = bookingRegression(current.data.fixture);
  return (
    <section className="panel mx-auto mb-4 max-w-[820px] space-y-2 p-5" aria-label="Outcome review">
      <h2 className="font-semibold">Outcome · {labels[current.data.verdict as keyof typeof labels]}</h2>
      <p className="text-sm">{reasons[current.data.reason]}</p>
      {regression && (
        <details className="space-y-2 text-sm">
          <summary className="cursor-pointer font-medium">Diagnose latest unverified booking</summary>
          <p>{regression.explanation}</p>
          <p>
            Run this read-only case in a test database with the same migrations. A true result reproduces the
            diagnosis. No customer data or identifiers are included.
          </p>
          <a
            className="btn btn-ghost btn-sm"
            download="booking-regression.sql"
            href={"data:text/plain;charset=utf-8," + encodeURIComponent(regression.sql)}
          >
            Download regression case
          </a>
        </details>
      )}
      <p className="text-xs text-muted">
        Record customer sentiment separately. It cannot change the outcome.
      </p>
      <form action={recordReview} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="conversation" value={id} />
        <input type="hidden" name="organization" value={org} />
        <label htmlFor="sentiment">Sentiment</label>
        <select name="sentiment" id="sentiment" className="input max-w-44">
          {sentiment.options.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <SubmitButton className="btn btn-ghost btn-sm">Save review</SubmitButton>
      </form>
      {notice === "failed" && <p role="alert">Could not save this review. Refresh and try again.</p>}
      {last.data && (
        <p role="status" className="text-sm">
          Last review · {last.data.sentiment} sentiment · {labels[last.data.verdict as keyof typeof labels]}.{" "}
          {reasons[last.data.reason]}
        </p>
      )}
    </section>
  );
}
