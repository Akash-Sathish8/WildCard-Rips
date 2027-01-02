# Release from Actions

Until rehearsal and cutover, keep using the [local release instructions](../CLAUDE.md).
Only one publisher may run. Pause local deploys for a coordinated cutover and confirm
who controls the three Workers, their domains and backup access. The local
`freeze.sh` does not stop Actions. For a freeze, also set the repository variable
`DEPLOY_FREEZE_UNTIL` to when it ends, in UTC (`gh variable set DEPLOY_FREEZE_UNTIL --body 2026-12-21T19:00:00Z`):
Release refuses to start until then. Refuse approval of a run that had already started.

## Setup

Protect the GitHub environment `production` **before** adding credentials. Allow only
the selected branch `main`, no tags or PR refs. Require the release owner as reviewer.
Allow self-review so the owner can both start and approve the run. Check the Release
workflow and exact commit before approving.
Require the `ci` result on protected `main`. Keep other automatic publishers off.

Set these five secrets only in that environment. Leave API runtime secrets in Cloudflare.

| Secret | Scope |
|---|---|
| `PRODUCTION_CLOUDFLARE_API_TOKEN` | Production account only. [Workers Editor](https://developers.cloudflare.com/workers/authorization/workers/) on the existing `wildcard-api`, `wildcard-app` and `wildcard-redirect`, plus Workers Containers Write for the managed registry. Keep existing custom domains in place. Route changes need separate Workers Routes Write for the affected zone. |
| `VITE_MAPKIT_TOKEN` | Public browser token restricted to the production web origin. |
| `SIGNIN_LOGINS` | Four distinct demo login names separated by commas, in iPhone, Mac, Android, desktop order. |
| `SIGNIN_PASSWORD` | Shared password for just those four demo accounts. Verify their demo restrictions before use. |
| `THREE_READ_TOKEN` | Fine-grained GitHub token with Contents read on the private asset repository only. |

The only environment variable to configure is `THREE_REPOSITORY` (`owner/repo` of that
private repository). Actions supplies its own read-only token for this repository's
contents and CI artifacts. The Worker configs supply the Cloudflare account ID.

## Prepare the 3D files

Use a private GitHub repository for release assets. Each distinct manifest gets one
release. On the machine with the finished models and stills, from the project root,
use a fresh folder so the archive contains just this manifest's files. Set
`THREE_REPOSITORY` locally and use a maintainer login for the upload.

```sh
set -eu
dir=$(mktemp -d)
pnpm --filter @rip/web three:assets push "$dir/store"
pnpm --filter @rip/web three:assets check
manifest=$(shasum -a 256 apps/web/scripts/three-assets.json | cut -d' ' -f1)
tar -cf "$dir/store.tar" -C "$dir/store" .
gh api "repos/$THREE_REPOSITORY" | jq -e '.private == true' >/dev/null || exit 1
gh release create "three-$manifest" "$dir/store.tar" --repo "$THREE_REPOSITORY" --title "3D $manifest" --notes "Web build inputs"
```

Commit the updated manifest with the model changes. Reuse an existing release for
an unchanged manifest. Keep older releases. This covers new models before publication.
The build checks every listed hash and size and fails if any required file is absent.

## Rehearse and publish

Leave **Skip keeping previous assets** unchecked unless the broken site blocks fetching its files for a repair.
Open tabs may need a reload. All checks still run and the new build publishes its asset list.

1. Wait for push CI on the current `main` commit. CI retains the tested Linux image
   for seven days. Rerun CI on that commit if the artifact expired.
2. In Actions → Release → Run workflow, choose `main` and leave **Publish** unchecked.
   This uses real provider scripts and signs into the live API through a local HTTPS
   Worker. It reads both prior web versions and publishes nothing. The Safari checks
   use Playwright WebKit profiles. Include real phones in the launch checks.
3. Verify stale and concurrent runs and recovery with the release owner before cutover.
   Check the release window and API mode. To publish, run again with **Publish** checked
   and approve the exact SHA. Release checks the tip before publishing the API and
   again before web. Once web deploys, it finishes the redirect and live checks
   even if `main` moves.
4. Check the run summary, Worker versions, readiness SHA and sign-in result. On a web
   failure the workflow restores the recorded web and redirect versions it attempted
   and tests sign-in again. If the runner stopped, check both versions and restore
   each affected Worker by its recorded version ID. Always repair API and schema
   forward through a tested commit on `main`.
