#!/usr/bin/env bash
# Download, SHA256-verify, and extract pinned actionlint (linux amd64) for CI workflow-lint.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MANIFEST="${ACTIONLINT_MANIFEST:-${ROOT}/tools/ci/actionlint.manifest}"
DEST_DIR="${ACTIONLINT_DEST_DIR:-${RUNNER_TEMP:-/tmp}/actionlint}"

if [[ ! -f "${MANIFEST}" ]]; then
  echo "actionlint manifest missing: ${MANIFEST}" >&2
  exit 1
fi

version=""
filename=""
hash=""
url=""
while IFS=$'\t' read -r version filename hash url || [[ -n "${version:-}" ]]; do
  [[ -z "${version}" || "${version}" == \#* ]] && continue
  break
done < "${MANIFEST}"

if [[ -z "${version}" || -z "${filename}" || -z "${hash}" || -z "${url}" ]]; then
  echo "actionlint manifest is incomplete: ${MANIFEST}" >&2
  exit 1
fi
if [[ "${url}" != https://* ]]; then
  echo "refusing non-HTTPS actionlint URL: ${url}" >&2
  exit 1
fi
if [[ ! "${hash}" =~ ^[0-9a-f]{64}$ ]]; then
  echo "invalid sha256 for actionlint: ${hash}" >&2
  exit 1
fi

mkdir -p "${DEST_DIR}"
archive="${DEST_DIR}/${filename}"
echo "Downloading ${filename}" >&2
curl -fsSL --retry 3 --retry-delay 2 -o "${archive}.partial" "${url}"
mv "${archive}.partial" "${archive}"
actual="$(sha256sum "${archive}" | awk '{print $1}')"
if [[ "${actual}" != "${hash}" ]]; then
  echo "SHA256 mismatch for ${filename}" >&2
  exit 1
fi

tar -xzf "${archive}" -C "${DEST_DIR}" actionlint
chmod +x "${DEST_DIR}/actionlint"
printf '%s\n' "${DEST_DIR}/actionlint"
