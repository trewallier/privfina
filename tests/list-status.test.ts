import { describe, expect, it } from 'vitest'
import {
  buildListOutline,
  createFolder,
  deleteFolder,
  emptyListStatus,
  moveFolderToParent,
  moveItem,
  moveRootEntry,
  normalizeListStatus,
  placeFolderAfter,
  placeItemAfter,
  reconcileListStatus,
  renameFolder,
  setFolderCollapsed
} from '../public/list-status.js'

describe('list-status', () => {
  it('normalizes empty and corrupt payloads to an empty status', () => {
    expect(normalizeListStatus(null)).toEqual(emptyListStatus())
    expect(normalizeListStatus({ folders: 'bad', rootOrder: null })).toEqual(emptyListStatus())
  })

  it('reconciles missing item ids onto root and drops stale ids', () => {
    const status = {
      folders: [{ id: 'f1', name: 'Bills', collapsed: true }],
      rootOrder: [
        { kind: 'folder', id: 'f1' },
        { kind: 'item', id: 'gone' },
        { kind: 'item', id: 'a' }
      ],
      folderItemOrder: {
        f1: ['b', 'missing'],
        orphan: ['c']
      }
    }

    const reconciled = reconcileListStatus(status, ['a', 'b', 'c'])

    expect(reconciled.folders).toEqual([{ id: 'f1', name: 'Bills', collapsed: true }])
    expect(reconciled.folderItemOrder.f1).toEqual(['b'])
    expect(reconciled.folderItemOrder.orphan).toBeUndefined()
    expect(reconciled.rootOrder).toEqual([
      { kind: 'folder', id: 'f1' },
      { kind: 'item', id: 'a' },
      { kind: 'item', id: 'c' }
    ])
  })

  it('creates, renames, collapses, and deletes folders (delete moves children to root)', () => {
    let status = reconcileListStatus(emptyListStatus(), ['a', 'b'])
    status = createFolder(status, 'Housing')
    const folderId = status.folders[0].id

    status = moveItem(status, 'a', { type: 'folder', folderId })
    status = moveItem(status, 'b', { type: 'folder', folderId, index: 0 })
    status = renameFolder(status, folderId, 'Home')
    status = setFolderCollapsed(status, folderId, true)

    expect(status.folders[0]).toMatchObject({ name: 'Home', collapsed: true })
    expect(status.folderItemOrder[folderId]).toEqual(['b', 'a'])

    status = deleteFolder(status, folderId)
    expect(status.folders).toEqual([])
    expect(status.rootOrder.map((entry) => entry.id)).toEqual(['b', 'a'])
  })

  it('builds a render outline from status and row map', () => {
    const status = {
      folders: [{ id: 'f1', name: 'Group', collapsed: false }],
      rootOrder: [
        { kind: 'item', id: 'x' },
        { kind: 'folder', id: 'f1' }
      ],
      folderItemOrder: { f1: ['y'] }
    }
    const rowsById = new Map([
      ['x', { id: 'x', label: 'X' }],
      ['y', { id: 'y', label: 'Y' }]
    ])

    expect(buildListOutline(status, rowsById)).toEqual([
      { type: 'item', row: { id: 'x', label: 'X' } },
      {
        type: 'folder',
        folder: { id: 'f1', name: 'Group', collapsed: false },
        items: [{ id: 'y', label: 'Y' }]
      }
    ])
  })

  it('reorders within the same folder using pre-move insert-before indices', () => {
    let status = reconcileListStatus(emptyListStatus(), ['a', 'b', 'c'])
    status = createFolder(status, 'Group')
    const folderId = status.folders[0].id
    status = moveItem(status, 'a', { type: 'folder', folderId })
    status = moveItem(status, 'b', { type: 'folder', folderId })
    status = moveItem(status, 'c', { type: 'folder', folderId })
    expect(status.folderItemOrder[folderId]).toEqual(['a', 'b', 'c'])

    // Move a onto c (insert before c's pre-move index 2) → a lands before c.
    status = moveItem(status, 'a', { type: 'folder', folderId, index: 2 })
    expect(status.folderItemOrder[folderId]).toEqual(['b', 'a', 'c'])

    // Move c onto b (b is at index 0) → c before b.
    status = moveItem(status, 'c', { type: 'folder', folderId, index: 0 })
    expect(status.folderItemOrder[folderId]).toEqual(['c', 'b', 'a'])
  })

  it('reorders root entries with the same insert-before semantics', () => {
    let status = reconcileListStatus(emptyListStatus(), ['a', 'b', 'c'])
    status = createFolder(status, 'Group')
    const folderId = status.folders[0].id
    // rootOrder: a, b, c, folder
    status = moveRootEntry(status, { kind: 'item', id: 'a' }, 2)
    expect(status.rootOrder.map((entry) => entry.id)).toEqual(['b', 'a', 'c', folderId])

    status = moveRootEntry(status, { kind: 'folder', id: folderId }, 0)
    expect(status.rootOrder.map((entry) => entry.id)).toEqual([folderId, 'b', 'a', 'c'])
  })

  it('nests systemKey security folders under user folders', () => {
    let status = reconcileListStatus(emptyListStatus(), ['buy-1'])
    status = createFolder(status, 'Állampapír')
    const userFolderId = status.folders[0].id
    status = createFolder(status, 'MÁK 2027/B', { systemKey: 'govsec:ktv:A270422B20' })
    const securityId = status.folders[1].id
    status = moveItem(status, 'buy-1', { type: 'folder', folderId: securityId })

    status = moveFolderToParent(status, securityId, userFolderId)
    expect(status.folders.find((folder) => folder.id === securityId)?.parentFolderId).toBe(
      userFolderId
    )
    expect(status.folderChildOrder[userFolderId]).toEqual([securityId])
    expect(status.rootOrder.some((entry) => entry.id === securityId)).toBe(false)

    const outline = buildListOutline(status, new Map([['buy-1', { id: 'buy-1' }]]))
    expect(outline).toHaveLength(1)
    expect(outline[0].children?.[0]?.folder.id).toBe(securityId)
    expect(outline[0].children?.[0]?.items).toEqual([{ id: 'buy-1' }])

    status = moveFolderToParent(status, securityId, null, 0)
    expect(status.folders.find((folder) => folder.id === securityId)?.parentFolderId).toBeUndefined()
    expect(status.rootOrder[0]).toEqual({ kind: 'folder', id: securityId })
  })

  it('reorders nested securities with insert-before among folderChildOrder', () => {
    let status = reconcileListStatus(emptyListStatus(), [])
    status = createFolder(status, 'Állampapír')
    const userFolderId = status.folders[0].id
    status = createFolder(status, 'MÁK A', { systemKey: 'govsec:ktv:a' })
    status = createFolder(status, 'MÁK B', { systemKey: 'govsec:ktv:b' })
    status = createFolder(status, 'MÁK C', { systemKey: 'govsec:ktv:c' })
    const [secA, secB, secC] = status.folders.slice(1).map((folder) => folder.id)

    status = moveFolderToParent(status, secA, userFolderId)
    status = moveFolderToParent(status, secB, userFolderId)
    status = moveFolderToParent(status, secC, userFolderId)
    expect(status.folderChildOrder[userFolderId]).toEqual([secA, secB, secC])

    status = moveFolderToParent(status, secA, userFolderId, 2)
    expect(status.folderChildOrder[userFolderId]).toEqual([secB, secA, secC])
  })

  it('places duplicated items and folders immediately below the source', () => {
    let status = reconcileListStatus(emptyListStatus(), ['a', 'b', 'c'])
    status = placeItemAfter(status, 'dup', 'a')
    expect(status.rootOrder.map((entry) => entry.id)).toEqual(['a', 'dup', 'b', 'c'])

    status = createFolder(status, 'Group')
    const folderId = status.folders[0].id
    status = moveItem(status, 'a', { type: 'folder', folderId })
    status = moveItem(status, 'b', { type: 'folder', folderId })
    status = placeItemAfter(status, 'dup-folder-child', 'a')
    expect(status.folderItemOrder[folderId]).toEqual(['a', 'dup-folder-child', 'b'])

    status = createFolder(status, 'Copy')
    const copyId = status.folders[1].id
    status = placeFolderAfter(status, copyId, folderId, 'folder')
    const folderIndexes = status.rootOrder
      .map((entry, index) => (entry.kind === 'folder' ? { id: entry.id, index } : null))
      .filter(Boolean)
    expect(folderIndexes[0]?.id).toBe(folderId)
    expect(folderIndexes[1]?.id).toBe(copyId)
    expect(folderIndexes[1]?.index).toBe((folderIndexes[0]?.index || 0) + 1)
  })
})
