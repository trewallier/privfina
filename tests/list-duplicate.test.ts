import { describe, expect, it } from 'vitest'
import {
  collectDisplayNames,
  duplicateConfiguredItem,
  duplicateFolder
} from '../public/list-duplicate.js'
import { createFolder, emptyListStatus, moveItem, reconcileListStatus } from '../public/list-status.js'

describe('list-duplicate', () => {
  it('collects display names from flows, bundles, and folders', () => {
    expect(
      collectDisplayNames({
        oneTimeFlows: [{ category: 'Bonus' }],
        recurringFlows: [{ category: 'Rent' }],
        instrumentBundles: [{ label: 'Paycheck' }],
        folders: [{ name: 'Housing' }]
      })
    ).toEqual(['Bonus', 'Rent', 'Paycheck', 'Housing'])
  })

  it('duplicates a one-time item below the source with a letter suffix', () => {
    let listStatus = reconcileListStatus(emptyListStatus(), ['a', 'b'])
    const result = duplicateConfiguredItem({
      id: 'a',
      oneTimeFlows: [
        { id: 'a', category: 'Bonus', amount: 10, direction: 'inflow', date: '2024-01-01' },
        { id: 'b', category: 'Gift', amount: 5, direction: 'inflow', date: '2024-02-01' }
      ],
      recurringFlows: [],
      instrumentBundles: [],
      listStatus,
      createId: (prefix) => `${prefix}-dup`
    })

    expect(result?.changed).toEqual({ oneTime: true })
    expect(result?.oneTimeFlows).toHaveLength(3)
    expect(result?.oneTimeFlows[2]).toMatchObject({ id: 'one-dup', category: 'Bonus B' })
    expect(result?.listStatus.rootOrder.map((entry: { id: string }) => entry.id)).toEqual([
      'a',
      'one-dup',
      'b'
    ])
  })

  it('deep-copies a folder and places it below the source', () => {
    let listStatus = reconcileListStatus(emptyListStatus(), ['child'])
    listStatus = createFolder(listStatus, 'Bills')
    const folderId = listStatus.folders[0].id
    listStatus = moveItem(listStatus, 'child', { type: 'folder', folderId })

    const result = duplicateFolder({
      folderId,
      oneTimeFlows: [
        { id: 'child', category: 'Rent', amount: 1, direction: 'outflow', date: '2024-01-01' }
      ],
      recurringFlows: [],
      instrumentBundles: [],
      listStatus,
      createId: (prefix) => `${prefix}-copy`
    })

    expect(result?.changed).toEqual({ oneTime: true })
    expect(result?.oneTimeFlows).toHaveLength(2)
    expect(result?.oneTimeFlows[1]).toMatchObject({ category: 'Rent B' })
    expect(result?.listStatus.folders.map((folder: { name: string }) => folder.name)).toEqual([
      'Bills',
      'Bills B'
    ])
    const copyId = result?.listStatus.folders[1].id
    expect(result?.listStatus.folderItemOrder[copyId || '']).toEqual(['one-copy'])
    const rootFolderIds = result?.listStatus.rootOrder
      .filter((entry: { kind: string }) => entry.kind === 'folder')
      .map((entry: { id: string }) => entry.id)
    expect(rootFolderIds).toEqual([folderId, copyId])
  })
})
