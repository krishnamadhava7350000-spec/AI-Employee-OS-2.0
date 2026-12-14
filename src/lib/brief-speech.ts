import "server-only";

// This dedicated opt-in cannot select a remote host or change the inference path.
export function briefSpeechUrl() {
  const port = process.env.BRIEF_TELUGU_ASR_PORT ?? "";
  if (!/^[1-9]\d{3,4}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) return null;
  return "http://127.0.0.1:" + port + "/inference";
}
