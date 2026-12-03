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
