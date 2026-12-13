import { requireInternalTaskAuth } from "@/lib/internal/task-auth";
import { autoDjRecordingEnabled, registerAutoDjLiveRecording } from "@/lib/stream/auto-dj-service";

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
  const epochSeconds = Number(value);

  return Number.isFinite(epochSeconds) && epochSeconds > 0 ? new Date(epochSeconds * 1000) : new Date();
}

export async function GET(request: Request) {
  const auth = requireInternalTaskAuth(request);

  if (!auth.ok) {
    return textResponse(auth.error, auth.status);
  }

  return textResponse((await autoDjRecordingEnabled()) ? "1\n" : "0\n");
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

    const settings = await registerAutoDjLiveRecording(fileUrl, startedAtFromQuery(url.searchParams.get("startedAt")));

    return textResponse(settings ? "registered\n" : "discarded\n");
  } catch (error) {
    return textResponse(error instanceof Error ? error.message : "Recording registration failed.", 400);
  }
}
