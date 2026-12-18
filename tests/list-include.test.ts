import { describe, expect, it } from 'vitest'
import { createIncludeSession, isEffectivelyIncluded } from '../public/list-include.js'

describe('list-include', () => {
  it('requires both item and folder include for nested items', () => {
    const folders = new Set(['f1'])
    const isFolderIncluded = (id: string) => !folders.has(id)

    expect(isEffectivelyIncluded(true, null, isFolderIncluded)).toBe(true)
    expect(isEffectivelyIncluded(false, null, isFolderIncluded)).toBe(false)
    expect(isEffectivelyIncluded(true, 'f1', isFolderIncluded)).toBe(false)
    expect(isEffectivelyIncluded(true, 'f2', isFolderIncluded)).toBe(true)

    folders.delete('f1')
    expect(isEffectivelyIncluded(true, 'f1', isFolderIncluded)).toBe(true)
    expect(isEffectivelyIncluded(false, 'f1', isFolderIncluded)).toBe(false)
  })

  it('tracks session gates without flipping peer item eyes', () => {
    const folderByItem = new Map([['child', 'f1']])
    const session = createIncludeSession({
      findFolderIdForItem: (id) => folderByItem.get(id) || null
    })

    expect(session.isItemEffectivelyIncluded('child')).toBe(true)
    session.setFolderIncluded('f1', false)
    expect(session.isFlowIncluded('child')).toBe(true)
    expect(session.isItemEffectivelyIncluded('child')).toBe(false)

    session.setFolderIncluded('f1', true)
    expect(session.isItemEffectivelyIncluded('child')).toBe(true)

    session.setFlowIncluded('child', false)
    expect(session.isItemEffectivelyIncluded('child')).toBe(false)

    session.clear()
    expect(session.isFlowIncluded('child')).toBe(true)
    expect(session.isFolderIncluded('f1')).toBe(true)
  })

  it('walks parentFolderId so excluding an ancestor folder gates nested items', () => {
    const parents = new Map([
      ['sec', 'user'],
      ['user', null]
    ])
    const session = createIncludeSession({
      findFolderIdForItem: () => 'sec',
      findParentFolderId: (id) => parents.get(id) ?? null
    })

    expect(session.isItemEffectivelyIncluded('leg')).toBe(true)
    session.setFolderIncluded('user', false)
    expect(session.isFolderIncluded('sec')).toBe(true)
    expect(session.isItemEffectivelyIncluded('leg')).toBe(false)

    session.setFolderIncluded('user', true)
    session.setFolderIncluded('sec', false)
    expect(session.isItemEffectivelyIncluded('leg')).toBe(false)
  })
})
