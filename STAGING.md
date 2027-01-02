# Staging

`staging.ripwildcard.com` and `api-staging.ripwildcard.com`, for security testing signed in. Own
Workers, container, secrets and database. Payments use Whop's sandbox, payouts and ID checks are
fake, and no email is sent (emails are only written to the Worker's log).

The API refuses to start on staging with live Whop, production's Whop business, an email key, or a
database other than `STAGING_DATABASE_HOST`. Never copy anything from `prod.env` into `staging.env`.

Run everything from the repo's root, in bash or zsh. You need `jq`, Docker running, and
`pnpm exec wrangler login` on the Cloudflare account that has ripwildcard.com.

## 1. Neon branch

Branch from the synthetic `dev` branch. **Never from `production`:** a branch copies its parent's
data, so real players would be on staging. (No `dev`? Make a new Neon project, leave out
`--parent`, and use that project's id.) Staging then gets its own empty database and its own role.
(The role's output is hidden because it shows the password.)

```sh
export NEON_PROJECT_ID=<the project with dev>
pnpm exec neon login
pnpm exec neon branches list
pnpm exec neon branches create --name staging --parent dev --no-secrets
pnpm exec neon roles create --branch staging --name staging_app > /dev/null
pnpm exec neon databases create --branch staging --name wildcard_staging --owner-name staging_app
```

Make the settings file. This puts the connection string and fresh random secrets straight into it:

```sh
mkdir -p ~/.config/wildcard
( umask 077; cat > ~/.config/wildcard/staging.env <<EOF_ENV
DATABASE_URL='$(pnpm -s exec neon connection-string staging --role-name staging_app --database-name wildcard_staging --pooled)'
SESSION_SECRET='$(openssl rand -hex 32)'
SEED_ENCRYPTION_KEY='$(openssl rand -base64 32)'
ORIGIN_SECRET='$(openssl rand -hex 32)'
OPS_SECRET='$(openssl rand -hex 32)'
WHOP_API_KEY=''
WHOP_WEBHOOK_SECRET=''
STAGING_MEMBER_EMAIL='member@staging.ripwildcard.com'
STAGING_MEMBER_PASSWORD='$(openssl rand -hex 16)'
STAGING_ADMIN_EMAIL='admin@staging.ripwildcard.com'
STAGING_ADMIN_PASSWORD='$(openssl rand -hex 16)'
EOF_ENV
)
```

Print the host (only the host), and put it in place of `REPLACE_ME` for `STAGING_DATABASE_HOST` under
`env.staging` in `apps/api/deploy/wrangler.jsonc`:

```sh
( . ~/.config/wildcard/staging.env; node -p 'new URL(process.argv[1]).hostname' "$DATABASE_URL" )
```

## 2. Whop sandbox

In Whop's **sandbox** dashboard (a separate account from the live one):

1. Put the sandbox business id (`biz_…`) in place of `REPLACE_ME` for `WHOP_ACCOUNT_ID`, in the same file.
2. Make an API key, and a webhook to `https://api-staging.ripwildcard.com/webhooks/whop` with the same
   events and API version as the live one.
3. Put the key and the webhook's secret (`ws_…`) in `~/.config/wildcard/staging.env`.

No sandbox account? Set `"PAYMENTS_PROVIDER": "fake"` and delete the `WHOP_ACCOUNT_ID` line, both under
`env.staging`. Deposits then succeed at once and Whop's checkout isn't tested.

## 3. Secrets

Sends only these names, to the staging Worker (made here if it's the first time):

```sh
( set -a; . ~/.config/wildcard/staging.env; set +a; cd apps/api/deploy
  jq -n 'env | {DATABASE_URL, SESSION_SECRET, SEED_ENCRYPTION_KEY, ORIGIN_SECRET, OPS_SECRET, WHOP_API_KEY, WHOP_WEBHOOK_SECRET}
    | with_entries(select(.value != null and .value != ""))' |
    pnpm exec wrangler secret bulk --env staging )
```

`--env staging` matters: without it, Wrangler writes to production. Deploy again after changing a secret.

## 4. Packs and test accounts

Migrates the empty database, stocks the packs, then makes the member ($1,000 of play money) and the admin:

```sh
( set -a; . ~/.config/wildcard/staging.env
  ENVIRONMENT=staging NODE_ENV=development EMAIL_PROVIDER=console SPOT_PRICES=off
  PAYMENTS_PROVIDER=fake PAYOUTS_PROVIDER=fake WHOP_ENV=sandbox
  STAGING_DATABASE_HOST=<the host from step 1>
  IMAGE_BASE_URL=https://img.ripwildcard.com/bottles
  set +a
  pnpm db:seed && pnpm --filter @rip/api seed:staging )
```

To change the passwords, edit them in `staging.env` and run this again. It also signs both accounts out.

## 5. Deploy and DNS

```sh
tools/deploy/staging.sh
```

There are no DNS records to add: both hosts are Workers custom domains, so the deploy makes their
records and certificates. If it says a record already exists for either name, delete that record in
Cloudflare → ripwildcard.com → DNS and deploy again. A new certificate can take a few minutes; if the
script gives up waiting, run it again. Then check:

```sh
dig +short staging.ripwildcard.com api-staging.ripwildcard.com
curl -s https://api-staging.ripwildcard.com/health/ready
```

Sign in at https://staging.ripwildcard.com with the member's email and password: no code is asked for.
Then make one deposit with a Whop test card. **Sandbox payments here are not proven until you have.**

## For the testers

- Scope: these two hosts only. The site links to ripwildcard.com for terms, privacy and support, and
  loads pictures from img.ripwildcard.com. Those are production.
- Give them the member and admin logins. The admin role only shows hidden categories: there is no
  admin screen. Every real admin action takes `OPS_SECRET`, so share it only if `/ops/run` is in scope.
- **The sign-in code is off** (`DISABLE_NEW_DEVICE_EMAIL_CODE`), for an existing account with its right
  password. Production asks for a code at every email sign-in, so its absence here isn't a finding.
  A wrong password still leads to the code screen, as in production. To test codes, set the flag to
  `"false"`, deploy, and read codes in Workers Logs (`wildcard-api-staging`).
- Sign-up is invite-only. To let them test it, `OPS_URL=https://api-staging.ripwildcard.com OPS_SECRET=…
  pnpm --filter @rip/api ops invite:add <email>`; the code is in the log.
- No scheduled jobs run: no repricing, payout retries or missed-webhook checks.
- Google, Apple and address search are off. Location rules apply by IP, so test from a US state that's allowed.

## Take it down

```sh
( cd apps/web/deploy && pnpm exec wrangler delete --env staging )
( cd apps/api/deploy && pnpm exec wrangler delete --env staging )
pnpm exec neon branches delete staging
```

Check that each prompt names a `-staging` Worker. Then delete the sandbox key and `~/.config/wildcard/staging.env`.
In Cloudflare → Containers, delete the container `wildcard-staging-api` if it is still listed.
