import { loadStudio } from "@/lib/operations/store";
import { download } from "@/lib/operations/audio";
import { trace } from "@/lib/operations/trial";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin)
    return new Response(null, { status: 403 });
  const length = Number(request.headers.get("content-length"));
  if (
    !Number.isInteger(length) ||
    length < 1 ||
    length > 512 ||
    !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")
  )
    return new Response(null, { status: 400 });
  const { auth, s, commit, revision } = await loadStudio();
  const form = await request.formData();
  if (!s.vault?.sealed || form.get("tenant") !== auth.tenant || form.get("version") !== String(revision))
    return new Response("Unavailable. Refresh the studio.", { status: 409 });
  try {
    const wav = download(s.vault, auth, s.now, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    trace(s, "Owner downloaded recording");
    await commit();
    return new Response(new Uint8Array(wav), {
      headers: {
        "Content-Type": "audio/wav",
        "Content-Disposition": 'attachment; filename="trial.wav"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response(null, { status: 409 });
  }
}
