import { describe, expect, it } from 'vitest'
import {
  QUICK_COLOR_PRESETS,
  detectCellColor,
  formatPickedColor,
  isColorColumnName
} from '@renderer/utils/colorUtils'
import {
  AUTO_REFRESH_PRESETS,
  shouldFireAutoRefresh
} from '@renderer/hooks/useAutoRefresh'

const HEX6_REGEX = /^#[0-9a-f]{6}$/i

describe('colorUtils - isColorColumnName', () => {
  it('matches color-related column names case-insensitively', () => {
    expect(isColorColumnName('color')).toBe(true)
    expect(isColorColumnName('brand_colour')).toBe(true)
    expect(isColorColumnName('hex_code')).toBe(true)
    expect(isColorColumnName('primaryRgb')).toBe(true)
    expect(isColorColumnName('HSL_VALUE')).toBe(true)
    expect(isColorColumnName('accent')).toBe(true)
    expect(isColorColumnName('bg')).toBe(true)
    expect(isColorColumnName('background')).toBe(true)
    expect(isColorColumnName('fg')).toBe(true)
    expect(isColorColumnName('status_color')).toBe(true)
    expect(isColorColumnName('theme')).toBe(true)
    expect(isColorColumnName('swatch_fill')).toBe(true)
  })

  it('rejects non-color column names', () => {
    expect(isColorColumnName('description')).toBe(false)
    expect(isColorColumnName('username')).toBe(false)
    expect(isColorColumnName('created_at')).toBe(false)
    expect(isColorColumnName('amount')).toBe(false)
  })
})

describe('colorUtils - detectCellColor', () => {
  it('detects #RGB shorthand hex in any column', () => {
    const res = detectCellColor('  #f0a  ', 'notes')
    expect(res).not.toBeNull()
    expect(res?.format).toBe('hex')
    expect(res?.hexForPicker).toBe('#ff00aa')
    expect(res?.hexForPicker).toMatch(HEX6_REGEX)
    expect(res?.alpha).toBe(1)
    expect(res?.rgb).toEqual([255, 0, 170])
  })

  it('detects #RGBA shorthand hex-alpha in any column', () => {
    const res = detectCellColor('#0f08', 'meta')
    expect(res).not.toBeNull()
    expect(res?.format).toBe('hex-alpha')
    expect(res?.hexForPicker).toBe('#00ff00')
    expect(res?.hexForPicker).toMatch(HEX6_REGEX)
    expect(res?.alpha).toBeCloseTo(136 / 255, 2)
    expect(res?.isLight).toBe(true)
  })

  it('detects #RRGGBB hex and computes luminance accurately', () => {
    const white = detectCellColor('#FFFFFF', 'value')
    expect(white?.format).toBe('hex')
    expect(white?.hexForPicker).toMatch(HEX6_REGEX)
    expect(white?.isLight).toBe(true)

    const black = detectCellColor('#000000', 'value')
    expect(black?.format).toBe('hex')
    expect(black?.hexForPicker).toBe('#000000')
    expect(black?.isLight).toBe(false)

    const darkNavy = detectCellColor('#0f172a', 'col')
    expect(darkNavy?.isLight).toBe(false)
    expect(darkNavy?.hexForPicker).toMatch(HEX6_REGEX)
  })

  it('detects #RRGGBBAA hex-alpha', () => {
    const res = detectCellColor('#6366f180', 'any_col')
    expect(res).not.toBeNull()
    expect(res?.format).toBe('hex-alpha')
    expect(res?.hexForPicker).toBe('#6366f1')
    expect(res?.hexForPicker).toMatch(HEX6_REGEX)
    expect(res?.alpha).toBeCloseTo(128 / 255, 2)
  })

  it('detects rgb() and rgba() comma and modern space/slash syntax', () => {
    const rgb = detectCellColor('rgb(255, 127, 80)', 'col')
    expect(rgb?.format).toBe('rgb')
    expect(rgb?.rgb).toEqual([255, 127, 80])
    expect(rgb?.hexForPicker).toBe('#ff7f50')
    expect(rgb?.alpha).toBe(1)

    const rgba = detectCellColor('RGBA(16, 185, 129, 0.5)', 'col')
    expect(rgba?.format).toBe('rgba')
    expect(rgba?.alpha).toBe(0.5)
    expect(rgba?.hexForPicker).toBe('#10b981')

    const modern = detectCellColor('rgb(99 102 241 / 50%)', 'col')
    expect(modern?.format).toBe('rgba')
    expect(modern?.alpha).toBe(0.5)
    expect(modern?.hexForPicker).toMatch(HEX6_REGEX)
  })

  it('detects hsl() and hsla() values', () => {
    const hsl = detectCellColor('hsl(0, 100%, 50%)', 'col')
    expect(hsl?.format).toBe('hsl')
    expect(hsl?.rgb).toEqual([255, 0, 0])
    expect(hsl?.hexForPicker).toBe('#ff0000')

    const hsla = detectCellColor('hsla(210, 100%, 50%, 0.4)', 'col')
    expect(hsla?.format).toBe('hsla')
    expect(hsla?.alpha).toBe(0.4)
    expect(hsla?.hexForPicker).toMatch(HEX6_REGEX)
  })

  it('detects oklch() values and produces valid 6-char hexForPicker', () => {
    const res = detectCellColor('oklch(0.65 0.25 264 / 0.8)', 'token')
    expect(res).not.toBeNull()
    expect(res?.format).toBe('oklch')
    expect(res?.alpha).toBe(0.8)
    expect(res?.hexForPicker).toMatch(HEX6_REGEX)
  })

  it('detects named CSS colors ONLY in color-named columns', () => {
    const inColorCol = detectCellColor('Coral', 'primary_color')
    expect(inColorCol).not.toBeNull()
    expect(inColorCol?.format).toBe('named')
    expect(inColorCol?.hexForPicker).toBe('#ff7f50')

    const emeraldInTheme = detectCellColor('emerald', 'theme')
    expect(emeraldInTheme).not.toBeNull()
    expect(emeraldInTheme?.format).toBe('named')
    expect(emeraldInTheme?.hexForPicker).toMatch(HEX6_REGEX)
    expect(emeraldInTheme?.cssColor).toMatch(HEX6_REGEX)

    // Must NOT trigger false-positive in normal text column
    expect(detectCellColor('coral', 'description')).toBeNull()
    expect(detectCellColor('gold', 'title')).toBeNull()
    expect(detectCellColor('teal', 'notes')).toBeNull()
  })

  it('ignores non-color words, invalid values, and non-strings', () => {
    expect(detectCellColor('not-a-color', 'color')).toBeNull()
    expect(detectCellColor('#12345', 'color')).toBeNull()
    expect(detectCellColor('rgb(10, 20)', 'color')).toBeNull()
    expect(detectCellColor('', 'color')).toBeNull()
    expect(detectCellColor(null, 'color')).toBeNull()
    expect(detectCellColor(123456, 'color')).toBeNull()
    expect(detectCellColor({ r: 255 }, 'color')).toBeNull()
  })

  it('exposes 12 curated quick presets all matching #rrggbb', () => {
    expect(QUICK_COLOR_PRESETS).toHaveLength(12)
    for (const preset of QUICK_COLOR_PRESETS) {
      expect(preset).toMatch(HEX6_REGEX)
    }
  })
})

describe('colorUtils - formatPickedColor', () => {
  it('returns uppercase #RRGGBB when no previous color or hex/named', () => {
    expect(formatPickedColor('#6366f1')).toBe('#6366F1')
    const prevHex = detectCellColor('#0ea5e9', 'color')
    expect(formatPickedColor('#10b981', prevHex)).toBe('#10B981')
  })

  it('preserves alpha byte for hex-alpha', () => {
    const prev = detectCellColor('#6366f180', 'color')
    expect(formatPickedColor('#ff00aa', prev)).toBe('#FF00AA80')
  })

  it('preserves rgba() format and alpha', () => {
    const prev = detectCellColor('rgba(10, 20, 30, 0.35)', 'bg_color')
    expect(formatPickedColor('#10b981', prev)).toBe('rgba(16, 185, 129, 0.35)')
  })

  it('preserves rgb() format', () => {
    const prev = detectCellColor('rgb(10, 20, 30)', 'accent')
    expect(formatPickedColor('#f43f5e', prev)).toBe('rgb(244, 63, 94)')
  })
})

describe('useAutoRefresh - shouldFireAutoRefresh & presets', () => {
  it('exports expected interval presets', () => {
    expect(AUTO_REFRESH_PRESETS).toEqual([1000, 2000, 5000, 10000, 30000, 60000])
  })

  it('does NOT fire when disabled (default OFF)', () => {
    expect(shouldFireAutoRefresh({ enabled: false, paused: false, isFetching: false })).toBe(false)
  })

  it('does NOT fire when paused (dirty changes or active edit)', () => {
    expect(shouldFireAutoRefresh({ enabled: true, paused: true, isFetching: false })).toBe(false)
  })

  it('does NOT fire while a fetch is already in flight (overlap guard)', () => {
    expect(shouldFireAutoRefresh({ enabled: true, paused: false, isFetching: true })).toBe(false)
  })

  it('fires ONLY when enabled, not paused, and not fetching', () => {
    expect(shouldFireAutoRefresh({ enabled: true, paused: false, isFetching: false })).toBe(true)
  })
})
