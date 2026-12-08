import { describe, expect, it } from 'vitest'
import { isEffectivelyIncluded } from '../public/list-include.js'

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
})
