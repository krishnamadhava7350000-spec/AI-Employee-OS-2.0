import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/workspace/page-header";
import { SubmitButton } from "@/components/submit-button";
import { ist } from "@/lib/simulation/schedule";
import { loadStudio } from "@/lib/operations/store";
import { active, balance, available, TrialError } from "@/lib/operations/trial";
import { voiceOptions } from "@/lib/employee-brief";
import { voiceCatalog, type VoiceCharacter } from "@/lib/voice-catalog";
import { exampleRecording, measure } from "@/lib/operations/audio";
import { operate } from "./actions";
import { Broadcast, MediaPreview } from "./playback";

export const metadata: Metadata = { title: "Test call studio" };

const tabs = {
  plan: "Plan & voice",
  campaign: "Broadcasts",
  memory: "Caller memory",
  routing: "Routing",
  connections: "Test connections",
  recording: "Test recordings",
};
function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel min-w-0 space-y-4 break-words p-5 text-sm">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}
function Choose({
  name,
  label,
  values,
  selected,
}: {
  name: string;
  label: string;
  values: readonly string[];
  selected?: string;
}) {
  return (
    <label className="field-label min-w-0 flex-1">
      {label}
      <select name={name} className="input mt-1" defaultValue={selected}>
        {values.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function Num({
  name,
  label,
  value,
  min = 1,
  max = 100000,
}: {
  name: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
}) {
  return (
    <label className="field-label min-w-0 flex-1">
      {label}
      <input
        type="number"
        className="input mt-1"
        name={name}
        min={min}
        max={max}
        defaultValue={value}
        required
      />
    </label>
  );
}
function Check({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className="block">
      <input type="checkbox" name={name} value="yes" /> {children}
    </label>
  );
}
function voiceChoiceLabel(voice: VoiceCharacter) {
  return voice.name + " · " + voice.gender + (voice.role === "main" ? " · main" : "");
}
function Team({ selected }: { selected?: string }) {
  return <Choose name="employee" label="Employee" values={["sales", "support"]} selected={selected} />;
}
function Alias() {
  return (
    <label className="field-label">
      Test contact
      <input className="input" name="alias" defaultValue="demo-1" required />
    </label>
  );
}
export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; error?: string; saved?: string }>;
}) {
  const query = await searchParams;
  const tab = query.tab && Object.hasOwn(tabs, query.tab) ? query.tab : "plan";
  const data = await loadStudio().catch((e) => {
    if (e instanceof TrialError) return null;
    throw e;
  });
  if (!data)
    return (
      <p role="alert">Test call studio needs the operations migration. Your existing calls are unchanged.</p>
    );
  const { s, auth, revision } = data;
  const stamp = (
    <>
      <input type="hidden" name="tenant" value={auth.tenant} />
      <input type="hidden" name="version" value={revision} />
    </>
  );
  function Action({ op, label, children }: { op: string; label: string; children?: ReactNode }) {
    return (
      <form action={operate} className="space-y-3 border-t border-line pt-3" key={revision}>
        {stamp}
        <input type="hidden" name="tab" value={tab} />
        <input type="hidden" name="op" value={op} />
        {children}
        <SubmitButton className="btn btn-ghost btn-sm">{label}</SubmitButton>
      </form>
    );
  }
  const live = active(s);
  const leads = Object.entries(s.contacts);
  const metrics = measure(exampleRecording());
  return (
    <>
      <PageHeader
        eyebrow="Calls · Owner sandbox"
        title="Test call studio"
        description="Rehearse call workflows with fictional contacts, a virtual clock and mock providers. No spending or external delivery. Use invented information only."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/billing" className="btn btn-ghost btn-sm">
              Billing &amp; plans
            </Link>
            <Link href="/calls" className="btn btn-ghost btn-sm">
              Back to calls
            </Link>
          </div>
        }
      />
      <div className="grid min-w-0 gap-5" key={revision}>
        <section className="panel grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
          {[
            [balance(s) + " credits", "Trial balance"],
            [available(s), "Available"],
            [live.length + " / " + (s.month === ist(s.now).slice(0, 7) ? s.channels : 0), "Active channels"],
            [ist(s.now), "Test clock · IST"],
          ].map(([value, label]) => (
            <div key={label}>
              <p className="text-xs text-muted">{label}</p>
              <p className="font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </section>
        <nav aria-label="Test call studio sections" className="flex flex-wrap gap-2">
          {Object.entries(tabs).map(([id, name]) => (
            <Link
              key={id}
              href={"/calls/studio?tab=" + id}
              prefetch={false}
              aria-current={tab === id ? "page" : undefined}
              className={"btn btn-sm " + (tab === id ? "btn-primary" : "btn-ghost")}
            >
              {name}
            </Link>
          ))}
        </nav>
        {query.error && (
          <p role="alert" className="notice notice-error">
            {String(query.error).slice(0, 160)}
          </p>
        )}
        {query.saved && (
          <p role="status" className="notice">
            Saved trial revision {revision} · {s.log[0] ?? "Ready"}
          </p>
        )}
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
          {tab === "plan" && (
            <>
              <Box title="1 · Test account">
                <p>
                  Use a mock checkout, then submit and verify your fictional business. No documents, card or
                  password required.
                </p>
                <Action op="checkout" label="Add trial credits">
                  <Num name="amount" label="Mock credits" value={5000} />
                </Action>
                <p>
                  Verification · <strong>{s.kyc}</strong>
                </p>
                {s.kyc !== "verified" && (
                  <Action op="kyc" label="Apply carrier decision">
                    <Choose
                      name="decision"
                      label="Mock carrier"
                      values={s.kyc === "pending" ? ["verify", "reject"] : ["submit"]}
                    />
                  </Action>
                )}
                <Action op="renew" label="Activate or renew">
                  <Num name="channels" label="Monthly channels" value={s.channels || 2} max={10} />
                  <p>
                    649 test credits per channel per calendar month. The first includes the number. Add slots
                    now or reduce at renewal.
                  </p>
                </Action>
              </Box>
              <Box title="2 · Future sessions">
                <Action op="switch" label="Select employee">
                  <Team selected={s.profile} />
                </Action>
                <Action op="settings" label="Save voice and message">
                  <p>Editing {s.profile}. Existing sessions keep their own voice and rate.</p>
                  <div className="flex gap-2">
                    <Choose label="Voice" name="voice" values={voiceOptions} selected={s.settings.voice} />
                    <Choose
                      label="Tier"
                      name="tier"
                      values={["standard", "plus"]}
                      selected={s.settings.tier}
                    />
                  </div>
                  <label className="field-label">
                    Fish Audio voice character
                    <select className="input mt-1" name="voiceId" defaultValue={s.settings.voiceId ?? ""}>
                      <option value="">Device voice only</option>
                      {Object.entries(voiceCatalog).map(([code, list]) => (
                        <optgroup
                          key={code}
                          label={new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code}
                        >
                          {list.map((voice) => (
                            <option key={voice.id} value={voice.id}>
                              {voiceChoiceLabel(voice)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <p className="text-xs text-muted">
                    Each employee profile keeps its own language and voice character. Pick a voice character to
                    play the announcement with Fish Audio. Without a key or on failure, it uses the device
                    voice.
                  </p>
                  <p className="text-xs text-muted">
                    Standard uses one credit and Plus uses two per started minute. Unanswered attempts use
                    zero. Rates are fictional.
                  </p>
                  <label className="field-label">
                    Fixed announcement
                    <textarea
                      className="input min-h-20"
                      name="message"
                      defaultValue={s.settings.message}
                      required
                      maxLength={240}
                    />
                  </label>
                </Action>
                <Link className="btn btn-primary btn-sm" href="/calls/studio?tab=campaign">
                  Set up broadcast
                </Link>
              </Box>
              <Box title="Ledger">
                {s.ledger.length === 0
                  ? "No entries yet."
                  : s.ledger
                      .slice(-10)
                      .reverse()
                      .map((e) => (
                        <p key={e.ref} className="break-all">
                          {e.amount} · {e.ref}
                        </p>
                      ))}
              </Box>
              <Box title="Start over">
                <Action op="reset" label="Reset sandbox">
                  <Check name="confirm">
                    Remove this workspace’s trial data, including encrypted fixtures and trial history.
                  </Check>
                </Action>
              </Box>
            </>
          )}
          {tab === "campaign" && (
            <>
              <Box title="Contact list">
                <p>
                  Use demo-1 through demo-999999 and yes or no for simulated permission. Import up to 5,000 at
                  once and 50,000 per campaign.
                </p>
                <Action op="import" label="Import contacts">
                  <label className="field-label">
                    One alias and permission per line
                    <textarea
                      className="input min-h-24"
                      name="contacts"
                      defaultValue={"demo-1,yes\ndemo-2,yes\ndemo-3,no"}
                    />
                  </label>
                </Action>
                <p>
                  {leads.length} contacts · {s.paused ? "Paused" : "Running"} · First ten shown
                </p>
                {leads.slice(0, 10).map(([alias, c]) => (
                  <p key={alias}>
                    {alias} · {c.status}{" "}
                    {c.sequence.next && c.status !== "active" ? "· " + ist(c.sequence.next) : ""}
                  </p>
                ))}
                <Action op="pause" label={s.paused ? "Resume campaign" : "Pause campaign"} />
                <Action op="optout" label="Withdraw permission">
                  <Alias />
                </Action>
              </Box>
              <Box title="Broadcast desk">
                <p>
                  Advance the clock at least 10 seconds after import. Start one session per channel. Local
                  playback may use your browser’s speech service. A completed playback records a simulated
                  answer.
                </p>
                <Action op="start" label="Start next session" />
                {live.map((call) => (
                  <Action op="mailbox" key={"tone" + call.id} label={"Test voicemail tone · " + call.alias}>
                    <input type="hidden" name="id" value={call.id} />
                  </Action>
                ))}
                {live.map((call) => (
                  <Action op="finish" key={call.id} label="Record test outcome">
                    <input type="hidden" name="id" value={call.id} />
                    <strong>
                      {call.alias} · {call.employee} · {call.voice} · {call.tier}
                    </strong>
                    <p>{call.message}</p>
                    <Broadcast message={call.message} profile={call.voice} voiceId={call.voiceId} />
                    <Choose
                      name="result"
                      label="Simulated outcome"
                      values={["answered", "no answer", "voicemail", "carrier rejected", "unknown"]}
                    />
                    <Num name="seconds" label="Connected seconds" value={30} min={0} max={86400} />
                  </Action>
                ))}
                {s.calls
                  .filter((c) => c.result !== "active")
                  .slice(-8)
                  .reverse()
                  .map((c) => (
                    <p key={c.id}>
                      #{c.id} · {c.alias} · {c.result} · {c.cost} credits
                    </p>
                  ))}
              </Box>
              <Box title="Monday to Friday · IST">
                <Action op="schedule" label="Save dispatch policy">
                  <div className="flex gap-2">
                    <Num name="open" label="Opening hour" value={s.policy.openingHour} min={0} max={23} />
                    <Num name="close" label="Closing hour" value={s.policy.closingHour} max={24} />
                  </div>
                  <label className="field-label">
                    Holidays · comma-separated YYYY-MM-DD
                    <input name="holidays" defaultValue={s.policy.holidays.join(",")} className="input" />
                  </label>
                  <Num name="attempts" label="Maximum attempts" value={s.policy.attempts} max={10} />
                  <Choose
                    label="Retry schedule"
                    name="strategy"
                    values={["ladder", "hourly", "daily"]}
                    selected={s.policy.strategy}
                  />
                </Action>
              </Box>
            </>
          )}
          {tab === "memory" && (
            <>
              <Box title="Remember a caller">
                <p>
                  Import a consenting alias under Broadcasts first. Only the selected employee can recall a
                  field. Each update replaces the previous value and expires in 30 trial days.
                </p>
                <Action op="remember" label="Save field">
                  <Team />
                  <Alias />
                  <Choose name="field" label="Field" values={["course", "city"]} />
                  <label className="field-label">
                    Fictional value
                    <input className="input" name="value" required maxLength={50} />
                  </label>
                  <Check name="consent">The fictional caller agreed to memory.</Check>
                </Action>
                <Action op="recognize" label="Check recognition">
                  <Team />
                  <Alias />
                  <Choose name="direction" label="Call direction" values={["inbound", "outbound"]} />
                </Action>
              </Box>
              <Box title="Linked conversations">
                <p>
                  Continue a fictional chat on another channel with the same test identity. No external
                  messages are sent.
                </p>
                <Action op="link" label="Continue conversation">
                  <Alias />
                  <Choose label="Channel" name="channel" values={["voice", "messaging", "chat"]} />
                  <Choose
                    label="Reply"
                    name="reply"
                    values={["Please send details", "Thanks", "Contact support"]}
                  />
                  <Check name="permission">The caller authorized this channel link</Check>
                </Action>
                {Object.values(s.threads)
                  .slice(0, 10)
                  .map((t) => (
                    <details key={t.identity}>
                      <summary>
                        {t.identity} · {t.channels.join(" → ")}
                      </summary>
                      {t.turns.map((turn, i) => (
                        <p key={i}>{turn}</p>
                      ))}
                    </details>
                  ))}
              </Box>
              <Box title="Current memory">
                {Object.entries(s.memories).flatMap(([id, facts]) =>
                  Object.entries(facts).map(([k, v]) => (
                    <p key={id + k}>
                      {id} · {k} · {v.value} · until {ist(v.until)}
                    </p>
                  )),
                )}
                <Action op="forget" label="Forget">
                  <Team />
                  <Alias />
                  <Choose name="field" label="Remove" values={["course", "city", "all"]} />
                </Action>
                <Action op="callback" label="Schedule trial callback">
                  <Team />
                  <Alias />
                  <Num name="after" label="After seconds" value={600} max={604800} />
                </Action>
                {s.callbacks.map((x) => (
                  <p key={x.key}>
                    {x.key} · {ist(x.due)} IST
                  </p>
                ))}
              </Box>
            </>
          )}
          {tab === "routing" && (
            <>
              <Box title="Sales desk">
                <Action op="route" label="Open test case">
                  <Choose
                    name="topic"
                    label="Enquiry"
                    values={["order", "availability", "complaint", "refund"]}
                  />
                  <Choose
                    name="rule"
                    label="Escalate in addition to refunds"
                    values={["complaint", "order", "availability"]}
                  />
                </Action>
                {s.route && (
                  <>
                    <p>
                      {s.route.path.join(" → ")} · {s.route.context.caseId} · {s.route.context.topic}
                    </p>
                    <p>{s.route.reason}</p>
                    <Action op="delegate" label="Hand off">
                      <Team selected="support" />
                    </Action>
                    <Action op="transfer" label="Test transfer">
                      <Choose name="mode" label="Mock transfer" values={["warm", "blind"]} />
                      <Check name="busy">Staff unavailable</Check>
                    </Action>
                  </>
                )}
              </Box>
              <Box title="Permissions and phone menus">
                <Action op="skill-access" label="Update booking permissions">
                  <label>
                    <input type="checkbox" name="support" value="yes" defaultChecked={s.desk.supportAccess} />{" "}
                    Allow support to book alongside sales
                  </label>
                </Action>
                <Action op="skill" label="Try shared skill">
                  <Team />
                  <Choose name="skill" label="Shared skill" values={["booking", "refund"]} />
                  <Choose name="slot" label="Shared test calendar" values={["10:00", "11:00", "12:00"]} />
                </Action>
                {Object.entries(s.desk.slots).map(([time, employee]) => (
                  <p key={time}>
                    {time} · reserved by {employee}
                  </p>
                ))}
                <Action op="ivr" label="Navigate test menu">
                  <Check name="unknown">Introduce an unknown menu after language selection</Check>
                </Action>
              </Box>
            </>
          )}
          {tab === "connections" && (
            <>
              <Box title="Private test endpoints">
                <p>
                  All requests stay inside the sandbox. Each operation makes one attempt. Only a matching case
                  ID and a recognized status can enter an answer.
                </p>
                <Action op="lookup" label="Look up case">
                  <Choose name="method" label="HTTP method" values={["GET", "POST"]} />
                  <label className="field-label">
                    Case ID
                    <input className="input" name="case" defaultValue="case-1" required />
                  </label>
                </Action>
                <Action op="deliver" label="Send to mock receiver">
                  <p>Choose a finished broadcast attempt using its number. No live accounts are connected.</p>
                  <Num name="id" label="Attempt" value={1} />
                  <Choose
                    name="destination"
                    label="Result destination"
                    values={["webhook", "crm", "sheets", "slack", "email", "whatsapp"]}
                  />
                  <Choose
                    name="when"
                    label="Deliver only for"
                    values={["answered", "no answer", "voicemail"]}
                  />
                  <Check name="timing">Include duration with status</Check>
                  <Check name="consent">Permission for this test destination</Check>
                </Action>
                {s.report && <pre className="whitespace-pre-wrap break-all text-xs">{s.report}</pre>}
              </Box>
              <Box title="Test store contract">
                <p>
                  Read and approve the mock contract before a write. A changed contract requires a fresh read.
                  An uncertain write stays locked.
                </p>
                <p>
                  {s.store.approved ? "Approved" : s.store.tested ? "Tested" : "Retest required"} ·{" "}
                  {s.store.writes["case-1"] ?? "No writes"}
                </p>
                <Action op="inspect" label="Test read">
                  <Check name="drift">Change returned fields</Check>
                </Action>
                <Action op="publish" label="Approve test contract" />
                <Action op="write" label="Try mock write">
                  <Check name="timeout">Simulate timeout</Check>
                </Action>
              </Box>
            </>
          )}
          {tab === "recording" && (
            <>
              <Box title="Private test recording">
                <p>
                  Generate a three-second stereo WAV with test tones instead of real voices. The owner can
                  download it for 90 days on the trial clock. Downloads are logged.
                </p>
                {s.vault?.sealed ? (
                  <>
                    <p>Expires {ist(s.vault.expires)} IST</p>
                    <form action="/api/operations/recording" method="post">
                      {stamp}
                      <button className="btn btn-primary btn-sm">Download WAV</button>
                    </form>
                    <p className="text-xs">
                      Refresh the studio after downloading to see the updated access history.
                    </p>
                    <Action op="withdraw" label="Withdraw permission and remove audio">
                      <p>Downloaded copies remain on the device.</p>
                    </Action>
                  </>
                ) : s.notice?.actor === auth.actor && s.now - s.notice.at < 600000 ? (
                  <>
                    <p>Notice delivered at {ist(s.notice.at)} IST. Decide within ten trial minutes.</p>
                    <Action op="record" label="Create test recording">
                      <Check name="permission">Consent received for this fixture</Check>
                    </Action>
                    <Action op="refuse" label="Decline recording" />
                  </>
                ) : (
                  <Action op="disclose" label="Save notice delivery">
                    <p>
                      Trial notice v2 · This AI assistant can save test audio for playback by workspace owners
                      for up to 90 trial days. You can decline or withdraw permission at any time.
                    </p>
                    <Check name="disclosed">Recording notice delivered</Check>
                  </Action>
                )}
                {s.vault?.consent.basis && (
                  <p>
                    Basis · {s.vault.consent.basis} for {s.vault.consent.purpose}
                  </p>
                )}
                {s.vault?.audit.slice(-6).map((entry, i) => (
                  <p key={i}>
                    {ist(entry.at)} · {entry.event}
                  </p>
                ))}
                <p>
                  Reference audio · {metrics.callerMs} ms caller · {metrics.employeeMs} ms employee ·{" "}
                  {metrics.callerShare * 100}% caller share
                </p>
                {metrics.segments.map((x) => (
                  <span key={x.startMs} className="badge">
                    {x.speaker} {x.startMs}–{x.endMs} ms
                  </span>
                ))}
              </Box>
              <Box title="Media and call notes">
                <MediaPreview />
                <p>
                  Use short English statements as in the sample. Unrecognized details stay empty. These notes
                  never change consent or place a call.
                </p>
                <Action op="extract" label="Extract call notes">
                  <label className="field-label">
                    Fictional caller statement
                    <textarea
                      className="input min-h-20"
                      name="line"
                      defaultValue="Delivery. I am unhappy. My case is case-18. Call me back."
                      maxLength={300}
                    />
                  </label>
                </Action>
                {s.report && <p className="break-all">{s.report}</p>}
              </Box>
            </>
          )}
          <Box title="Trial clock">
            <Action op="tick" label="Advance clock">
              <Num name="seconds" label="Advance by seconds" value={10} max={31622400} />
            </Action>
            <p className="text-xs text-muted">
              Trial time advances only when you choose. A day is 86,400 seconds. Active sessions end at five
              minutes.
            </p>
          </Box>
          <Box title="Recent activity">
            {s.log.length
              ? s.log.slice(0, 8).map((entry, i) => (
                  <p key={i} className="text-xs">
                    {entry}
                  </p>
                ))
              : "No events yet."}
          </Box>
        </div>
      </div>
    </>
  );
}
