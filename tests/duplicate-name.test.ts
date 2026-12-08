import { describe, expect, it } from 'vitest'
import {
  incrementLetterSuffix,
  nextDuplicateDisplayName,
  splitDisplayName
} from '../public/duplicate-name.js'

describe('duplicate-name', () => {
  it('splits stem and trailing letter suffix', () => {
    expect(splitDisplayName('Rent')).toEqual({ stem: 'Rent', suffix: null })
    expect(splitDisplayName('Rent B')).toEqual({ stem: 'Rent', suffix: 'B' })
    expect(splitDisplayName('Rent AA')).toEqual({ stem: 'Rent', suffix: 'AA' })
  })

  it('increments letter suffixes through Z into AA', () => {
    expect(incrementLetterSuffix(null)).toBe('B')
    expect(incrementLetterSuffix('B')).toBe('C')
    expect(incrementLetterSuffix('Z')).toBe('AA')
    expect(incrementLetterSuffix('AA')).toBe('AB')
    expect(incrementLetterSuffix('AZ')).toBe('BA')
  })

  it('allocates the next unused display name', () => {
    expect(nextDuplicateDisplayName('Rent', [])).toBe('Rent B')
    expect(nextDuplicateDisplayName('Rent B', ['Rent B'])).toBe('Rent C')
    expect(nextDuplicateDisplayName('Rent', ['Rent B', 'Rent C'])).toBe('Rent D')
    expect(nextDuplicateDisplayName('Rent Z', ['Rent Z'])).toBe('Rent AA')
  })

  it('treats any trailing letter token as a suffix (Plan A → Plan B)', () => {
    expect(nextDuplicateDisplayName('Plan A', ['Plan A'])).toBe('Plan B')
    expect(nextDuplicateDisplayName('Series B', ['Series B'])).toBe('Series C')
  })
})
