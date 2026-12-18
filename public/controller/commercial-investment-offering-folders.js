/**
 * Auto-group commercial govsec buy/sell legs by offering (ADR 0059 / export v6).
 */
import {
  createFolder,
  deleteFolder,
  findItemLocation,
  moveItem,
  normalizeListStatus,
  renameFolder
} from '../list-status.js'
import {
  buildCommercialInvestmentDefaultLabel,
  seriesShortNameForLabel,
  resolveCommercialFamilyShortName
} from './commercial-investment-label.js'
import { getCommercialInvestmentFamily } from './commercial-investment-family-registry.js'
import {
  govsecPositionKey,
  govsecPositionSystemKey,
  isPrematureSaleLeg
} from './commercial-investment-position.js'

function purchaseIsoFromBundle(bundle) {
  const config = bundle?.config || {}
  return String(
    config.purchaseDate || config.settlementDate || config.transactionDate || ''
  ).trim()
}

/**
 * Earliest buy by purchase/settlement date (then id); else earliest sell by sale date.
 * @param {object[]} bundles
 * @returns {string|null}
 */
export function pickPrimarySecurityLegId(bundles) {
  const buys = []
  const sells = []
  for (const bundle of bundles || []) {
    if (bundle?.instrumentType !== 'investment') continue
    if (isPrematureSaleLeg(bundle.config)) sells.push(bundle)
    else buys.push(bundle)
  }
  buys.sort(
    (a, b) =>
      purchaseIsoFromBundle(a).localeCompare(purchaseIsoFromBundle(b)) ||
      String(a.id).localeCompare(String(b.id))
  )
  sells.sort(
    (a, b) =>
      String(a.config?.saleDate || '').localeCompare(String(b.config?.saleDate || '')) ||
      String(a.id).localeCompare(String(b.id))
  )
  return (buys[0] || sells[0])?.id || null
}

/**
 * @param {object[]} instrumentBundles
 * @param {object} listStatus
 * @returns {object}
 */
export function reconcileGovsecOfferingFolders(instrumentBundles, listStatus) {
  let status = normalizeListStatus(listStatus)
  const byKey = new Map()

  for (const bundle of instrumentBundles || []) {
    if (bundle?.instrumentType !== 'investment') continue
    const key = govsecPositionKey(bundle.config)
    if (!key) continue
    const systemKey = govsecPositionSystemKey(key)
    if (!byKey.has(systemKey)) {
      byKey.set(systemKey, { key, bundles: [] })
    }
    byKey.get(systemKey).bundles.push(bundle)
  }

  for (const [systemKey, group] of byKey.entries()) {
    if (group.bundles.length < 1) continue
    let folder = status.folders.find((entry) => entry.systemKey === systemKey)
    const family = getCommercialInvestmentFamily(group.key.marketFamily)
    const familyShort = resolveCommercialFamilyShortName(family?.productSpec)
    const seriesName = seriesShortNameForLabel(
      group.bundles
        .map((bundle) => String(bundle.config?.marketSeriesName || '').trim())
        .find(Boolean) || '',
      group.key.marketSeriesId
    )
    const preferredName =
      buildCommercialInvestmentDefaultLabel(familyShort, seriesName) || systemKey
    if (!folder) {
      status = createFolder(status, preferredName, { systemKey })
      folder = status.folders.find((entry) => entry.systemKey === systemKey)
    } else if (
      preferredName &&
      folder.name !== preferredName &&
      (folder.name === group.key.marketSeriesId ||
        folder.name.endsWith(` ${group.key.marketSeriesId}`) ||
        folder.name === systemKey)
    ) {
      // Refresh id-based auto-names to the selector-visible short label.
      status = renameFolder(status, folder.id, preferredName)
      folder = status.folders.find((entry) => entry.systemKey === systemKey)
    }
    if (!folder) continue

    for (const bundle of group.bundles) {
      const location = findItemLocation(status, bundle.id)
      if (location?.container === 'folder' && location.folderId === folder.id) {
        continue
      }
      status = moveItem(status, bundle.id, {
        type: 'folder',
        folderId: folder.id,
        index: (status.folderItemOrder[folder.id] || []).length
      })
    }
  }

  // Drop empty auto-folders whose offering no longer has any legs.
  for (const folder of [...status.folders]) {
    if (folder.systemKey && !byKey.has(folder.systemKey)) {
      status = deleteFolder(status, folder.id)
    }
  }

  return status
}

/**
 * Count buy legs for a position key (excludes premature-sale legs).
 * @param {object[]} instrumentBundles
 * @param {{ marketFamily: string, marketSeriesId: string }|null} key
 */
export function countBuyLegsForPosition(instrumentBundles, key) {
  if (!key) return 0
  return (instrumentBundles || []).filter((bundle) => {
    if (bundle?.instrumentType !== 'investment') return false
    if (isPrematureSaleLeg(bundle.config)) return false
    const bundleKey = govsecPositionKey(bundle.config)
    return (
      bundleKey &&
      bundleKey.marketFamily === key.marketFamily &&
      bundleKey.marketSeriesId === key.marketSeriesId
    )
  }).length
}
