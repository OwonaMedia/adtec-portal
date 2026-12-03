import { cronGate } from "@/lib/cron-auth";
import { runBlogJob } from "@/lib/social-service";

export const dynamic = "force-dynamic";

async function run(req: Request) {
  const denied = cronGate(req.headers.get("authorization"), process.env.CRON_SECRET);
  if (denied) return denied;
  try {
    return Response.json(await runBlogJob(process.env));
  } catch {
    console.error("blog job failed");
    return Response.json({ ok: false }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return run(req);
}

export async function POST(req: Request) {
  return run(req);
}
