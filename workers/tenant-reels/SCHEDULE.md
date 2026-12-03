# Staggered schedule (Europe/Berlin)

Principle: no job within 30 min of a heavy server job, nothing in 00:30-07:00, the tenants at least 90 min apart,
one global lock for the tenant reel worker (`/tmp/tenant_reels_global.lock`), so the two tenants never render at the same time.

| Job | Time |
|---|---|
| tenant blog ADTEC (`tenant-blog@adtec`) | 07:45 |
| tenant blog NHY (`tenant-blog@nhy`) | 08:30 |
| tenant reels ADTEC (`tenant-reels@adtec`) | 10:30, 18:00 |
| tenant reels NHY (`tenant-reels@nhy`) | 12:00, 21:30 |

All units are installed disabled. Activate per tenant only after the portal API is live, CRON_SECRET is set and Firmin releases it.
