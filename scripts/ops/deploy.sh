#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/common.sh"
: "${DEPLOY_IMAGE_TAG:?Use the exact tested commit SHA as DEPLOY_IMAGE_TAG}"
[[ "$DEPLOY_IMAGE_TAG" =~ ^[a-f0-9]{40}$ ]] || ops_die 'Image tag must be a full commit SHA.'
rollback_sha="${ROLLBACK_IMAGE_SHA:-}"
if [[ -n "$rollback_sha" ]]; then
  [[ "$rollback_sha" == "$DEPLOY_IMAGE_TAG" && "$rollback_sha" =~ ^[a-f0-9]{40}$ ]] \
    || ops_die 'Rollback image SHA must match the requested full image tag.'
  [[ "${INITIALIZE_CANONICAL_DATA:-false}" == false ]] \
    || ops_die 'Canonical data initialization is disabled during rollback.'
fi
initialize="${INITIALIZE_CANONICAL_DATA:-false}"
[[ "$initialize" == true || "$initialize" == false ]] || ops_die 'Deployment flags must be true or false.'
: "${RUSUTSU_SETTINGS_B64:?GitHub API token settings are required}"
case "${APP_CONTAINER_NAME:-}" in
  ''|gelande-lab-pro-app|gelande-lab-sta-app) ;;
  *) ops_die 'Unexpected app container name.' ;;
esac
unset APP_IMAGE
initialize_operations
command -v flock >/dev/null 2>&1 || ops_die 'flock is required for deployment.'
exec 9>"${RUSUTSU_OPS_STATE_DIR:-$OPS_SHARED_STATE_DIR}/deploy.lock"
flock -w 600 9 || ops_die 'Timed out waiting for the shared deployment lock.'
worker_stage=''
trap 'rm -f -- "$OPS_STATE_DIR/pending.env.sh" "$OPS_STATE_DIR/pending.env.sh.tmp"; [[ -z "$worker_stage" ]] || rm -f -- "$worker_stage"' EXIT
worker_override="$OPS_STATE_DIR/map-sw.js"
command -v curl >/dev/null 2>&1 || ops_die 'curl is required for deployment worker health checks.'
if [[ -n "$rollback_sha" ]]; then
  [[ -f "$worker_override" && ! -L "$worker_override" && -s "$worker_override" ]] \
    || ops_die 'Rollback refused because the private compatible map worker override is missing.'
  grep -Fq 'RUSUTSU_MAP_SW_ROLLBACK_COMPATIBLE' "$worker_override" \
    || ops_die 'Rollback refused because the private map worker override is not compatible.'
  export RUSUTSU_MAP_SW_OVERRIDE="$worker_override"
else
  if [[ -e "$worker_override" || -L "$worker_override" ]]; then
    [[ -f "$worker_override" && ! -L "$worker_override" ]] \
      || ops_die 'Private map worker override path must be a regular file.'
  fi
  uploaded_worker="$DEPLOY_TARGET/public/map-sw.js"
  [[ -f "$uploaded_worker" && ! -L "$uploaded_worker" && -s "$uploaded_worker" ]] \
    || ops_die 'Uploaded public/map-sw.js is missing or invalid.'
  grep -Fq 'RUSUTSU_MAP_SW_ROLLBACK_COMPATIBLE' "$uploaded_worker" \
    || ops_die 'Uploaded public/map-sw.js is not a compatible map worker.'
  worker_stage="$(mktemp "$OPS_STATE_DIR/map-sw.js.stage.XXXXXX")"
  install -m 0644 -- "$uploaded_worker" "$worker_stage"
  export RUSUTSU_MAP_SW_OVERRIDE="$worker_stage"
fi
image_repository="${APP_IMAGE_REPOSITORY:-ghcr.io/babcs2035/gelande-lab}"
case "$image_repository" in
  ghcr.io/babcs2035/gelande-lab|ghcr.io/babcs2035/gelande-lab-staging) ;;
  *) ops_die 'Unexpected app image repository.' ;;
esac
if [[ -n "$rollback_sha" ]]; then
  [[ -n "$OPS_IMAGE" ]] || ops_die 'No app container is available to verify the rollback.'
  image_repository="$(ops_node deployment-image.ts rollback-repository "$rollback_sha" /operations)"
fi
export APP_IMAGE="$image_repository:$DEPLOY_IMAGE_TAG"
docker pull "$APP_IMAGE" >/dev/null
OPS_IMAGE="$APP_IMAGE"
# Keep a verified rollback image record before any container is replaced.
previous_record="$OPS_STATE_DIR/deployed-image.json"
if [[ -e "$previous_record" || -L "$previous_record" ]]; then
  [[ -f "$previous_record" && ! -L "$previous_record" ]] || ops_die 'Successful deployment record is not a regular file.'
  if [[ -n "$rollback_sha" ]]; then
    rollback_image="$(docker image inspect --format "$OPS_IMAGE_INSPECT_FORMAT" "$APP_IMAGE")"
    ops_node deployment-image.ts verify-rollback-target "$rollback_sha" /operations "$rollback_image"
  else
    recorded_id="$(ops_node deployment-image.ts recorded-image-id /operations)"
    running_id="$(docker inspect --format '{{.Image}}' "$OPS_APP_CONTAINER" 2>/dev/null || printf '%s' "$recorded_id")"
    if ! recorded_image="$(docker image inspect --format "$OPS_IMAGE_INSPECT_FORMAT" "$recorded_id" 2>/dev/null)"; then
      recorded_ref="$(ops_node deployment-image.ts recorded-image-ref /operations)"
      docker pull "$recorded_ref" >/dev/null
      recorded_image="$(docker image inspect --format "$OPS_IMAGE_INSPECT_FORMAT" "$recorded_id")"
    fi
    ops_node deployment-image.ts verify-before-switch "$DEPLOY_IMAGE_TAG" /operations "$running_id" "$recorded_image"
  fi
  cp -- "$previous_record" "$OPS_STATE_DIR/previous-image.json.tmp"
  mv -- "$OPS_STATE_DIR/previous-image.json.tmp" "$OPS_STATE_DIR/previous-image.json"
else
  [[ -z "$rollback_sha" ]] || ops_die 'Rollback refused because no successful deployment record exists.'
  rm -f -- "$OPS_STATE_DIR/previous-image.json"
fi
# Read existing settings privately; never print DB/OAuth credentials.
if docker inspect --format '{{.Id}}' "$OPS_DB_CONTAINER" "$OPS_APP_CONTAINER" >/dev/null 2>&1; then
  docker inspect "$OPS_DB_CONTAINER" "$OPS_APP_CONTAINER" | ops_node prepare-environment.ts
else
  saved_runtime="$OPS_STATE_DIR/runtime.env.sh"
  if [[ ! -f "$saved_runtime" && "$OPS_APP_SERVICE" == app-sta ]]; then
    saved_runtime="$OPS_SHARED_STATE_DIR/runtime.env.sh"
  fi
  [[ -f "$saved_runtime" && ! -L "$saved_runtime" ]] || ops_die 'Saved deployment settings are required to start missing containers.'
  (
    source "$saved_runtime"
    for key in COMPOSE_PROJECT_NAME POSTGRES_VOLUME POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB PRODUCTION_DATABASE_URL APP_PORT DB_PORT \
      AUTH_TRUST_HOST AUTH_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET ADMIN_EMAILS API_BEARER_TOKEN CRAWLER_API_TOKEN \
      OPENAI_API_KEY COMMUNITY_MODERATION_URL COMMUNITY_MODERATION_TOKEN COMMUNITY_MODERATION_MODEL CONTRIBUTION_TRUST_PROXY CRAWLER_ARTIFACT_RETENTION_DAYS \
      INSTAGRAM_GRAPH_USER_ID INSTAGRAM_GRAPH_TOKEN INSTAGRAM_GRAPH_CALLS_PER_HOUR \
      FACEBOOK_GRAPH_TOKEN FACEBOOK_GRAPH_CALLS_PER_HOUR THREADS_GRAPH_TOKEN THREADS_GRAPH_CALLS_PER_HOUR; do
      printf '%s=%s\0' "$key" "${!key:-}"
    done
  ) | ops_node prepare-environment.ts --saved-runtime
fi
unset RUSUTSU_SETTINGS_B64
source "$OPS_STATE_DIR/pending.env.sh"
[[ "$COMPOSE_PROJECT_NAME" == "$OPS_PROJECT" ]] || ops_die 'Existing Compose project changed during deployment.'
docker volume inspect "$POSTGRES_VOLUME" >/dev/null
compose config --quiet
compose config --format json | ops_node validate-production-config.ts
# 停止中でも，検証済みの volume を持つ既存 DB コンテナを再利用する．
db_running="$(docker inspect --format '{{.State.Running}}' "$OPS_DB_CONTAINER" 2>/dev/null || true)"
if [[ -z "$db_running" ]]; then
  docker run --rm --network none --user 0 \
    --mount "type=volume,source=$POSTGRES_VOLUME,target=/data,readonly" \
    --entrypoint sh "$OPS_IMAGE" -c 'test "$(cat /data/PG_VERSION)" = 16' \
    || ops_die 'The saved volume does not contain PostgreSQL 16 data.'
fi
if [[ "$db_running" != true ]]; then
  compose up -d --wait --no-recreate db
fi
# 既存 app の停止前に，新しい app の接続設定で既存 DB に接続できることを確かめる．
compose run --rm --no-deps --entrypoint node "$OPS_APP_SERVICE" scripts/ops/check-existing-database.ts
# Prepare the app-owned artifact volume without touching the database volume.
compose run --rm --no-deps --user 0 --entrypoint node "$OPS_APP_SERVICE" scripts/ops/prepare-artifact-directories.ts /app/var/crawler-artifacts
if [[ -n "$worker_stage" ]]; then
  mv -fT -- "$worker_stage" "$worker_override"
  worker_stage=''
  export RUSUTSU_MAP_SW_OVERRIDE="$worker_override"
fi
# Stop the Compose scheduler left behind as an orphan by older deployments.
legacy_scheduler=gelande-lab-crawl-latest-scheduler
if [[ "$OPS_APP_SERVICE" == app && "$(docker container inspect --format '{{.State.Running}}' "$legacy_scheduler" 2>/dev/null || true)" == true ]]; then
  # The daemon parses the ps output to collect PIDs, so the format must include
  # a PID column; without it `docker top` always fails with "Couldn't find PID
  # field in ps output".
  legacy_processes="$(docker top "$legacy_scheduler" -eo pid,args)"
  if [[ "$legacy_processes" == *runCrawlLatestBatch.ts* ]]; then
    echo 'The legacy crawler is still running. Retry deployment after its batch finishes.' >&2
    exit 1
  fi
  docker stop --time 30 "$legacy_scheduler" >/dev/null
fi
compose stop "$OPS_APP_SERVICE"
if [[ "$OPS_APP_SERVICE" == app && -z "$rollback_sha" ]]; then
  compose run --rm --no-deps app node node_modules/prisma/build/index.js migrate deploy
  if [[ "$initialize" == true ]]; then
    compose run --rm --no-deps app node --import tsx scripts/importCanonicalDataDocuments.ts --initialize
    compose run --rm --no-deps app node --import tsx scripts/importSkiResortShortNames.ts --initialize
  fi
  # Validate and cut over existing map data before the app resumes. The migration
  # compares the captured hashes again under table locks and is idempotent.
  compose run --rm --no-deps app node --import tsx src/private/scripts/migrateCanonicalMaps.ts --deploy
fi
# Canonical migration and document writes update their own features transactionally.
# Recovery rebuilds use the existing CLI only after an operator-directed backup.
compose up -d --wait --wait-timeout 180 --no-deps "$OPS_APP_SERVICE"
local_base_path="$(compose exec -T "$OPS_APP_SERVICE" node --print 'require("./.next/routes-manifest.json").basePath')"
worker_urls=("http://127.0.0.1:${APP_PORT:-3000}${local_base_path}/map-sw.js")
# ステージングの公開オリジンは認証で保護されている．
if [[ "$OPS_APP_SERVICE" == app ]]; then
  compose exec -T "$OPS_APP_SERVICE" node scripts/ops/check-readiness.ts "$API_BASE_URL"
  worker_urls+=("${API_BASE_URL%/}/map-sw.js")
fi
for worker_url in "${worker_urls[@]}"; do
  curl --fail --silent --show-error --max-time 10 "$worker_url" \
    | cmp -s - "$worker_override" \
    || ops_die 'Served map worker differs from the pinned private override.'
done
# Record the requested image only after startup and readiness checks pass.
image_id="$(docker image inspect --format '{{.Id}}' "$APP_IMAGE")"
image_digest="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$APP_IMAGE" | awk -v prefix="$image_repository@" 'index($0, prefix) == 1 { print substr($0, length(prefix) + 1); exit }')"
running_container="$(compose ps -q "$OPS_APP_SERVICE")"
[[ -n "$running_container" ]] || ops_die 'Running Compose app container could not be identified.'
if [[ -n "${APP_CONTAINER_NAME:-}" && "$(docker inspect --format '{{.Name}}' "$running_container")" != "/$APP_CONTAINER_NAME" ]]; then
  ops_die 'The running app container does not have the requested name.'
fi
running_image_id="$(docker inspect --format '{{.Image}}' "$running_container")"
[[ "$image_id" =~ ^sha256:[a-f0-9]{64}$ && "$image_digest" =~ ^sha256:[a-f0-9]{64}$ && "$running_image_id" == "$image_id" ]] \
  || ops_die 'Successful deployment image identity could not be verified.'
ops_node deployment-image.ts record "$DEPLOY_IMAGE_TAG" "$image_id" "$image_digest" /operations "$image_repository"
mv "$OPS_STATE_DIR/pending.env.sh" "$OPS_STATE_DIR/runtime.env.sh"
printf '%s\n' "$DEPLOY_IMAGE_TAG" > "$OPS_STATE_DIR/deployed-image-sha"
printf '%s\n' 'Deployment completed; database and application checks passed.'
