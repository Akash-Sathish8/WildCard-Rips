#!/usr/bin/env bash
# Start CI's Postgres on localhost:5432 (user and password "postgres") and wait until it answers.
# A step, not a `services:` container: GitHub pulls a service's image from one registry, three times
# within seconds, and fails the job. Docker Hub (2026-12-16) and then AWS's mirror (2026-12-27) both
# rate-limited its shared runners. These all serve the same official image, so try each, then wait.
set -euo pipefail

images=(
  mirror.gcr.io/library/postgres:16
  public.ecr.aws/docker/library/postgres:16
  docker.io/library/postgres:16
)
rounds=5
wait="${PULL_WAIT_SECONDS:-15}"

image=""
for ((round = 1; round <= rounds; round++)); do
  for candidate in "${images[@]}"; do
    if timeout 180 docker pull --quiet "$candidate"; then image="$candidate"; break 2; fi
    echo "Could not pull $candidate (round $round of $rounds)" >&2
  done
  ((round == rounds)) || sleep $((wait * round))
done
[ -n "$image" ] || { echo "No registry would serve the Postgres image." >&2; exit 1; }

docker run --detach --name ci-postgres --publish 5432:5432 \
  --env POSTGRES_USER=postgres --env POSTGRES_PASSWORD=postgres "$image" >/dev/null

# Over TCP: while it sets itself up, the image runs a temporary server on the socket only.
for ((i = 0; i < 60; i++)); do
  if docker exec ci-postgres pg_isready --quiet --host 127.0.0.1 --username postgres; then
    echo "Postgres is ready ($image)"
    exit 0
  fi
  sleep 1
done
echo "Postgres did not start:" >&2
docker logs ci-postgres >&2
exit 1
