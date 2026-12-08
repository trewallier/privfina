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

export { isEffectivelyIncluded }
