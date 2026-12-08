/**
 * Session include gates for configured-list chart filtering.
 * Item eyes and folder eyes are independent; nested items need both on.
 */

/**
 * @param {boolean} itemIncluded
 * @param {string | null | undefined} folderId
 * @param {(folderId: string) => boolean} isFolderIncluded
 */
function isEffectivelyIncluded(itemIncluded, folderId, isFolderIncluded) {
  if (!itemIncluded) {
    return false
  }
  if (!folderId) {
    return true
  }
  return typeof isFolderIncluded === 'function' ? Boolean(isFolderIncluded(folderId)) : true
}

/**
 * Session-only include sets for flows and folders (not exported / not in listStatus).
 * @param {{ findFolderIdForItem?: (itemId: string) => string | null }} [options]
 */
function createIncludeSession(options = {}) {
  const excludedFlowIds = new Set()
  const excludedFolderIds = new Set()
  const findFolderIdForItem =
    typeof options.findFolderIdForItem === 'function' ? options.findFolderIdForItem : () => null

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
    return isEffectivelyIncluded(isFlowIncluded(id), findFolderIdForItem(id), isFolderIncluded)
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
