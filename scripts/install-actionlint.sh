#!/usr/bin/env bash
# Download (if needed), SHA256-verify, and extract pinned actionlint (linux amd64).
# On hash mismatch of a cached tarball: delete, re-download once, re-verify; only then fail closed.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MANIFEST="${ACTIONLINT_MANIFEST:-${ROOT}/tools/ci/actionlint.manifest}"
DEST_DIR="${ACTIONLINT_DEST_DIR:-${ROOT}/tools/ci/.actionlint-cache}"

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
binary="${DEST_DIR}/actionlint"

download_archive() {
  echo "Downloading ${filename}" >&2
  curl -fsSL --retry 3 --retry-delay 2 -o "${archive}.partial" "${url}"
  mv "${archive}.partial" "${archive}"
}

verify_archive() {
  local actual
  actual="$(sha256sum "${archive}" | awk '{print $1}')"
  [[ "${actual}" == "${hash}" ]]
}

if [[ ! -f "${archive}" ]]; then
  download_archive
fi
if ! verify_archive; then
  echo "SHA256 mismatch for cached ${filename}; deleting and re-downloading once" >&2
  rm -f "${archive}" "${archive}.partial" "${binary}"
  download_archive
  if ! verify_archive; then
    echo "SHA256 still mismatched after re-download: ${filename}" >&2
    exit 1
  fi
fi

tar -xzf "${archive}" -C "${DEST_DIR}" actionlint
chmod +x "${binary}"
printf '%s\n' "${binary}"
