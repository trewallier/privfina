/**
 * Display-name letter suffixes for duplicate actions (` B` … `Z`, then `AA` …).
 *
 * Any trailing ASCII letter token after whitespace counts as a suffix
 * (`Rent B`, `Plan A`). Duplicating `Plan A` therefore yields `Plan B`, not
 * `Plan A B` — intentional product rule for the letter-label sequence.
 */

const SUFFIX_PATTERN = /^(.*?)(?:\s+([A-Z]+))?$/

function splitDisplayName(name) {
  const trimmed = String(name ?? '').trim() || 'Item'
  const match = SUFFIX_PATTERN.exec(trimmed)
  if (!match) {
    return { stem: trimmed, suffix: null }
  }
  return {
    stem: (match[1] || trimmed).trim() || trimmed,
    suffix: match[2] || null
  }
}

function incrementLetterSuffix(suffix) {
  if (!suffix) {
    return 'B'
  }

  const chars = suffix.split('')
  for (let index = chars.length - 1; index >= 0; index -= 1) {
    if (chars[index] !== 'Z') {
      chars[index] = String.fromCharCode(chars[index].charCodeAt(0) + 1)
      return chars.join('')
    }
    chars[index] = 'A'
  }
  return `A${chars.join('')}`
}

/**
 * Next unused display name for a duplicate of `name`.
 * @param {string} name
 * @param {Iterable<string>} existingNames
 */
function nextDuplicateDisplayName(name, existingNames = []) {
  const used = new Set(
    [...existingNames]
      .map((entry) => String(entry ?? '').trim())
      .filter(Boolean)
  )

  const { stem, suffix } = splitDisplayName(name)
  let nextSuffix = suffix ? incrementLetterSuffix(suffix) : 'B'
  let candidate = `${stem} ${nextSuffix}`

  while (used.has(candidate)) {
    nextSuffix = incrementLetterSuffix(nextSuffix)
    candidate = `${stem} ${nextSuffix}`
  }

  return candidate
}

export { splitDisplayName, incrementLetterSuffix, nextDuplicateDisplayName }
