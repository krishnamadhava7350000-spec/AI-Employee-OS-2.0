"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

/**
 * Supabase Auth invite links return the session in the URL fragment (implicit
 * flow). Exchange those tokens into SSR cookies, then reload so the server can
 * render the signed-in invitation page.
 */
export function InviteSessionHandler({
  supabaseUrl,
  supabaseAnonKey,
}: {
  supabaseUrl: string;
  supabaseAnonKey: string;
}) {
  const [status, setStatus] = useState<"idle" | "working" | "error">("idle");

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;

    const params = new URLSearchParams(hash);
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    if (params.has("error") || params.has("error_description")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setStatus("error");
      return;
    }
    if (!accessToken || !refreshToken) return;

    setStatus("working");
    const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey);
    supabase.auth
      .setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(({ error }) => {
        if (error) {
          setStatus("error");
          return;
        }
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        window.location.reload();
      })
      .catch(() => {
        setStatus("error");
      });
  }, [supabaseUrl, supabaseAnonKey]);

  if (status === "working") {
    return (
      <div className="notice mt-6" role="status">
        Signing you in with your invitation…
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="notice notice-error mt-6" role="alert">
        This invitation link has expired or was already used. Ask the workspace
        owner for a new link.
      </div>
    );
  }
  return null;
}
