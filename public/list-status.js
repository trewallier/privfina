/**
 * Persisted configured-list organization: flat folders, item order, collapse state.
 * Domain cash-flow records stay separate; this module only owns outline UI state.
 */

function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function emptyListStatus() {
  return {
    folders: [],
    rootOrder: [],
    folderItemOrder: {},
    folderChildOrder: {}
  }
}

function normalizeFolder(folder) {
  if (!folder || typeof folder !== 'object') {
    return null
  }

  const id = typeof folder.id === 'string' && folder.id.trim() ? folder.id.trim() : null
  if (!id) {
    return null
  }

  const name = String(folder.name || '').trim() || 'Folder'
  const systemKey =
    typeof folder.systemKey === 'string' && folder.systemKey.trim()
      ? folder.systemKey.trim()
      : undefined
  const parentFolderId =
    typeof folder.parentFolderId === 'string' && folder.parentFolderId.trim()
      ? folder.parentFolderId.trim()
      : undefined
  return {
    id,
    name,
    collapsed: Boolean(folder.collapsed),
    ...(systemKey ? { systemKey } : {}),
    // Only security (systemKey) folders may nest under a user folder.
    ...(systemKey && parentFolderId ? { parentFolderId } : {})
  }
}

function normalizeRootEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null
  }

  const kind = entry.kind === 'folder' ? 'folder' : entry.kind === 'item' ? 'item' : null
  const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : null
  if (!kind || !id) {
    return null
  }

  return { kind, id }
}

function normalizeListStatus(raw) {
  if (!raw || typeof raw !== 'object') {
    return emptyListStatus()
  }

  const folders = Array.isArray(raw.folders)
    ? raw.folders.map(normalizeFolder).filter((folder) => folder !== null)
    : []

  const seenFolderIds = new Set()
  const uniqueFolders = []
  for (const folder of folders) {
    if (seenFolderIds.has(folder.id)) {
      continue
    }
    seenFolderIds.add(folder.id)
    uniqueFolders.push(folder)
  }

  const rootOrder = Array.isArray(raw.rootOrder)
    ? raw.rootOrder.map(normalizeRootEntry).filter((entry) => entry !== null)
    : []

  const folderItemOrder = {}
  const sourceFolderItemOrder =
    raw.folderItemOrder && typeof raw.folderItemOrder === 'object' ? raw.folderItemOrder : {}

  for (const [folderId, itemIds] of Object.entries(sourceFolderItemOrder)) {
    if (!seenFolderIds.has(folderId) || !Array.isArray(itemIds)) {
      continue
    }

    const seenItems = new Set()
    folderItemOrder[folderId] = []
    for (const itemId of itemIds) {
      if (typeof itemId !== 'string' || !itemId.trim() || seenItems.has(itemId)) {
        continue
      }
      seenItems.add(itemId)
      folderItemOrder[folderId].push(itemId.trim())
    }
  }

  for (const folder of uniqueFolders) {
    if (!folderItemOrder[folder.id]) {
      folderItemOrder[folder.id] = []
    }
  }

  const folderById = new Map(uniqueFolders.map((folder) => [folder.id, folder]))
  const foldersWithValidParent = uniqueFolders.map((folder) => {
    if (!folder.parentFolderId) {
      return folder
    }
    const parent = folderById.get(folder.parentFolderId)
    if (!folder.systemKey || !parent || parent.systemKey || parent.id === folder.id) {
      const { parentFolderId: _drop, ...rest } = folder
      return rest
    }
    return folder
  })

  const folderChildOrder = {}
  const sourceFolderChildOrder =
    raw.folderChildOrder && typeof raw.folderChildOrder === 'object' ? raw.folderChildOrder : {}
  const nestedIds = new Set(
    foldersWithValidParent.filter((folder) => folder.parentFolderId).map((folder) => folder.id)
  )

  for (const [parentId, childIds] of Object.entries(sourceFolderChildOrder)) {
    if (!folderById.has(parentId) || folderById.get(parentId)?.systemKey || !Array.isArray(childIds)) {
      continue
    }
    const seen = new Set()
    folderChildOrder[parentId] = []
    for (const childId of childIds) {
      if (typeof childId !== 'string' || !childId.trim() || seen.has(childId)) continue
      if (!nestedIds.has(childId.trim())) continue
      if (folderById.get(childId.trim())?.parentFolderId !== parentId) continue
      seen.add(childId.trim())
      folderChildOrder[parentId].push(childId.trim())
    }
  }

  for (const folder of foldersWithValidParent) {
    if (!folder.parentFolderId) continue
    if (!folderChildOrder[folder.parentFolderId]) {
      folderChildOrder[folder.parentFolderId] = []
    }
    if (!folderChildOrder[folder.parentFolderId].includes(folder.id)) {
      folderChildOrder[folder.parentFolderId].push(folder.id)
    }
  }

  return {
    folders: foldersWithValidParent,
    rootOrder,
    folderItemOrder,
    folderChildOrder
  }
}

/**
 * Seed root order from an explicit preferred id sequence when status has no outline yet.
 */
function seedListStatusOrder(listStatus, orderedItemIds) {
  const status = normalizeListStatus(listStatus)
  if (status.rootOrder.length > 0 || status.folders.length > 0) {
    return status
  }

  const seen = new Set()
  const rootOrder = []
  for (const itemId of orderedItemIds || []) {
    if (typeof itemId !== 'string' || !itemId.trim() || seen.has(itemId)) {
      continue
    }
    seen.add(itemId)
    rootOrder.push({ kind: 'item', id: itemId.trim() })
  }

  return {
    ...status,
    rootOrder
  }
}

/**
 * Reconcile listStatus against known configured-flow / instrument ids.
 * Missing ids are appended to root; stale ids are dropped; orphan folder contents move to root.
 */
function reconcileListStatus(listStatus, knownItemIds) {
  const status = normalizeListStatus(listStatus)
  const known = new Set(
    (Array.isArray(knownItemIds) ? knownItemIds : [])
      .filter((id) => typeof id === 'string' && id.trim())
      .map((id) => id.trim())
  )

  const folderById = new Map(status.folders.map((folder) => [folder.id, folder]))
  const claimedItems = new Set()
  const nextFolderItemOrder = {}

  for (const folder of status.folders) {
    const nextItems = []
    for (const itemId of status.folderItemOrder[folder.id] || []) {
      if (!known.has(itemId) || claimedItems.has(itemId)) {
        continue
      }
      claimedItems.add(itemId)
      nextItems.push(itemId)
    }
    nextFolderItemOrder[folder.id] = nextItems
  }

  const nextRootOrder = []
  const seenRootKeys = new Set()

  for (const entry of status.rootOrder) {
    if (entry.kind === 'folder') {
      if (!folderById.has(entry.id) || seenRootKeys.has(`folder:${entry.id}`)) {
        continue
      }
      seenRootKeys.add(`folder:${entry.id}`)
      nextRootOrder.push(entry)
      continue
    }

    if (!known.has(entry.id) || claimedItems.has(entry.id) || seenRootKeys.has(`item:${entry.id}`)) {
      continue
    }
    claimedItems.add(entry.id)
    seenRootKeys.add(`item:${entry.id}`)
    nextRootOrder.push(entry)
  }

  const nextFolders = []
  for (const folder of status.folders) {
    if (folder.parentFolderId && !folderById.has(folder.parentFolderId)) {
      const { parentFolderId: _drop, ...rest } = folder
      nextFolders.push(rest)
      continue
    }
    nextFolders.push(folder)
  }
  const nextFolderById = new Map(nextFolders.map((folder) => [folder.id, folder]))

  for (const folder of nextFolders) {
    if (folder.parentFolderId) {
      continue
    }
    if (!seenRootKeys.has(`folder:${folder.id}`)) {
      nextRootOrder.push({ kind: 'folder', id: folder.id })
      seenRootKeys.add(`folder:${folder.id}`)
    }
  }

  for (const itemId of known) {
    if (claimedItems.has(itemId)) {
      continue
    }
    nextRootOrder.push({ kind: 'item', id: itemId })
    claimedItems.add(itemId)
  }

  const nextFolderChildOrder = {}
  for (const [parentId, childIds] of Object.entries(status.folderChildOrder || {})) {
    if (!nextFolderById.has(parentId) || nextFolderById.get(parentId)?.systemKey) continue
    nextFolderChildOrder[parentId] = (childIds || []).filter((childId) => {
      const child = nextFolderById.get(childId)
      return Boolean(child?.systemKey && child.parentFolderId === parentId)
    })
  }
  for (const folder of nextFolders) {
    if (!folder.parentFolderId) continue
    if (!nextFolderChildOrder[folder.parentFolderId]) {
      nextFolderChildOrder[folder.parentFolderId] = []
    }
    if (!nextFolderChildOrder[folder.parentFolderId].includes(folder.id)) {
      nextFolderChildOrder[folder.parentFolderId].push(folder.id)
    }
  }

  return {
    folders: nextFolders,
    rootOrder: nextRootOrder,
    folderItemOrder: nextFolderItemOrder,
    folderChildOrder: nextFolderChildOrder
  }
}

function createFolder(listStatus, name = 'Folder', { systemKey = null } = {}) {
  const status = normalizeListStatus(listStatus)
  const key =
    typeof systemKey === 'string' && systemKey.trim() ? systemKey.trim() : null
  const folder = {
    id: createId('folder'),
    name: String(name || '').trim() || 'Folder',
    collapsed: false,
    ...(key ? { systemKey: key } : {})
  }

  return {
    ...status,
    folders: [...status.folders, folder],
    rootOrder: [...status.rootOrder, { kind: 'folder', id: folder.id }],
    folderItemOrder: {
      ...status.folderItemOrder,
      [folder.id]: []
    },
    folderChildOrder: {
      ...(status.folderChildOrder || {})
    }
  }
}

function renameFolder(listStatus, folderId, name) {
  const status = normalizeListStatus(listStatus)
  const nextName = String(name || '').trim() || 'Folder'

  return {
    ...status,
    folders: status.folders.map((folder) =>
      folder.id === folderId ? { ...folder, name: nextName } : folder
    )
  }
}

function setFolderCollapsed(listStatus, folderId, collapsed) {
  const status = normalizeListStatus(listStatus)

  return {
    ...status,
    folders: status.folders.map((folder) =>
      folder.id === folderId ? { ...folder, collapsed: Boolean(collapsed) } : folder
    )
  }
}

/**
 * Delete folder and move its items to root (immediately after the removed folder slot).
 * Nested security folders are promoted to root when their parent is deleted.
 */
function deleteFolder(listStatus, folderId) {
  const status = normalizeListStatus(listStatus)
  const childIds = status.folderItemOrder[folderId] || []
  const nestedSecurityIds = status.folderChildOrder?.[folderId] || []
  const nextFolders = status.folders
    .filter((folder) => folder.id !== folderId)
    .map((folder) => {
      if (folder.parentFolderId !== folderId) return folder
      const { parentFolderId: _drop, ...rest } = folder
      return rest
    })
  const nextFolderItemOrder = { ...status.folderItemOrder }
  delete nextFolderItemOrder[folderId]
  const nextFolderChildOrder = { ...(status.folderChildOrder || {}) }
  delete nextFolderChildOrder[folderId]
  for (const [parentId, childIdsNested] of Object.entries(nextFolderChildOrder)) {
    nextFolderChildOrder[parentId] = childIdsNested.filter((id) => id !== folderId)
  }

  const nextRootOrder = []
  for (const entry of status.rootOrder) {
    if (entry.kind === 'folder' && entry.id === folderId) {
      for (const itemId of childIds) {
        nextRootOrder.push({ kind: 'item', id: itemId })
      }
      for (const nestedId of nestedSecurityIds) {
        nextRootOrder.push({ kind: 'folder', id: nestedId })
      }
      continue
    }
    nextRootOrder.push(entry)
  }

  // Deleted nested security: ensure it is gone from root too.
  const filteredRoot = nextRootOrder.filter(
    (entry) => !(entry.kind === 'folder' && entry.id === folderId)
  )
  for (const nestedId of nestedSecurityIds) {
    if (!filteredRoot.some((entry) => entry.kind === 'folder' && entry.id === nestedId)) {
      filteredRoot.push({ kind: 'folder', id: nestedId })
    }
  }

  return {
    folders: nextFolders,
    rootOrder: filteredRoot,
    folderItemOrder: nextFolderItemOrder,
    folderChildOrder: nextFolderChildOrder
  }
}

/**
 * Nest a systemKey security folder under a user folder, or move it back to root.
 * `toIndex` is insert-before among the parent's nested securities (or among root when unnesting).
 */
function moveFolderToParent(listStatus, folderId, parentFolderId, toIndex = null) {
  const status = normalizeListStatus(listStatus)
  const folder = status.folders.find((entry) => entry.id === folderId)
  if (!folder?.systemKey) {
    return status
  }

  const parentId =
    typeof parentFolderId === 'string' && parentFolderId.trim() ? parentFolderId.trim() : null
  if (parentId) {
    const parent = status.folders.find((entry) => entry.id === parentId)
    if (!parent || parent.systemKey || parentId === folderId) {
      return status
    }
  }

  let nextFolderChildOrder = { ...(status.folderChildOrder || {}) }
  const previousParentId = folder.parentFolderId || null
  const previousSiblingIndex = previousParentId
    ? (nextFolderChildOrder[previousParentId] || []).indexOf(folderId)
    : -1
  const previousRootIndex = status.rootOrder.findIndex(
    (entry) => entry.kind === 'folder' && entry.id === folderId
  )

  // Remove from any current parent child list.
  for (const [pid, childIds] of Object.entries(nextFolderChildOrder)) {
    nextFolderChildOrder[pid] = childIds.filter((id) => id !== folderId)
  }

  let nextRootOrder = status.rootOrder.filter(
    (entry) => !(entry.kind === 'folder' && entry.id === folderId)
  )

  const nextFolders = status.folders.map((entry) => {
    if (entry.id !== folderId) return entry
    if (!parentId) {
      const { parentFolderId: _drop, ...rest } = entry
      return rest
    }
    return { ...entry, parentFolderId: parentId }
  })

  if (parentId) {
    const siblings = [...(nextFolderChildOrder[parentId] || [])]
    let index =
      Number.isInteger(toIndex) && toIndex >= 0 ? Math.min(toIndex, siblings.length) : siblings.length
    // Same-parent reorder: insert-before index was measured before removal.
    if (
      previousParentId === parentId &&
      previousSiblingIndex >= 0 &&
      Number.isInteger(toIndex) &&
      previousSiblingIndex < toIndex
    ) {
      index = Math.max(0, index - 1)
    }
    siblings.splice(index, 0, folderId)
    nextFolderChildOrder[parentId] = siblings
  } else {
    let index =
      Number.isInteger(toIndex) && toIndex >= 0
        ? Math.min(toIndex, nextRootOrder.length)
        : nextRootOrder.length
    if (previousRootIndex >= 0 && Number.isInteger(toIndex) && previousRootIndex < toIndex) {
      index = Math.max(0, index - 1)
    }
    nextRootOrder.splice(index, 0, { kind: 'folder', id: folderId })
  }

  return {
    ...status,
    folders: nextFolders,
    rootOrder: nextRootOrder,
    folderChildOrder: nextFolderChildOrder
  }
}

function removeItemFromStatus(listStatus, itemId) {
  const status = normalizeListStatus(listStatus)
  const nextRootOrder = status.rootOrder.filter(
    (entry) => !(entry.kind === 'item' && entry.id === itemId)
  )
  const nextFolderItemOrder = {}
  for (const [folderId, itemIds] of Object.entries(status.folderItemOrder)) {
    nextFolderItemOrder[folderId] = itemIds.filter((id) => id !== itemId)
  }

  return {
    ...status,
    rootOrder: nextRootOrder,
    folderItemOrder: nextFolderItemOrder
  }
}

function findItemLocation(listStatus, itemId) {
  const status = normalizeListStatus(listStatus)
  const rootIndex = status.rootOrder.findIndex(
    (entry) => entry.kind === 'item' && entry.id === itemId
  )
  if (rootIndex >= 0) {
    return { container: 'root', index: rootIndex, folderId: null }
  }

  for (const [folderId, itemIds] of Object.entries(status.folderItemOrder)) {
    const index = itemIds.indexOf(itemId)
    if (index >= 0) {
      return { container: 'folder', index, folderId }
    }
  }

  return null
}

/**
 * Place `itemId` immediately after `afterItemId` in the same container.
 * If the reference is missing, append to root. Removes any prior membership first.
 */
function placeItemAfter(listStatus, itemId, afterItemId) {
  if (typeof itemId !== 'string' || !itemId.trim()) {
    return normalizeListStatus(listStatus)
  }

  let status = removeItemFromStatus(listStatus, itemId)
  const location = findItemLocation(status, afterItemId)

  if (!location) {
    return {
      ...status,
      rootOrder: [...status.rootOrder, { kind: 'item', id: itemId }]
    }
  }

  if (location.container === 'folder') {
    const items = [...(status.folderItemOrder[location.folderId] || [])]
    items.splice(location.index + 1, 0, itemId)
    return {
      ...status,
      folderItemOrder: {
        ...status.folderItemOrder,
        [location.folderId]: items
      }
    }
  }

  const rootOrder = [...status.rootOrder]
  rootOrder.splice(location.index + 1, 0, { kind: 'item', id: itemId })
  return {
    ...status,
    rootOrder
  }
}

/**
 * Place a root folder entry immediately after another root entry (folder or item).
 * Creates the folder root slot if missing.
 */
function placeFolderAfter(listStatus, folderId, afterId, afterKind = 'folder') {
  if (typeof folderId !== 'string' || !folderId.trim()) {
    return normalizeListStatus(listStatus)
  }

  const status = normalizeListStatus(listStatus)
  if (!status.folders.some((folder) => folder.id === folderId)) {
    return status
  }

  const rootOrder = status.rootOrder.filter(
    (entry) => !(entry.kind === 'folder' && entry.id === folderId)
  )
  const afterIndex = rootOrder.findIndex(
    (entry) => entry.kind === afterKind && entry.id === afterId
  )
  const insertAt = afterIndex >= 0 ? afterIndex + 1 : rootOrder.length
  rootOrder.splice(insertAt, 0, { kind: 'folder', id: folderId })

  return {
    ...status,
    rootOrder
  }
}

/**
 * Move an item into a folder (append or insert at index) or to root at index.
 * target: { type: 'folder', folderId, index? } | { type: 'root', index? }
 *
 * Index is treated as "insert before this slot" in the pre-move list. When the
 * item moves later within the same container, the destination is adjusted after
 * removal so the visual drop target stays correct.
 */
function moveItem(listStatus, itemId, target) {
  if (typeof itemId !== 'string' || !itemId.trim() || !target || typeof target !== 'object') {
    return normalizeListStatus(listStatus)
  }

  const from = findItemLocation(listStatus, itemId)
  let status = removeItemFromStatus(listStatus, itemId)

  if (target.type === 'folder') {
    const folderId = target.folderId
    if (!status.folders.some((folder) => folder.id === folderId)) {
      return status
    }

    const items = [...(status.folderItemOrder[folderId] || [])]
    let index =
      Number.isInteger(target.index) && target.index >= 0
        ? Math.min(target.index, items.length + 1)
        : items.length

    if (
      from?.container === 'folder' &&
      from.folderId === folderId &&
      Number.isInteger(target.index) &&
      from.index < target.index
    ) {
      index = target.index - 1
    }

    index = Math.max(0, Math.min(index, items.length))
    items.splice(index, 0, itemId)

    return {
      ...status,
      folderItemOrder: {
        ...status.folderItemOrder,
        [folderId]: items
      }
    }
  }

  const rootOrder = [...status.rootOrder]
  let index =
    Number.isInteger(target.index) && target.index >= 0
      ? Math.min(target.index, rootOrder.length + 1)
      : rootOrder.length

  if (
    from?.container === 'root' &&
    Number.isInteger(target.index) &&
    from.index < target.index
  ) {
    index = target.index - 1
  }

  index = Math.max(0, Math.min(index, rootOrder.length))
  rootOrder.splice(index, 0, { kind: 'item', id: itemId })

  return {
    ...status,
    rootOrder
  }
}

/**
 * Reorder a root entry (folder or unfiled item) to a new root index.
 * `toIndex` is the pre-move "insert before" slot.
 */
function moveRootEntry(listStatus, entry, toIndex) {
  const status = normalizeListStatus(listStatus)
  if (!entry || (entry.kind !== 'folder' && entry.kind !== 'item')) {
    return status
  }

  const fromIndex = status.rootOrder.findIndex(
    (candidate) => candidate.kind === entry.kind && candidate.id === entry.id
  )
  if (fromIndex < 0) {
    return status
  }

  const nextRootOrder = [...status.rootOrder]
  const [removed] = nextRootOrder.splice(fromIndex, 1)
  let index =
    Number.isInteger(toIndex) && toIndex >= 0
      ? toIndex
      : nextRootOrder.length

  if (Number.isInteger(toIndex) && fromIndex < toIndex) {
    index = toIndex - 1
  }

  index = Math.max(0, Math.min(index, nextRootOrder.length))
  nextRootOrder.splice(index, 0, removed)

  return {
    ...status,
    rootOrder: nextRootOrder
  }
}

function folderOutlineEntry(status, folder, rowsById) {
  const items = []
  for (const itemId of status.folderItemOrder[folder.id] || []) {
    const row = rowsById.get(itemId)
    if (row) {
      items.push(row)
    }
  }

  const children = []
  if (!folder.systemKey) {
    for (const childId of status.folderChildOrder?.[folder.id] || []) {
      const childFolder = status.folders.find((entry) => entry.id === childId)
      if (!childFolder?.systemKey) continue
      children.push(folderOutlineEntry(status, childFolder, rowsById))
    }
  }

  return {
    type: 'folder',
    folder,
    items,
    ...(children.length ? { children } : {})
  }
}

/**
 * Build a render outline from reconciled status + row map.
 * Returns [{ type: 'folder', folder, items, children? } | { type: 'item', row }]
 * Nested security folders appear under user folders via `children`.
 */
function buildListOutline(listStatus, rowsById) {
  const status = normalizeListStatus(listStatus)
  const outline = []
  const folderMap = new Map(status.folders.map((folder) => [folder.id, folder]))

  for (const entry of status.rootOrder) {
    if (entry.kind === 'folder') {
      const folder = folderMap.get(entry.id)
      if (!folder || folder.parentFolderId) {
        continue
      }
      outline.push(folderOutlineEntry(status, folder, rowsById))
      continue
    }

    const row = rowsById.get(entry.id)
    if (row) {
      outline.push({ type: 'item', row })
    }
  }

  return outline
}

export {
  emptyListStatus,
  normalizeListStatus,
  seedListStatusOrder,
  reconcileListStatus,
  createFolder,
  renameFolder,
  setFolderCollapsed,
  deleteFolder,
  moveFolderToParent,
  removeItemFromStatus,
  findItemLocation,
  placeItemAfter,
  placeFolderAfter,
  moveItem,
  moveRootEntry,
  buildListOutline,
  createId
}
