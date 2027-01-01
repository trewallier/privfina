#!/usr/bin/env bash
# Extract a skip-decompress market-data-v2 download into MARKET_EXTRACT_ROOT.
# actions/download-artifact@v8.0.2 still verifies the SHA256 digest; this script
# only unpacks the zip so the Node unzip-stream reader never runs (DEP0005).
set -euo pipefail

: "${MARKET_ARTIFACT_ZIP_DIR:?MARKET_ARTIFACT_ZIP_DIR is required}"
: "${MARKET_EXTRACT_ROOT:?MARKET_EXTRACT_ROOT is required}"

if [[ ! -d "${MARKET_ARTIFACT_ZIP_DIR}" ]]; then
  echo "artifact download dir missing: ${MARKET_ARTIFACT_ZIP_DIR}" >&2
  exit 1
fi

mapfile -t files < <(find "${MARKET_ARTIFACT_ZIP_DIR}" -maxdepth 1 -type f | LC_ALL=C sort)
if [[ "${#files[@]}" -ne 1 ]]; then
  echo "expected exactly one downloaded artifact file in ${MARKET_ARTIFACT_ZIP_DIR}, found ${#files[@]}" >&2
  exit 1
fi

zip_path="${files[0]}"
if ! unzip -tqq "${zip_path}" >/dev/null; then
  echo "downloaded artifact is not a readable zip: ${zip_path}" >&2
  exit 1
fi

while IFS= read -r entry; do
  [[ -z "${entry}" ]] && continue
  case "${entry}" in
    /*|../*|*/../*|*/..)
      echo "refusing zip entry with path traversal: ${entry}" >&2
      exit 1
      ;;
  esac
done < <(unzip -Z1 "${zip_path}")

mkdir -p "${MARKET_EXTRACT_ROOT}"
unzip -q "${zip_path}" -d "${MARKET_EXTRACT_ROOT}"

if [[ ! -f "${MARKET_EXTRACT_ROOT}/manifest.json" ]]; then
  echo "extracted tree is missing manifest.json under ${MARKET_EXTRACT_ROOT}" >&2
  exit 1
fi

echo "extracted published market-data artifact to ${MARKET_EXTRACT_ROOT}"
