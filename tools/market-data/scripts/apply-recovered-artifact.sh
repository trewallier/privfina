#!/usr/bin/env bash
# Overlay a recovered unpublished v2 tree onto the ingest baseline, then keep the
# publish gate open when ingest itself reports unchanged versus that recovered tree.
set -euo pipefail

: "${MARKET_RECOVERED_ROOT:?MARKET_RECOVERED_ROOT is required}"
MODE="${MARKET_RECOVER_MODE:?MARKET_RECOVER_MODE is required (seed|publish)}"

write_output() {
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    echo "$1=$2" >> "${GITHUB_OUTPUT}"
  fi
}

if [[ "${MODE}" == "seed" ]]; then
  : "${MARKET_BASELINE_ROOT:?MARKET_BASELINE_ROOT is required}"
  if [[ ! -f "${MARKET_RECOVERED_ROOT}/manifest.json" ]]; then
    echo "recovered tree is missing manifest.json" >&2
    exit 1
  fi
  mkdir -p "${MARKET_BASELINE_ROOT}/data/market"
  rm -rf "${MARKET_BASELINE_ROOT}/data/market/v2"
  cp -a "${MARKET_RECOVERED_ROOT}" "${MARKET_BASELINE_ROOT}/data/market/v2"
  exit 0
fi

if [[ "${MODE}" == "publish" ]]; then
  : "${MARKET_OUT_ROOT:?MARKET_OUT_ROOT is required}"
  ingest_changed="${MARKET_INGEST_CHANGED:-false}"
  recovered="${MARKET_RECOVERED:-false}"
  changed="${ingest_changed}"
  if [[ "${recovered}" == "true" ]]; then
    if [[ "${ingest_changed}" != "true" ]]; then
      mkdir -p "${MARKET_OUT_ROOT}/data/market"
      rm -rf "${MARKET_OUT_ROOT}/data/market/v2"
      cp -a "${MARKET_RECOVERED_ROOT}" "${MARKET_OUT_ROOT}/data/market/v2"
    fi
    changed=true
  fi
  write_output changed "${changed}"
  exit 0
fi

echo "MARKET_RECOVER_MODE must be seed or publish (got ${MODE})" >&2
exit 1
