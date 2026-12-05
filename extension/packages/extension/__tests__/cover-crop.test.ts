import { describe, expect, it } from 'vitest'
import { mapSelectionToImage } from '../src/lib/cover-crop'

describe('mapSelectionToImage', () => {
  it('maps a free-ratio selection to an equal-density screenshot', () => {
    expect(mapSelectionToImage(
      { x: 25, y: 40, width: 120, height: 65 },
      { width: 1000, height: 500 },
      { width: 2000, height: 1000 },
    )).toEqual({ x: 50, y: 80, width: 240, height: 130 })
  })

  it('maps viewport coordinates when the screenshot is compressed to another size', () => {
    expect(mapSelectionToImage(
      { x: 250, y: 125, width: 500, height: 250 },
      { width: 2000, height: 1000 },
      { width: 1280, height: 640 },
    )).toEqual({ x: 160, y: 80, width: 320, height: 160 })
  })

  it('maps distinct axis scales without changing the user selection', () => {
    expect(mapSelectionToImage(
      { x: 100, y: 50, width: 300, height: 150 },
      { width: 1000, height: 500 },
      { width: 1200, height: 600 },
    )).toEqual({ x: 120, y: 60, width: 360, height: 180 })
  })

  it('accepts a selection ending at the viewport edge', () => {
    expect(mapSelectionToImage(
      { x: 900, y: 450, width: 100, height: 50 },
      { width: 1000, height: 500 },
      { width: 2000, height: 1000 },
    )).toEqual({ x: 1800, y: 900, width: 200, height: 100 })
  })

  it('rejects invalid screenshot dimensions and selection bounds', () => {
    expect(() => mapSelectionToImage(
      { x: 0, y: 0, width: 10, height: 10 },
      { width: 0, height: 500 },
      { width: 2000, height: 1000 },
    )).toThrow('screenshot dimensions must be finite and positive')
    expect(() => mapSelectionToImage(
      { x: 0, y: 0, width: 10, height: 10 },
      { width: Number.NaN, height: 500 },
      { width: 2000, height: 1000 },
    )).toThrow('screenshot dimensions must be finite and positive')
    expect(() => mapSelectionToImage(
      { x: 0, y: 0, width: 10, height: 10 },
      { width: 1000, height: 500 },
      { width: 1280, height: 720 },
    )).toThrow('screenshot image does not match the viewport ratio')
    expect(() => mapSelectionToImage(
      { x: 990, y: 0, width: 20, height: 10 },
      { width: 1000, height: 500 },
      { width: 2000, height: 1000 },
    )).toThrow('screenshot selection is outside the viewport')
    expect(() => mapSelectionToImage(
      { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 10 },
      { width: 1000, height: 500 },
      { width: 2000, height: 1000 },
    )).toThrow('screenshot selection is outside the viewport')
  })
})
