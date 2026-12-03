import { cronGate } from "@/lib/cron-auth";
import { logJobError } from "@/lib/job-log";
import { runSocialJob } from "@/lib/social-service";

export const dynamic = "force-dynamic";

async function run(req: Request) {
  const denied = cronGate(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (denied) return denied;
  try {
    return Response.json(await runSocialJob(process.env));
  } catch (error) {
    const code = logJobError("social job failed", error);
    return Response.json({ ok: false, error: code }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return run(req);
}

export async function POST(req: Request) {
  return run(req);
}
