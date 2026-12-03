import { cronGate } from "@/lib/cron-auth";
import { recordReelResult } from "@/lib/reels-service";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = cronGate(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (denied) return denied;
  const { id } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  try {
    const result = await recordReelResult(id, body, process.env);
    return Response.json(result.body, { status: result.http });
  } catch {
    console.error("reel result failed");
    return Response.json({ ok: false }, { status: 500 });
  }
}
