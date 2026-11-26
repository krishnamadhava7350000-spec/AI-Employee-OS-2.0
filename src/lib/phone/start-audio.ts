import "server-only";
import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

type Line = { account: string; organization: string; employee: string };

// Returns work for Next's after() only after the durable claim succeeds.
export async function reserveAudioStart(service: SupabaseClient, line: Line, leg: string, direction: "inbound" | "outbound" = "inbound") {
  const enabled = direction === "inbound" ? process.env.EXOTEL_ENABLE_INBOUND_AUDIO : process.env.EXOTEL_ENABLE_OUTBOUND_CALLS;
  if (enabled !== "true") return;
  const key = process.env.EXOTEL_API_KEY;
  const token = process.env.EXOTEL_API_TOKEN;
  const signingKey = process.env.EXOTEL_MEDIA_SIGNING_KEY;
  const origin = new URL(process.env.EXOTEL_MEDIA_WSS_ORIGIN ?? "");
  if (!key || !token || !signingKey || signingKey.length < 32 || origin.protocol !== "wss:" ||
      origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(leg) || !/^[a-zA-Z0-9_-]+$/.test(line.account)) {
    throw new Error("Invalid inbound audio configuration.");
  }
  const transition = async (state: string) => {
    const { data, error } = await service.rpc(direction === "inbound" ? "transition_inbound_audio" : "transition_phone_audio", {
      p_org: line.organization, p_employee: line.employee, p_leg: leg, p_state: state,
      ...(direction === "outbound" && { p_direction: direction }),
    });
    if (error) throw new Error("Could not record inbound audio dispatch.");
    return data === true;
  };
  if (!await transition("starting")) return;
  return async () => {
    const expires = Math.floor(Date.now() / 1000) + 120;
    const scope = direction === "outbound" ? "\noutbound" : "";
    const signature = createHmac("sha256", signingKey).update(`${line.account}\n${leg}\n${expires}${scope}`).digest("hex");
    const streamUrl = new URL("/media/" + leg, origin);
    if (direction === "outbound") streamUrl.searchParams.set("direction", direction);
    streamUrl.username = "exotel";
    streamUrl.password = `${expires}.${signature}`;
    let state = "unconfirmed";
    try {
      const response = await fetch(
        `https://cpaas-api.in.exotel.com/v2/accounts/${line.account}/legs/${leg}/actions/start_stream`,
        {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
          headers: { authorization: "Basic " + Buffer.from(key + ":" + token).toString("base64"),
            "content-type": "application/json" },
          body: JSON.stringify({ direction: "bidirectional", url: streamUrl.href, content_type: "audio/x-mulaw;rate=8000" }),
        },
      );
      if (response.ok) state = "requested";
      else if (response.status >= 400 && response.status < 500 && response.status !== 408) state = "rejected";
    } catch {
      // A lost response can still mean the carrier opened the stream.
    }
    await transition(state);
  };
}
