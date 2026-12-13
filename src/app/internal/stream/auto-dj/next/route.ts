import { requireInternalTaskAuth } from "@/lib/internal/task-auth";
import { getAutoDjSettings, nextAutoDjPlaybackItem } from "@/lib/stream/auto-dj-service";
import { autoDjContainerPath } from "@/lib/stream/auto-dj";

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

export async function GET(request: Request) {
  const auth = requireInternalTaskAuth(request);

  if (!auth.ok) {
    return textResponse(auth.error, auth.status);
  }

  const settings = await getAutoDjSettings();
  const current = settings.enabled && settings.items.find((item) => item.enabled && item.id === settings.currentItemId);
  return textResponse(current ? autoDjContainerPath(current.fileUrl) ?? "" : "");
}

export async function POST(request: Request) {
  const auth = requireInternalTaskAuth(request);
  if (!auth.ok) return textResponse(auth.error, auth.status);
  const item = await nextAutoDjPlaybackItem();

  if (!item) {
    return new Response(null, {
      headers: {
        "Cache-Control": "no-store"
      },
      status: 204
    });
  }

  return textResponse(`${item.containerPath}\n`);
}
