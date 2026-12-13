# Staggered schedule (Europe/Berlin)

Principle: no job within 30 min of a heavy server job, nothing in 00:30-07:00, the tenants at least 90 min apart,
one global lock for the tenant reel worker (`/tmp/tenant_reels_global.lock`), so the two tenants never render at the same time.

| Job | Time |
|---|---|
| tenant blog adtec (`tenant-blog@adtec`) | 07:45 |
| tenant blog nhy (`tenant-blog@nhy`) | 08:35 |
| tenant reels adtec (`tenant-reels@adtec`) | 10:30, 18:00 |
| tenant reels nhy (`tenant-reels@nhy`) | 11:30, 21:00 |

All units are installed disabled. Activate per tenant only after the portal API is live, CRON_SECRET is set and Firmin releases it.

Music for a tenant reel is generated at that reel's slot through owona-music (`POST /reel/audio/generate`), not from a stock pool.
Those slots already sit outside the NDASI/OM music windows (07:00–07:30, 08:00, 19:00, 20:00). The worker also refuses to start a generate job inside those windows (it waits up to 15 min, otherwise the job fails rather than colliding).

## Long-form pillars (pilot, see LONGFORM.md and the tenant plan in tenants/adtec/docs/)

| Job | Time |
|---|---|
| longform production adtec (render EN+FR, `longform-render`) | Saturday 14:30–16:30, premiere weeks only |
| longform premiere (YouTube scheduled + Facebook Page video) | Sunday 19:00, every two weeks (first: 27 Dec 2026) |

The production window avoids every blog/reel slot and every owona-music busy window; rendering runs under the same
global tenant-reels lock as the reels. The premiere is a scheduled publish (`publishAt`), not a render slot.
Units for the long-form window are a separate deploy step (own Go); nothing here activates them.

