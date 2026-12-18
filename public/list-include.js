/**
 * Session include gates for configured-list chart filtering.
 * Item eyes and folder eyes are independent; nested items need every ancestor folder on.
 */

/**
 * @param {boolean} itemIncluded
 * @param {string | null | undefined} folderId
 * @param {(folderId: string) => boolean} isFolderIncluded
 * @param {(folderId: string) => string | null} [findParentFolderId]
 */
function isEffectivelyIncluded(itemIncluded, folderId, isFolderIncluded, findParentFolderId) {
  if (!itemIncluded) {
    return false
  }
  if (!folderId) {
    return true
  }
  if (typeof isFolderIncluded !== 'function') {
    return true
  }
  let current = folderId
  const seen = new Set()
  while (current) {
    if (seen.has(current)) break
    seen.add(current)
    if (!isFolderIncluded(current)) {
      return false
    }
    current =
      typeof findParentFolderId === 'function' ? findParentFolderId(current) || null : null
  }
  return true
}

/**
 * Session-only include sets for flows and folders (not exported / not in listStatus).
 * @param {{
 *   findFolderIdForItem?: (itemId: string) => string | null,
 *   findParentFolderId?: (folderId: string) => string | null
 * }} [options]
 */
function createIncludeSession(options = {}) {
  const excludedFlowIds = new Set()
  const excludedFolderIds = new Set()
  const findFolderIdForItem =
    typeof options.findFolderIdForItem === 'function' ? options.findFolderIdForItem : () => null
  const findParentFolderId =
    typeof options.findParentFolderId === 'function' ? options.findParentFolderId : () => null

  function isFlowIncluded(id) {
    return !excludedFlowIds.has(id)
  }

  function setFlowIncluded(id, included) {
    if (included) {
      excludedFlowIds.delete(id)
      return
    }
    excludedFlowIds.add(id)
  }

  function isFolderIncluded(folderId) {
    return !excludedFolderIds.has(folderId)
  }

  function setFolderIncluded(folderId, included) {
    if (included) {
      excludedFolderIds.delete(folderId)
      return
    }
    excludedFolderIds.add(folderId)
  }

  function clear() {
    excludedFlowIds.clear()
    excludedFolderIds.clear()
  }

  function forgetFlow(id) {
    excludedFlowIds.delete(id)
  }

  function isItemEffectivelyIncluded(id) {
    return isEffectivelyIncluded(
      isFlowIncluded(id),
      findFolderIdForItem(id),
      isFolderIncluded,
      findParentFolderId
    )
  }

  return {
    isFlowIncluded,
    setFlowIncluded,
    isFolderIncluded,
    setFolderIncluded,
    isItemEffectivelyIncluded,
    forgetFlow,
    clear,
    excludedFlowIds,
    excludedFolderIds
  }
}

export { isEffectivelyIncluded, createIncludeSession }
