#!/usr/bin/env bash
set -Eeuo pipefail

repo_dir=/ssd/10ms_cx_digital_crm
repo_name=ismail977-cyber/employee-profile-portal
state_dir=${STATE_DIRECTORY:-/var/lib/employee-profile-portal-deploy}
state_file="$state_dir/deployed-sha"

mkdir -p "$state_dir"
exec 9>"$state_dir/deploy.lock"
flock -n 9 || exit 0

cd "$repo_dir"

if [[ "$(git branch --show-current)" != main ]]; then
  echo "Refusing to deploy: checkout is not on main." >&2
  exit 1
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Refusing to deploy: tracked working-tree changes are present." >&2
  exit 1
fi

git fetch --quiet origin main
target_sha=$(git rev-parse refs/remotes/origin/main)
current_sha=$(git rev-parse HEAD)
deployed_sha=$(cat "$state_file" 2>/dev/null || true)

if [[ "$target_sha" == "$current_sha" && "$target_sha" == "$deployed_sha" ]]; then
  exit 0
fi

if ! git merge-base --is-ancestor "$current_sha" "$target_sha"; then
  echo "Refusing to deploy: origin/main is not a fast-forward from this checkout." >&2
  exit 1
fi

latest_runs=$(gh run list \
  --repo "$repo_name" \
  --branch main \
  --limit 50 \
  --json headSha,status,conclusion)
run_state=$(jq -r --arg sha "$target_sha" \
  '[.[] | select(.headSha == $sha)][0] // empty | [.status // "", .conclusion // ""] | @tsv' \
  <<<"$latest_runs")

if [[ -z "$run_state" ]]; then
  echo "No GitHub Actions build is recorded for $target_sha yet; waiting."
  exit 0
fi

IFS=$'\t' read -r run_status run_conclusion <<<"$run_state"
if [[ "$run_status" != completed || "$run_conclusion" != success ]]; then
  echo "GitHub Actions for $target_sha is $run_status/$run_conclusion; waiting."
  exit 0
fi

git merge --ff-only "$target_sha"
docker compose \
  -f docker-compose.yml \
  -f docker-compose.server.yml \
  up -d --build

printf '%s\n' "$target_sha" >"$state_file.tmp"
mv "$state_file.tmp" "$state_file"
echo "Deployed $target_sha."
