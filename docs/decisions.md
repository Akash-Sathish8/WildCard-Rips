# Decisions (engineering detail)

The company decisions log is the Google Doc "WildCard: Decisions log" (Drive). This file records
the implementation decisions made while building, newest last, until they're copied into that doc.

| Date | Topic | Decision | Why |
|---|---|---|---|
| 2026-11-12 | Web sessions | The web app sends `X-Rip-Client: web`; sign-in then sets an httpOnly `__Host-rip_session` cookie (SameSite=Lax, 30 days) and the token is never in the response. iOS keeps Bearer tokens. | Page script can never read the session. |
| 2026-11-12 | CSRF | Cookie-authenticated writes must carry an allowed `Origin`; only JSON bodies are parsed (text/plain parser removed). | The cookie is attached automatically; Origin proves the request came from our app. |
| 2026-11-12 | Invite gate | Checked on the server for every client (web and iOS). `/auth/email/start` refuses an uninvited new email before sending a code (`INVITE_REQUIRED`). Existing accounts are unaffected. Invites can be revoked and restored; every change is audited. | No wasted codes; one gate for both apps. |
| 2026-11-12 | Account deletion | `DELETE /me` needs a sign-in from the last 10 minutes (`REAUTH_REQUIRED`); the app asks the user to sign in again. No extra code flow. | A stolen session alone can't wipe a balance; reuses existing sign-in. |
| 2026-11-12 | Forgot password | Emailed 6-digit code (separate purpose from sign-in codes), same limits; a reset ends every other session and signs this device in. The start endpoint answers the same for unknown emails. | Standard, and doesn't reveal who has an account. |
| 2026-11-12 | Bottle photos | Served from R2 at content-addressed paths (`bottles/dev/<key>.<hash>.webp`, cached a year). `docs/bottle-images.json` lists them (1,457 of 1,506 bottles; 2 licensed). Licensed photos win over placeholders. Each card carries `imageCredit` (CC BY-SA attribution or "Placeholder image, not licensed"). | Immutable caching; attribution the licenses require. |
| 2026-11-12 | Pull lists | `/pulls` and `/vault` leave out each pull's pool snapshot (~25 KB) unless `include=pool`; single pulls keep it. | `/vault` was ~7 MB for 300 bottles. |
| 2026-11-12 | Hosted-page return | Coinflow checkout, ID check and bank linking return web users to `COINFLOW_RETURN_URL_WEB` (`/wallet/return`); the browser opens the link itself. | Coinflow binds each link to the payer's IP. |
| 2026-11-13 | Session timeouts on Neon | Postgres session settings (lock/statement/idle timeouts) are sent in the startup `options` parameter. | Neon's proxy drops plain startup parameters; the 5-second lock timeout and 15-second statement timeout silently didn't apply there. Found by running the test suite against Neon. |
| 2026-11-13 | Postgres version | Postgres 18 everywhere that matters: Neon (production, staging) and CI. The full suite passes on 18. | Neon's default; CI should match production. |
| 2026-11-13 | Database layout | Neon project `wildcard` (AWS us-east-1) under ripswildcard@gmail.com: `production` branch and a `staging` branch with its own role password. Credentials live in `~/.config/wildcard/` on the build Mac and in Worker secrets, never in the repo. | Separate credentials so a staging leak can't reach production. |
| 2026-11-13 | API hosting details | Worker `wildcard-api` on api.ripwildcard.com in front of one Container (`standard-1`, ½ vCPU, 4 GiB); a 5-minute cron keeps it warm and checks the database; node is PID 1; migrations run at boot under an advisory lock. Staging (`api-staging.ripwildcard.com`, `basic`) uses fake payments until Coinflow sandbox keys exist. | Cloudflare-native decision; one instance because rate limits are in memory. |
| 2026-11-13 | Web sign-in clients | Google web OAuth client "WildCard Web" (origins app.ripwildcard.com, localhost:5173). Apple MapKit JS token restricted to app.ripwildcard.com (no expiry); local development has no address suggestions. | MapKit tokens can't be restricted to localhost. |
| 2026-11-13 | Web icons | Line icons drawn to match the SF Symbols the iOS app uses. | SF Symbols are licensed for Apple platforms only; the one place the web can't be pixel-identical. |
