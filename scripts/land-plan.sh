#!/usr/bin/env bash
set -eo pipefail

base=$1
out=$2
tools=$(dirname "$0")
changed=$(git diff -z --no-renames --name-only "$base...HEAD" | tr '\0' '\n')
echo "Changed against $base:"
echo "$changed"
mods=$(node --input-type=module -e "const { findModules } = await import('./scripts/modules.mjs'); for (const m of findModules()) if (m.lang === 'ts') console.log(m.dir)" | awk '{ print length, $0 }' | sort -rn | cut -d' ' -f2-)
desk=()
pkgs=()
every=false
present() {
  while IFS= read -r one; do if [ -f "$one" ]; then printf '%s\n' "$one"; fi; done
}
pkg() {
  if [ -f "$1/package.json" ] && jq -e .scripts.test "$1/package.json" >/dev/null; then pkgs+=("$1"); fi
}
while IFS= read -r f; do
  [ -n "$f" ] || continue
  case "$f" in
    pnpm-lock.yaml | package.json | apps/desktop/package.json | apps/desktop/*.config.ts | apps/desktop/test/loads.ts | apps/desktop/test/chat-places.ts | apps/desktop/test/effects/jsdom-layout.ts | apps/desktop/src/lib/backend-ports.ts) every=true ;;
  esac
  case "$f" in
    apps/desktop/src/* | apps/desktop/test/*)
      m=$(while IFS= read -r d; do case "$f" in "$d"/*) echo "$d"; break ;; esac; done <<<"$mods")
      if [ -n "$m" ]; then desk+=("${m#apps/desktop/}")
      elif [[ "$f" == *.test.ts ]]; then desk+=("${f#apps/desktop/}")
      else s=${f#apps/desktop/}; desk+=("${s%.*}"); fi ;;
    packages/* | services/*) pkg "$(cut -d/ -f1-2 <<<"$f")" ;;
  esac
done <<<"$changed"
reached=$(node "$tools/neighbour-tests.mjs" packages <<<"$changed")
while IFS= read -r p; do
  [ -z "$p" ] || pkg "$p"
done <<<"$reached"
pkg services/sync
parts=()
scans=$(node "$tools/neighbour-tests.mjs" scans)
guards='git fetch -q --depth=1 origin "$GITHUB_SHA"
git show "$GITHUB_SHA:scripts/guard-failures.mjs" >"$RUNNER_TEMP/guard-failures.mjs"
node "$RUNNER_TEMP/guard-failures.mjs" landcheck'
if [ "$every" = true ]; then
  echo "::notice::This change touches the test setup, so every desktop test runs; a test that also fails on the base does not fail the landing."
  parts+=("$(jq -nc --arg cmd "$guards --all" '{name: "desktop (all)", cmd: $cmd}')")
elif [ ${#desk[@]} -gt 0 ]; then
  mapfile -t desk < <(printf '%s\n' "${desk[@]}" | sort -u)
  parts+=("$(jq -nc --arg cmd "pnpm --filter @orden/desktop exec vitest run --passWithNoTests $(printf '%q ' "${desk[@]}")" '{name: "desktop", cmd: $cmd}')")
fi
if [ "$every" != true ]; then
  parts+=("$(jq -nc --arg cmd "$guards" '{name: "desktop guards", cmd: $cmd}')")
  near=$({ node "$tools/neighbour-tests.mjs" list <<<"$changed" && sed -n 's#^apps/desktop/##p' <<<"$scans"; } | sort -u)
  of=$((($(grep -c . <<<"$near" || true) + 249) / 250))
  for ((i = 0; i < of; i++)); do
    files=$(awk -v of="$of" -v i="$i" 'NR % of == i' <<<"$near" | while IFS= read -r one; do printf '%q ' "$one"; done)
    parts+=("$(jq -nc --arg name "desktop neighbours $((i + 1))/$of" --arg cmd "$guards $files" '{name: $name, cmd: $cmd}')")
  done
fi
for p in $(printf '%s\n' "${pkgs[@]}" | sort -u); do
  parts+=("$(jq -nc --arg name "$p" --arg cmd "pnpm --filter ./$p test" '{name: $name, cmd: $cmd}')")
done
elsewhere='f='
for p in $(grep -oE '^(packages|services)/[^/]+' <<<"$scans" | sort -u); do
  [[ " ${pkgs[*]} " == *" $p "* ]] && continue
  files=$(grep "^$p/" <<<"$scans" | while IFS= read -r one; do printf '%q ' "${one#"$p"/}"; done)
  elsewhere+="
pnpm --filter ./$p exec vitest run --passWithNoTests $files|| f=\"\$f $p\""
done
if [ "$elsewhere" != 'f=' ]; then
  elsewhere+='
echo "FAILED PACKAGES:${f:- none}"
[ -z "$f" ]'
  parts+=("$(jq -nc --arg cmd "$elsewhere" '{name: "package scans", cmd: $cmd}')")
fi
parts+=("$(jq -nc '{name: "check", cmd: "pnpm check"}')")
if grep -qxE 'packaging/engine\.sha256|scripts/engine-signed\.sh' <<<"$changed"; then
  parts+=("$(jq -nc '{name: "engine signed", cmd: "bash scripts/engine-signed.sh"}')")
fi
lint=$({ echo "$changed"; git diff -z --name-only "$base~30" "$base" | tr '\0' '\n'; } | { grep -E '\.(ts|svelte|js|mjs|cjs)$' || true; } | sort -u | present |
  while IFS= read -r one; do printf '%q ' "$one"; done)
rules=$(if [ -f eslint.config.js ]; then sed -nE "s#.* from '\./([^']+)'.*#\1#p" eslint.config.js; fi)
if grep -qE '^(eslint\.config\.js|pnpm-lock\.yaml|(.*/)?module\.json|(.*/)?package\.json|(.*/)?tsconfig[^/]*\.json)$' <<<"$changed" ||
  grep -qxFf <(printf '%s' "$rules") <<<"$changed"; then lint=.; fi
budgets='f=
bash scripts/static.sh || f="$f static"
node scripts/ios-app.mjs --plists || f="$f ios-plists"
(cd apps/desktop && pnpm exec vitest run test/weight.test.ts) || f="$f budgets"'
[ -z "$lint" ] || budgets+="
NODE_OPTIONS=--max-old-space-size=12288 pnpm exec eslint $lint || f=\"\$f eslint\""
budgets+='
echo "FAILED STEPS:${f:- none}"
[ -z "$f" ]'
parts+=("$(jq -nc --arg cmd "$budgets" '{name: "budgets", cmd: $cmd}')")
android=$(bash "$tools/android-touched.sh" "$base...HEAD")
json=$(printf '%s\n' "${parts[@]}" | jq -sc --argjson android "$android" '{parts: ., android: $android}')
echo "Parts: $(jq -r '.parts | map(.name) | join(", ")' <<<"$json")"
echo "Android build: $android"
echo "$json" >"$out"
