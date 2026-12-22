#!/usr/bin/env bash

warn_new_payload_migrations() {
  local threshold=$1
  local tip=${2:-}
  local base paths path untracked
  local -a migrations=()
  local count=0

  base=$(git merge-base refs/remotes/origin/main "${tip:-HEAD}" 2>/dev/null) || return 0
  paths=$(git -c core.quotePath=false diff --name-only --no-renames --diff-filter=A "$base" ${tip:+"$tip"} -- src/migrations/) || return 0

  if [[ -z $tip ]]; then
    untracked=$(git -c core.quotePath=false ls-files --others --exclude-standard -- src/migrations/) || return 0
    while IFS= read -r path; do
      if [[ -n $path ]] && ! git cat-file -e "$base:$path" 2>/dev/null; then
        paths+=$'\n'"$path"
      fi
    done <<< "$untracked"
  fi

  while IFS= read -r path; do
    if [[ $path =~ ^src/migrations/[0-9]{8}_[0-9]{6}(_[^/]+)?\.ts$ ]]; then
      migrations+=("$path")
      count=$((count + 1))
    fi
  done <<< "$paths"

  if (( count >= threshold )); then
    {
      printf 'Warning: Found %d new Payload migration(s):\n' "$count"
      printf '  %s\n' "${migrations[@]}"
      printf 'Usually add at most one new migration per PR. If more are needed, explain why in the PR.\n'
    } >&2
  fi
}
