# Load test on one machine, with stand-ins for Resend and Whop

Never against production, and it reaches no real provider: `load-fakes.ts` refuses a database
that is not on this machine and every call out of the API that is not to its own stand-ins.

What the stand-ins enforce (`apps/api/src/scripts/load-fakes.ts`):

- **Resend**: 10 requests a second for the whole team, 429 with `retry-after` past it, and its
  256-character Idempotency-Key limit, and 409 for a used key with another body. The API's own pace is 8 a second (`RESEND_PER_SECOND`).
- **Whop**: 429 past `LOAD_WHOP_PER_SECOND` requests a second (default 20), the Bearer key, the
  pinned `api-version-date`, and an Idempotency-Key of 1 to 255 bytes. **20 a second is our
  guess, not Whop's number**: we have not found a published limit. Set it to the real one when known.
- Paying is `POST /pay` on the control port: the stand-in sends Whop's signed
  `payment.succeeded` webhook, three tries while the API answers 5xx. With `"webhook": false` the
  payment stands but its webhook is lost: practise `ops deposit:check` on it.

## Run it

```sh
createdb rip_load && DATABASE_URL=postgres://localhost:5432/rip_load pnpm --filter @rip/api seed

# The API, with the stand-ins loaded before it (from apps/api):
DATABASE_URL=postgres://localhost:5432/rip_load API_HOST=127.0.0.1 \
PAYMENTS_PROVIDER=whop WHOP_ENV=sandbox WHOP_API_KEY=load-fake-key-000 WHOP_ACCOUNT_ID=biz_loadtest \
WHOP_WEBHOOK_SECRET=load-fake-webhook-secret EMAIL_PROVIDER=resend RESEND_API_KEY=load-fake \
EMAIL_FROM=load@soak.test EMAIL_AUTH_PER_IP=1000000 LOG_LEVEL=warn OPS_SECRET=load-ops-secret-0000000000000000 \
  pnpm exec tsx --env-file-if-exists=../../.env --import ./src/scripts/load-fakes.ts src/server.ts

# The crowd (from apps/api): minutes, rippers, visitors, rampSeconds, signUpShare
export SOAK_URL=http://127.0.0.1:4000 LOAD_FAKES_URL=http://127.0.0.1:4011 OPS_SECRET=load-ops-secret-0000000000000000
pnpm exec tsx src/scripts/load.ts 10 300 1500 300 0.1   # the surge: 3x the peak, arriving over 5 minutes
pnpm exec tsx src/scripts/load.ts 5 300 1500 0 0.1      # the spike: all 1,800 in the same seconds
```

`EMAIL_AUTH_PER_IP` is raised because the whole crowd comes from one address here. `API_HOST`
is required: the secrets above are public, so the API must not listen beyond this machine.

## What it does not show

- The edge. There is no Worker in front of the API here, so every catalog read reaches the API
  (in production the edge answers them from its copy; signed-in players' too).
- Production's speed. The API, Postgres and the 1,800 simulated people share one machine, so
  latencies here are for comparing a change before and after, not production's
  (that is measured on the soak copy).
