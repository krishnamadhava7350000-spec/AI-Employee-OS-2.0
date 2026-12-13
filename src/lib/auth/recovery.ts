export const RECOVERY_COOKIE = "aeo_reset_code";
export const RECOVERY_PATH = "/reset-password";

export function recoveryProof(code: string | null, flow: string | null): string | null {
  if (!code || !/^[a-zA-Z0-9_-]{1,256}$/.test(code)) return null;
  if (flow !== null && !/^[a-f0-9]{32}$/i.test(flow)) return null;
  return flow ? `${code}.${flow}` : code;
}
