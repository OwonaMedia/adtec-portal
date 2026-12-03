import { cronGate } from "@/lib/cron-auth";
import { logJobError } from "@/lib/job-log";
import { claimNextReel } from "@/lib/reels-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = cronGate(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (denied) return denied;
  try {
    return Response.json(await claimNextReel(process.env));
  } catch (error) {
    const code = logJobError("reel claim failed", error);
    return Response.json({ ok: false, error: code }, { status: 500 });
  }
}
