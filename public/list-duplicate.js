/**
 * Duplicate configured-list items and folders with letter-suffixed display names.
 * Pure state transforms — persistence/rerender stay in the controller.
 */
import { nextDuplicateDisplayName } from './duplicate-name.js'
import { stampGeneratedFlowLineage } from './instruments.js'
import { createFolder, placeFolderAfter, placeItemAfter } from './list-status.js'

function collectDisplayNames({ oneTimeFlows, recurringFlows, instrumentBundles, folders }) {
  return [
    ...(oneTimeFlows || []).map((flow) => flow.category || 'general'),
    ...(recurringFlows || []).map((flow) => flow.category || 'general'),
    ...(instrumentBundles || []).map((bundle) => bundle.label || bundle.instrumentType),
    ...(folders || []).map((folder) => folder.name)
  ]
}

function cloneInstrumentBundle(bundle, nextLabel, createId) {
  const nextId = createId('instrument')
  const cloned = structuredClone
    ? structuredClone(bundle)
    : JSON.parse(JSON.stringify(bundle))
  cloned.id = nextId
  cloned.label = nextLabel
  cloned.createdAt = new Date().toISOString()
  cloned.updatedAt = cloned.createdAt
  cloned.generatedFlows = stampGeneratedFlowLineage(
    Array.isArray(cloned.generatedFlows) ? cloned.generatedFlows : [],
    nextId,
    cloned.instrumentType
  )
  return cloned
}

/**
 * @returns {null | {
 *   oneTimeFlows: object[],
 *   recurringFlows: object[],
 *   instrumentBundles: object[],
 *   listStatus: object,
 *   changed: { oneTime?: boolean, recurring?: boolean, instruments?: boolean }
 * }}
 */
function duplicateConfiguredItem({
  id,
  oneTimeFlows,
  recurringFlows,
  instrumentBundles,
  listStatus,
  createId
}) {
  const names = collectDisplayNames({
    oneTimeFlows,
    recurringFlows,
    instrumentBundles,
    folders: listStatus?.folders
  })

  const oneTime = oneTimeFlows.find((flow) => flow.id === id)
  if (oneTime) {
    const nextId = createId('one')
    const category = nextDuplicateDisplayName(oneTime.category || 'general', names)
    return {
      oneTimeFlows: [...oneTimeFlows, { ...oneTime, id: nextId, category }],
      recurringFlows,
      instrumentBundles,
      listStatus: placeItemAfter(listStatus, nextId, id),
      changed: { oneTime: true }
    }
  }

  const recurring = recurringFlows.find((flow) => flow.id === id)
  if (recurring) {
    const nextId = createId('recurring')
    const category = nextDuplicateDisplayName(recurring.category || 'general', names)
    return {
      oneTimeFlows,
      recurringFlows: [...recurringFlows, { ...recurring, id: nextId, category }],
      instrumentBundles,
      listStatus: placeItemAfter(listStatus, nextId, id),
      changed: { recurring: true }
    }
  }

  const bundle = instrumentBundles.find((entry) => entry.id === id)
  if (!bundle) {
    return null
  }

  const nextLabel = nextDuplicateDisplayName(bundle.label || bundle.instrumentType, names)
  const clone = cloneInstrumentBundle(bundle, nextLabel, createId)
  return {
    oneTimeFlows,
    recurringFlows,
    instrumentBundles: [...instrumentBundles, clone],
    listStatus: placeItemAfter(listStatus, clone.id, id),
    changed: { instruments: true }
  }
}

/**
 * @returns {null | {
 *   oneTimeFlows: object[],
 *   recurringFlows: object[],
 *   instrumentBundles: object[],
 *   listStatus: object,
 *   changed: { oneTime?: boolean, recurring?: boolean, instruments?: boolean }
 * }}
 */
function duplicateFolder({
  folderId,
  oneTimeFlows,
  recurringFlows,
  instrumentBundles,
  listStatus,
  createId
}) {
  const source = listStatus.folders.find((folder) => folder.id === folderId)
  if (!source) {
    return null
  }

  let nextOneTime = oneTimeFlows
  let nextRecurring = recurringFlows
  let nextBundles = instrumentBundles
  const changed = {}

  const baseNames = collectDisplayNames({
    oneTimeFlows: nextOneTime,
    recurringFlows: nextRecurring,
    instrumentBundles: nextBundles,
    folders: listStatus.folders
  })
  const nextName = nextDuplicateDisplayName(source.name, baseNames)
  const childIds = [...(listStatus.folderItemOrder[folderId] || [])]

  let status = createFolder(listStatus, nextName)
  const newFolder = status.folders[status.folders.length - 1]
  status = placeFolderAfter(status, newFolder.id, folderId, 'folder')

  const clonedChildIds = []
  const extraNames = [nextName]

  for (const childId of childIds) {
    const usedNames = [
      ...collectDisplayNames({
        oneTimeFlows: nextOneTime,
        recurringFlows: nextRecurring,
        instrumentBundles: nextBundles,
        folders: status.folders
      }),
      ...extraNames
    ]

    const oneTime = nextOneTime.find((flow) => flow.id === childId)
    if (oneTime) {
      const nextId = createId('one')
      const category = nextDuplicateDisplayName(oneTime.category || 'general', usedNames)
      nextOneTime = [...nextOneTime, { ...oneTime, id: nextId, category }]
      extraNames.push(category)
      clonedChildIds.push(nextId)
      changed.oneTime = true
      continue
    }

    const recurring = nextRecurring.find((flow) => flow.id === childId)
    if (recurring) {
      const nextId = createId('recurring')
      const category = nextDuplicateDisplayName(recurring.category || 'general', usedNames)
      nextRecurring = [...nextRecurring, { ...recurring, id: nextId, category }]
      extraNames.push(category)
      clonedChildIds.push(nextId)
      changed.recurring = true
      continue
    }

    const bundle = nextBundles.find((entry) => entry.id === childId)
    if (!bundle) {
      continue
    }
    const nextLabel = nextDuplicateDisplayName(bundle.label || bundle.instrumentType, usedNames)
    const clone = cloneInstrumentBundle(bundle, nextLabel, createId)
    nextBundles = [...nextBundles, clone]
    extraNames.push(nextLabel)
    clonedChildIds.push(clone.id)
    changed.instruments = true
  }

  status = {
    ...status,
    folderItemOrder: {
      ...status.folderItemOrder,
      [newFolder.id]: clonedChildIds
    }
  }

  return {
    oneTimeFlows: nextOneTime,
    recurringFlows: nextRecurring,
    instrumentBundles: nextBundles,
    listStatus: status,
    changed
  }
}

export {
  collectDisplayNames,
  cloneInstrumentBundle,
  duplicateConfiguredItem,
  duplicateFolder
}
