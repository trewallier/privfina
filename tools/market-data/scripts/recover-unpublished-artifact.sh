#!/usr/bin/env bash
# If a previous ingest uploaded market-data-v2 but push never landed it, extract that
# newer tree so the next default-branch run can publish it. Skip expired artifacts and
# any leftover whose generatedAt is not newer than the published baseline.
set -euo pipefail

: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID is required}"
: "${MARKET_RECOVERED_ROOT:?MARKET_RECOVERED_ROOT is required}"
BASELINE_MANIFEST="${MARKET_BASELINE_MANIFEST:-}"
ARTIFACT_NAME="${MARKET_ARTIFACT_NAME:-market-data-v2}"
TOKEN="${GITHUB_TOKEN:-${GH_TOKEN:-}}"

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
const rows = (payload.artifacts || [])
  .filter((a) => a && a.expired !== true && a.workflow_run && String(a.workflow_run.id) !== current)
  .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
for (const row of rows) {
  process.stdout.write(`${row.id}\t${row.workflow_run.id}\t${row.created_at}\n`);
}
' "${list_json}" "${GITHUB_RUN_ID}")"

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
