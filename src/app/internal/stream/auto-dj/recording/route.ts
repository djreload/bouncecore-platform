import { requireInternalTaskAuth } from "@/lib/internal/task-auth";
import { autoDjRecordingStem, registerAutoDjLiveRecording } from "@/lib/stream/auto-dj-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function textResponse(body: string, status = 200) {
  return new Response(body, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8"
    },
    status
  });
}

function startedAtFromQuery(value: string | null) {
  return value && /^[1-9]\d{0,10}$/.test(value) ? new Date(Number(value) * 1000) : null;
}

export async function GET(request: Request) {
  const auth = requireInternalTaskAuth(request);

  if (!auth.ok) {
    return textResponse(auth.error, auth.status);
  }

  const startedAt = startedAtFromQuery(new URL(request.url).searchParams.get("startedAt"));
  if (!startedAt) return textResponse("0\n");
  const stem = await autoDjRecordingStem(request.headers.get("x-stream-key-fingerprint"), startedAt);
  return textResponse(stem ? `${stem}\n` : "0\n");
}

export async function POST(request: Request) {
  const auth = requireInternalTaskAuth(request);

  if (!auth.ok) {
    return textResponse(auth.error, auth.status);
  }

  try {
    const url = new URL(request.url);
    const fileUrl = url.searchParams.get("fileUrl")?.trim() ?? "";

    if (!fileUrl) {
      return textResponse("Missing recording file path.", 400);
    }

    const startedAt = startedAtFromQuery(url.searchParams.get("startedAt"));
    if (!startedAt) return textResponse("Missing recording start time.", 400);
    const settings = await registerAutoDjLiveRecording(fileUrl, startedAt, request.headers.get("x-stream-key-fingerprint"));

    return textResponse(settings ? "registered\n" : "discarded\n");
  } catch (error) {
    return textResponse(error instanceof Error ? error.message : "Recording registration failed.", 400);
  }
}
