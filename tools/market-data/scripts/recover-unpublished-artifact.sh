#!/usr/bin/env bash
# If a previous ingest uploaded market-data-v2 but push never landed it, extract that
# newer tree so the next default-branch run can publish it. Accept only unexpired
# artifacts from .github/workflows/market-data.yml on the default branch for
# schedule or workflow_dispatch. Skip leftovers whose generatedAt is not newer
# than the published baseline. Fail closed if a selected leftover fails validate-tree.
set -euo pipefail

: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID is required}"
: "${MARKET_RECOVERED_ROOT:?MARKET_RECOVERED_ROOT is required}"
: "${MARKET_DEFAULT_BRANCH:?MARKET_DEFAULT_BRANCH is required}"
BASELINE_MANIFEST="${MARKET_BASELINE_MANIFEST:-}"
ARTIFACT_NAME="${MARKET_ARTIFACT_NAME:-market-data-v2}"
WORKFLOW_PATH="${MARKET_WORKFLOW_PATH:-.github/workflows/market-data.yml}"
TOKEN="${GITHUB_TOKEN:-${GH_TOKEN:-}}"
VALIDATE_BIN="${MARKET_VALIDATE_BIN:-./node_modules/.bin/tsx}"

write_output() {
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    echo "$1=$2" >> "${GITHUB_OUTPUT}"
  fi
}

generated_at() {
  local manifest="$1"
  if [[ ! -f "${manifest}" ]]; then
    echo ""
    return 0
  fi
  node -e "const m=require(process.argv[1]); process.stdout.write(m.generatedAt||'')" "${manifest}"
}

run_allowed() {
  local run_id="$1"
  local run_json=""
  if [[ -n "${MARKET_WORKFLOW_RUNS_JSON:-}" ]]; then
    run_json="$(node -e '
const payload = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
const run = payload[process.argv[2]];
if (!run) process.exit(2);
process.stdout.write(JSON.stringify(run));
' "${MARKET_WORKFLOW_RUNS_JSON}" "${run_id}")" || return 1
  else
    if [[ -z "${TOKEN}" ]]; then
      echo "GITHUB_TOKEN required to inspect workflow runs" >&2
      exit 1
    fi
    run_json="$(GH_TOKEN="${TOKEN}" gh api "repos/${GITHUB_REPOSITORY}/actions/runs/${run_id}")"
  fi
  node -e '
const run = JSON.parse(process.argv[1]);
const workflowPath = process.argv[2];
const defaultBranch = process.argv[3];
const repo = process.argv[4];
const pathOk = run.path === workflowPath;
const branchOk = run.head_branch === defaultBranch;
const eventOk = run.event === "schedule" || run.event === "workflow_dispatch";
const repoOk = !run.repository || run.repository.full_name === repo || run.head_repository?.full_name === repo;
process.exit(pathOk && branchOk && eventOk && repoOk ? 0 : 1);
' "${run_json}" "${WORKFLOW_PATH}" "${MARKET_DEFAULT_BRANCH}" "${GITHUB_REPOSITORY}"
}

validate_recovered_tree() {
  local extract_dir="$1"
  local stage="${extract_dir}-validate"
  rm -rf "${stage}"
  mkdir -p "${stage}/data/market/v2"
  cp -a "${extract_dir}/." "${stage}/data/market/v2/"
  MARKET_TREE_ROOT="${stage}" "${VALIDATE_BIN}" tools/market-data/cli.ts validate-tree
}

baseline_generated=""
if [[ -n "${BASELINE_MANIFEST}" ]]; then
  baseline_generated="$(generated_at "${BASELINE_MANIFEST}")"
fi

list_json=""
if [[ -n "${MARKET_ARTIFACTS_JSON:-}" ]]; then
  list_json="$(cat "${MARKET_ARTIFACTS_JSON}")"
else
  if [[ -z "${TOKEN}" ]]; then
    echo "GITHUB_TOKEN required to list workflow artifacts" >&2
    exit 1
  fi
  list_json="$(GH_TOKEN="${TOKEN}" gh api "repos/${GITHUB_REPOSITORY}/actions/artifacts?name=${ARTIFACT_NAME}&per_page=50")"
fi

candidates="$(node -e '
const payload = JSON.parse(process.argv[1]);
const current = String(process.argv[2]);
const defaultBranch = process.argv[3];
const rows = (payload.artifacts || [])
  .filter((a) => a && a.expired !== true && a.workflow_run && String(a.workflow_run.id) !== current)
  .filter((a) => !a.workflow_run.head_branch || a.workflow_run.head_branch === defaultBranch)
  .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
for (const row of rows) {
  process.stdout.write(`${row.id}\t${row.workflow_run.id}\t${row.created_at}\n`);
}
' "${list_json}" "${GITHUB_RUN_ID}" "${MARKET_DEFAULT_BRANCH}")"

if [[ -z "${candidates}" ]]; then
  write_output found false
  write_output run_id ""
  write_output artifact_id ""
  exit 0
fi

tmpdir="$(mktemp -d)"
trap 'rm -rf "${tmpdir}"' EXIT

while IFS=$'\t' read -r artifact_id run_id created_at; do
  [[ -z "${artifact_id}" ]] && continue
  if ! run_allowed "${run_id}"; then
    echo "skipping artifact ${artifact_id} from run ${run_id}: not a default-branch market-data schedule/workflow_dispatch run" >&2
    continue
  fi
  zip_path="${tmpdir}/${artifact_id}.zip"
  extract_dir="${tmpdir}/${artifact_id}"
  mkdir -p "${extract_dir}"
  if [[ -n "${MARKET_ARTIFACT_ZIP_DIR:-}" ]]; then
    cp "${MARKET_ARTIFACT_ZIP_DIR}/${artifact_id}.zip" "${zip_path}"
  else
    GH_TOKEN="${TOKEN}" gh api "repos/${GITHUB_REPOSITORY}/actions/artifacts/${artifact_id}/zip" > "${zip_path}"
  fi
  unzip -q "${zip_path}" -d "${extract_dir}"
  recovered_generated="$(generated_at "${extract_dir}/manifest.json")"
  if [[ -z "${recovered_generated}" ]]; then
    continue
  fi
  if [[ -n "${baseline_generated}" && ! "${recovered_generated}" > "${baseline_generated}" ]]; then
    continue
  fi
  validate_recovered_tree "${extract_dir}"
  rm -rf "${MARKET_RECOVERED_ROOT}"
  mkdir -p "${MARKET_RECOVERED_ROOT}"
  cp -a "${extract_dir}/." "${MARKET_RECOVERED_ROOT}/"
  write_output found true
  write_output run_id "${run_id}"
  write_output artifact_id "${artifact_id}"
  echo "recovered unpublished ${ARTIFACT_NAME} artifact ${artifact_id} from run ${run_id} (${created_at})"
  exit 0
done <<< "${candidates}"

write_output found false
write_output run_id ""
write_output artifact_id ""
