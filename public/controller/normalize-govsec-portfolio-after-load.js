/**
 * Shared post-load / post-import normalization for govsec portfolios:
 * migrate inline sales, then auto-folder by offering (ADR 0059).
 */
import { migrateAndReconcileInlineSales } from './commercial-investment-position.js'
import { reconcileGovsecOfferingFolders } from './commercial-investment-offering-folders.js'

/**
 * @param {object[]} bundles
 * @param {object} listStatus
 * @param {() => string} createId
 * @param {object|null} [settlementCalendarFile]
 * @returns {{ bundles: object[], listStatus: object, changed: boolean }}
 */
export function normalizeGovsecPortfolioAfterLoad(
  bundles,
  listStatus,
  createId,
  settlementCalendarFile = null
) {
  const migrated = migrateAndReconcileInlineSales(bundles, createId, settlementCalendarFile)
  const nextListStatus = reconcileGovsecOfferingFolders(migrated.bundles, listStatus)
  return {
    bundles: migrated.bundles,
    listStatus: nextListStatus,
    changed: migrated.changed
  }
}
