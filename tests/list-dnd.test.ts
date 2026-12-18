import { describe, expect, it } from 'vitest'
import {
  clampGhostOrigin,
  LONG_PRESS_MS,
  MOVE_CANCEL_PX,
  parseDragPayload,
  readDropTarget,
  refineDropTarget,
  resolveFolderDropIndex,
  SCROLL_CLAIM_MS
} from '../public/list-dnd.js'

function dropNode(dataset) {
  const node = {
    dataset,
    closest(selector) {
      if (selector === '[data-drop-target]' && dataset.dropTarget) {
        return node
      }
      return null
    }
  }
  return node
}

describe('list-dnd helpers', () => {
  it('parses valid drag payloads and rejects corrupt ones', () => {
    expect(parseDragPayload(JSON.stringify({ kind: 'item', id: 'abc' }))).toEqual({
      kind: 'item',
      id: 'abc'
    })
    expect(parseDragPayload(JSON.stringify({ kind: 'folder', id: ' f1 ' }))).toEqual({
      kind: 'folder',
      id: 'f1'
    })
    expect(parseDragPayload('not-json')).toBeNull()
    expect(parseDragPayload(JSON.stringify({ kind: 'item' }))).toBeNull()
    expect(parseDragPayload(JSON.stringify({ kind: 'bundle', id: 'x' }))).toBeNull()
  })

  it('reads folder, folder-item, and root drop targets', () => {
    expect(
      readDropTarget(
        dropNode({
          dropTarget: 'root',
          dropIndex: '2'
        })
      )
    ).toEqual({ type: 'root', index: 2 })

    expect(
      readDropTarget(
        dropNode({
          dropTarget: 'folder',
          folderId: 'f1',
          dropIndex: '3'
        })
      )
    ).toEqual({ type: 'folder', folderId: 'f1', index: 3, dropSurface: 'folder' })

    expect(
      readDropTarget(
        dropNode({
          dropTarget: 'folder-item',
          folderId: 'f1',
          dropIndex: '1'
        })
      )
    ).toEqual({ type: 'folder', folderId: 'f1', index: 1, dropSurface: 'folder-item' })

    expect(readDropTarget(dropNode({}))).toBeNull()
    expect(readDropTarget(null)).toBeNull()
  })

  it('resolves folder-shell drop index from pointer Y among visible children', () => {
    const child = (folderId, top, height) => {
      const node = {
        dataset: { dropTarget: 'folder-item', folderId },
        getClientRects: () =>
          height > 0 || top > 0
            ? [{ top, height, bottom: top + height, width: 100, left: 0, right: 100 }]
            : [],
        getBoundingClientRect: () => ({ top, height, width: height > 0 ? 100 : 0, bottom: top + height })
      }
      return node
    }
    const root = {
      querySelectorAll(selector) {
        if (selector !== '[data-drop-target="folder-item"]') {
          return []
        }
        return [child('f1', 100, 40), child('f1', 150, 40), child('other', 200, 40)]
      }
    }

    expect(resolveFolderDropIndex(root, 'f1', 110, 3)).toBe(0)
    expect(resolveFolderDropIndex(root, 'f1', 145, 3)).toBe(1)
    expect(resolveFolderDropIndex(root, 'f1', 200, 3)).toBe(2)
    expect(resolveFolderDropIndex(root, 'f1', Number.NaN, 3)).toBe(3)
    expect(resolveFolderDropIndex({ querySelectorAll: () => [] }, 'f1', 120, 3)).toBe(3)

    expect(
      refineDropTarget(
        { type: 'folder', folderId: 'f1', index: 3, dropSurface: 'folder' },
        root,
        110
      )
    ).toEqual({ type: 'folder', folderId: 'f1', index: 0, dropSurface: 'folder' })

    expect(
      refineDropTarget(
        { type: 'folder', folderId: 'f1', index: 1, dropSurface: 'folder-item' },
        root,
        110
      )
    ).toEqual({ type: 'folder', folderId: 'f1', index: 1, dropSurface: 'folder-item' })

    expect(
      refineDropTarget(
        { type: 'folder', folderId: 'f1', index: 2, dropSurface: 'folder-security' },
        root,
        110
      )
    ).toEqual({
      type: 'folder',
      folderId: 'f1',
      index: 2,
      dropSurface: 'folder-security'
    })
  })

  it('ignores CSS-hidden dual-surface folder-item nodes when resolving insert index', () => {
    const hidden = (folderId) => ({
      dataset: { dropTarget: 'folder-item', folderId },
      getClientRects: () => [],
      getBoundingClientRect: () => ({ top: 0, height: 0, width: 0, bottom: 0 })
    })
    const visible = (folderId, top, height) => ({
      dataset: { dropTarget: 'folder-item', folderId },
      getClientRects: () => [{ top, height, bottom: top + height, width: 120, left: 0, right: 120 }],
      getBoundingClientRect: () => ({ top, height, width: 120, bottom: top + height })
    })

    // Table (hidden) precedes cards (visible), matching #configured-section mount order.
    const root = {
      querySelectorAll(selector) {
        if (selector !== '[data-drop-target="folder-item"]') {
          return []
        }
        return [
          hidden('f1'),
          hidden('f1'),
          visible('f1', 200, 40),
          visible('f1', 250, 40)
        ]
      }
    }

    expect(resolveFolderDropIndex(root, 'f1', 210, 2)).toBe(0)
    expect(resolveFolderDropIndex(root, 'f1', 255, 2)).toBe(1)
    expect(resolveFolderDropIndex(root, 'f1', 300, 2)).toBe(2)
  })

  it('clamps ghost origin inside the viewport so drag chrome cannot widen the page', () => {
    const previousInnerWidth = globalThis.innerWidth
    const previousInnerHeight = globalThis.innerHeight
    Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(globalThis, 'innerHeight', { configurable: true, value: 800 })

    expect(clampGhostOrigin(380, 10, 300, 60, 24, 16)).toEqual({
      x: 86,
      y: 4
    })
    expect(clampGhostOrigin(-40, -20, 300, 60, 24, 16)).toEqual({
      x: 4,
      y: 4
    })
    expect(clampGhostOrigin(200, 400, 300, 60, 24, 16)).toEqual({
      x: 86,
      y: 384
    })

    // Invalid widths must not disable clamping (NaN/0 would previously push ghosts off-screen).
    expect(clampGhostOrigin(380, 10, Number.NaN, 60, 24, 16).x).toBeLessThanOrEqual(386)
    expect(clampGhostOrigin(380, 10, 0, 60, 24, 16).x).toBeLessThanOrEqual(386)

    Object.defineProperty(globalThis, 'innerWidth', { configurable: true, value: previousInnerWidth })
    Object.defineProperty(globalThis, 'innerHeight', {
      configurable: true,
      value: previousInnerHeight
    })
  })

  it('keeps touch claim thresholds in a mobile-friendly band', () => {
    expect(MOVE_CANCEL_PX).toBeGreaterThanOrEqual(12)
    expect(SCROLL_CLAIM_MS).toBeGreaterThanOrEqual(120)
    expect(SCROLL_CLAIM_MS).toBeLessThan(LONG_PRESS_MS)
  })
})
