export type ColorFormat =
  | 'hex'
  | 'hex-alpha'
  | 'rgb'
  | 'rgba'
  | 'hsl'
  | 'hsla'
  | 'oklch'
  | 'named'

export interface DetectedColor {
  raw: string
  cssColor: string
  hexForPicker: string
  format: ColorFormat
  alpha: number
  isLight: boolean
  rgb: [number, number, number]
}

export const QUICK_COLOR_PRESETS: readonly string[] = [
  '#6366F1', // indigo
  '#8B5CF6', // violet
  '#EC4899', // pink
  '#F43F5E', // rose
  '#FF7F50', // coral
  '#F59E0B', // amber
  '#10B981', // emerald
  '#14B8A6', // teal
  '#06B6D4', // cyan
  '#0EA5E9', // sky
  '#64748B', // slate
  '#71717A' // zinc
] as const

const COLOR_COLUMN_NAME_REGEX =
  /(color|colour|hex|rgb|hsl|tint|shade|accent|bg|background|foreground|fg|fill|stroke|palette|swatch|theme|status_color)/i

const NAMED_COLORS: Record<string, string> = {
  // Requested & modern UI aliases
  coral: '#ff7f50',
  crimson: '#dc143c',
  gold: '#ffd700',
  indigo: '#4b0082',
  teal: '#008080',
  tomato: '#ff6347',
  slateblue: '#6a5acd',
  emerald: '#10b981',
  amber: '#f59e0b',
  cyan: '#00ffff',
  violet: '#ee82ee',
  rose: '#f43f5e',
  sky: '#0ea5e9',
  slate: '#64748b',
  zinc: '#71717a',
  lime: '#00ff00',
  orange: '#ffa500',
  purple: '#800080',
  pink: '#ffc0cb',
  blue: '#0000ff',
  green: '#008000',
  red: '#ff0000',
  yellow: '#ffff00',
  white: '#ffffff',
  black: '#000000',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  navy: '#000080',
  maroon: '#800000',
  olive: '#808000',
  aqua: '#00ffff',
  fuchsia: '#ff00ff',
  magenta: '#ff00ff',
  turquoise: '#40e0d0',
  salmon: '#fa8072',
  plum: '#dda0dd',
  orchid: '#da70d6',
  chocolate: '#d2691e',
  sienna: '#a0522d',
  tan: '#d2b48c',
  khaki: '#f0e68c',
  mintcream: '#f5fffa',
  lavender: '#e6e6fa',
  // Extended standard CSS named colors
  aliceblue: '#f0f8ff',
  antiquewhite: '#faebd7',
  aquamarine: '#7fffd4',
  azure: '#f0ffff',
  beige: '#f5f5dc',
  bisque: '#ffe4c4',
  brown: '#a52a2a',
  burlywood: '#deb887',
  cadetblue: '#5f9ea0',
  chartreuse: '#7fff00',
  cornflowerblue: '#6495ed',
  darkblue: '#00008b',
  darkcyan: '#008b8b',
  darkgoldenrod: '#b8860b',
  darkgray: '#a9a9a9',
  darkgrey: '#a9a9a9',
  darkgreen: '#006400',
  darkmagenta: '#8b008b',
  darkolivegreen: '#556b2f',
  darkorange: '#ff8c00',
  darkorchid: '#9932cc',
  darkred: '#8b0000',
  darksalmon: '#e9967a',
  darkseagreen: '#8fbc8f',
  darkslateblue: '#483d8b',
  darkslategray: '#2f4f4f',
  darkslategrey: '#2f4f4f',
  darkturquoise: '#00ced1',
  darkviolet: '#9400d3',
  deeppink: '#ff1493',
  deepskyblue: '#00bfff',
  dimgray: '#696969',
  dimgrey: '#696969',
  dodgerblue: '#1e90ff',
  firebrick: '#b22222',
  floralwhite: '#fffaf0',
  forestgreen: '#228b22',
  gainsboro: '#dcdcdc',
  ghostwhite: '#f8f8ff',
  goldenrod: '#daa520',
  greenyellow: '#adff2f',
  honeydew: '#f0fff0',
  hotpink: '#ff69b4',
  indianred: '#cd5c5c',
  ivory: '#fffff0',
  lawngreen: '#7cfc00',
  lemonchiffon: '#fffacd',
  lightblue: '#add8e6',
  lightcoral: '#f08080',
  lightcyan: '#e0ffff',
  lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3',
  lightgreen: '#90ee90',
  lightpink: '#ffb6c1',
  lightsalmon: '#ffa07a',
  lightseagreen: '#20b2aa',
  lightskyblue: '#87cefa',
  lightslategray: '#778899',
  lightslategrey: '#778899',
  lightsteelblue: '#b0c4de',
  lightyellow: '#ffffe0',
  limegreen: '#32cd32',
  linen: '#faf0e6',
  mediumaquamarine: '#66cdaa',
  mediumblue: '#0000cd',
  mediumorchid: '#ba55d3',
  mediumpurple: '#9370db',
  mediumseagreen: '#3cb371',
  mediumslateblue: '#7b68ee',
  mediumspringgreen: '#00fa9a',
  mediumturquoise: '#48d1cc',
  mediumvioletred: '#c71585',
  midnightblue: '#191970',
  mistyrose: '#ffe4e1',
  moccasin: '#ffe4b5',
  navajowhite: '#ffdead',
  oldlace: '#fdf5e6',
  olivedrab: '#6b8e23',
  orangered: '#ff4500',
  palegoldenrod: '#eee8aa',
  palegreen: '#98fb98',
  paleturquoise: '#afeeee',
  palevioletred: '#db7093',
  papayawhip: '#ffefd5',
  peachpuff: '#ffdab9',
  peru: '#cd853f',
  powderblue: '#b0e0e6',
  rebeccapurple: '#663399',
  rosybrown: '#bc8f8f',
  royalblue: '#4169e1',
  saddlebrown: '#8b4513',
  sandybrown: '#f4a460',
  seagreen: '#2e8b57',
  seashell: '#fff5ee',
  skyblue: '#87ceeb',
  slategray: '#708090',
  slategrey: '#708090',
  snow: '#fffafa',
  springgreen: '#00ff7f',
  steelblue: '#4682b4',
  thistle: '#d8bfd8',
  wheat: '#f5deb3',
  whitesmoke: '#f5f5f5',
  yellowgreen: '#9acd32'
}

export function isColorColumnName(columnName: string): boolean {
  return COLOR_COLUMN_NAME_REGEX.test(columnName)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function byteToHex(byte: number): string {
  return clamp(Math.round(byte), 0, 255).toString(16).padStart(2, '0')
}

function rgbToHexLower(rgb: [number, number, number]): string {
  return `#${byteToHex(rgb[0])}${byteToHex(rgb[1])}${byteToHex(rgb[2])}`
}

export function getRelativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = clamp(channel, 0, 255) / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function getContrastRatio(
  rgbA: [number, number, number],
  rgbB: [number, number, number]
): number {
  const lA = getRelativeLuminance(rgbA)
  const lB = getRelativeLuminance(rgbB)
  const lighter = Math.max(lA, lB)
  const darker = Math.min(lA, lB)
  return (lighter + 0.05) / (darker + 0.05)
}

function isLightRgb(rgb: [number, number, number]): boolean {
  // Exact WCAG contrast switch point between white and black text: ~0.1791
  return getRelativeLuminance(rgb) > 0.179
}

function parseAlphaToken(token: string | undefined): number | null {
  if (token === undefined) return 1
  const trimmed = token.trim()
  if (trimmed.endsWith('%')) {
    const num = Number(trimmed.slice(0, -1))
    if (!Number.isFinite(num)) return null
    return clamp(num / 100, 0, 1)
  }
  const num = Number(trimmed)
  if (!Number.isFinite(num)) return null
  return clamp(num, 0, 1)
}

function parseAngleDegrees(token: string): number | null {
  const m = token.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+))(deg|rad|grad|turn)?$/i)
  if (!m) return null
  const val = Number(m[1])
  if (!Number.isFinite(val)) return null
  const unit = (m[2] ?? 'deg').toLowerCase()
  let deg = val
  if (unit === 'rad') deg = (val * 180) / Math.PI
  else if (unit === 'grad') deg = val * 0.9
  else if (unit === 'turn') deg = val * 360
  return ((deg % 360) + 360) % 360
}

function parseRgbChannel(token: string): number | null {
  const trimmed = token.trim()
  if (trimmed.endsWith('%')) {
    const num = Number(trimmed.slice(0, -1))
    if (!Number.isFinite(num)) return null
    return clamp(Math.round((num / 100) * 255), 0, 255)
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num)) return null
  return clamp(Math.round(num), 0, 255)
}

function parsePercentToken(token: string): number | null {
  const trimmed = token.trim()
  if (!trimmed.endsWith('%')) return null
  const num = Number(trimmed.slice(0, -1))
  if (!Number.isFinite(num)) return null
  return clamp(num / 100, 0, 1)
}

function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = ((hDeg % 360) + 360) % 360 / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r1 = 0
  let g1 = 0
  let b1 = 0
  if (hp >= 0 && hp < 1) [r1, g1, b1] = [c, x, 0]
  else if (hp >= 1 && hp < 2) [r1, g1, b1] = [x, c, 0]
  else if (hp >= 2 && hp < 3) [r1, g1, b1] = [0, c, x]
  else if (hp >= 3 && hp < 4) [r1, g1, b1] = [0, x, c]
  else if (hp >= 4 && hp < 5) [r1, g1, b1] = [x, 0, c]
  else [r1, g1, b1] = [c, 0, x]
  const m = l - c / 2
  return [
    clamp(Math.round((r1 + m) * 255), 0, 255),
    clamp(Math.round((g1 + m) * 255), 0, 255),
    clamp(Math.round((b1 + m) * 255), 0, 255)
  ]
}

function linearToSrgb(channel: number): number {
  const clamped = clamp(channel, 0, 1)
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
}

function oklchToRgb(L: number, C: number, hDeg: number): [number, number, number] {
  const rad = (hDeg * Math.PI) / 180
  const a = C * Math.cos(rad)
  const b = C * Math.sin(rad)

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b

  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_

  const rLin = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s

  return [
    clamp(Math.round(linearToSrgb(rLin) * 255), 0, 255),
    clamp(Math.round(linearToSrgb(gLin) * 255), 0, 255),
    clamp(Math.round(linearToSrgb(bLin) * 255), 0, 255)
  ]
}

function parseHex(trimmed: string): DetectedColor | null {
  if (!/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) {
    return null
  }
  const hex = trimmed.slice(1)
  let r: number
  let g: number
  let b: number
  let alpha = 1
  let format: ColorFormat = 'hex'

  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16)
    g = parseInt(hex[1] + hex[1], 16)
    b = parseInt(hex[2] + hex[2], 16)
  } else if (hex.length === 4) {
    r = parseInt(hex[0] + hex[0], 16)
    g = parseInt(hex[1] + hex[1], 16)
    b = parseInt(hex[2] + hex[2], 16)
    alpha = parseInt(hex[3] + hex[3], 16) / 255
    format = 'hex-alpha'
  } else if (hex.length === 6) {
    r = parseInt(hex.slice(0, 2), 16)
    g = parseInt(hex.slice(2, 4), 16)
    b = parseInt(hex.slice(4, 6), 16)
  } else {
    r = parseInt(hex.slice(0, 2), 16)
    g = parseInt(hex.slice(2, 4), 16)
    b = parseInt(hex.slice(4, 6), 16)
    alpha = parseInt(hex.slice(6, 8), 16) / 255
    format = 'hex-alpha'
  }

  const rgb: [number, number, number] = [r, g, b]
  return {
    raw: trimmed,
    cssColor: trimmed,
    hexForPicker: rgbToHexLower(rgb),
    format,
    alpha: Math.round(alpha * 1000) / 1000,
    isLight: isLightRgb(rgb),
    rgb
  }
}

function parseRgbFunc(trimmed: string): DetectedColor | null {
  const match = trimmed.match(/^(rgba?)\(([^()]+)\)$/i)
  if (!match) return null
  const fn = match[1].toLowerCase()
  const body = match[2].trim()

  let parts: string[]
  let alphaToken: string | undefined

  if (body.includes(',')) {
    const commaParts = body.split(',').map((p) => p.trim())
    if (commaParts.length !== 3 && commaParts.length !== 4) return null
    parts = commaParts.slice(0, 3)
    alphaToken = commaParts[3]
  } else {
    const [colorPart, slashAlpha] = body.split('/').map((p) => p.trim())
    parts = colorPart.split(/\s+/).filter(Boolean)
    if (parts.length !== 3) return null
    alphaToken = slashAlpha
  }

  const r = parseRgbChannel(parts[0])
  const g = parseRgbChannel(parts[1])
  const b = parseRgbChannel(parts[2])
  const alpha = parseAlphaToken(alphaToken)
  if (r === null || g === null || b === null || alpha === null) return null

  const rgb: [number, number, number] = [r, g, b]
  const format: ColorFormat = fn === 'rgba' || alphaToken !== undefined ? 'rgba' : 'rgb'
  return {
    raw: trimmed,
    cssColor: trimmed,
    hexForPicker: rgbToHexLower(rgb),
    format,
    alpha: Math.round(alpha * 1000) / 1000,
    isLight: isLightRgb(rgb),
    rgb
  }
}

function parseHslFunc(trimmed: string): DetectedColor | null {
  const match = trimmed.match(/^(hsla?)\(([^()]+)\)$/i)
  if (!match) return null
  const fn = match[1].toLowerCase()
  const body = match[2].trim()

  let parts: string[]
  let alphaToken: string | undefined

  if (body.includes(',')) {
    const commaParts = body.split(',').map((p) => p.trim())
    if (commaParts.length !== 3 && commaParts.length !== 4) return null
    parts = commaParts.slice(0, 3)
    alphaToken = commaParts[3]
  } else {
    const [colorPart, slashAlpha] = body.split('/').map((p) => p.trim())
    parts = colorPart.split(/\s+/).filter(Boolean)
    if (parts.length !== 3) return null
    alphaToken = slashAlpha
  }

  const h = parseAngleDegrees(parts[0])
  const s = parsePercentToken(parts[1])
  const l = parsePercentToken(parts[2])
  const alpha = parseAlphaToken(alphaToken)
  if (h === null || s === null || l === null || alpha === null) return null

  const rgb = hslToRgb(h, s, l)
  const format: ColorFormat = fn === 'hsla' || alphaToken !== undefined ? 'hsla' : 'hsl'
  return {
    raw: trimmed,
    cssColor: trimmed,
    hexForPicker: rgbToHexLower(rgb),
    format,
    alpha: Math.round(alpha * 1000) / 1000,
    isLight: isLightRgb(rgb),
    rgb
  }
}

function parseOklchFunc(trimmed: string): DetectedColor | null {
  const match = trimmed.match(/^oklch\(([^()]+)\)$/i)
  if (!match) return null
  const body = match[1].trim()
  const [colorPart, slashAlpha] = body.split('/').map((p) => p.trim())
  const parts = colorPart.split(/\s+/).filter(Boolean)
  if (parts.length !== 3) return null

  let L: number | null = null
  if (parts[0].endsWith('%')) {
    const num = Number(parts[0].slice(0, -1))
    if (Number.isFinite(num)) L = clamp(num / 100, 0, 1)
  } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(parts[0])) {
    const num = Number(parts[0])
    if (Number.isFinite(num)) L = clamp(num, 0, 1)
  }

  let C: number | null = null
  if (parts[1].endsWith('%')) {
    const num = Number(parts[1].slice(0, -1))
    if (Number.isFinite(num)) C = clamp((num / 100) * 0.4, 0, 0.5)
  } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(parts[1])) {
    const num = Number(parts[1])
    if (Number.isFinite(num)) C = Math.max(0, num)
  }

  const h = parseAngleDegrees(parts[2])
  const alpha = parseAlphaToken(slashAlpha)
  if (L === null || C === null || h === null || alpha === null) return null

  const rgb = oklchToRgb(L, C, h)
  return {
    raw: trimmed,
    cssColor: trimmed,
    hexForPicker: rgbToHexLower(rgb),
    format: 'oklch',
    alpha: Math.round(alpha * 1000) / 1000,
    isLight: isLightRgb(rgb),
    rgb
  }
}

export function detectCellColor(value: unknown, columnName: string): DetectedColor | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 64) return null

  if (trimmed.startsWith('#')) {
    return parseHex(trimmed)
  }

  const lower = trimmed.toLowerCase()
  if (lower.startsWith('rgb')) {
    return parseRgbFunc(trimmed)
  }
  if (lower.startsWith('hsl')) {
    return parseHslFunc(trimmed)
  }
  if (lower.startsWith('oklch')) {
    return parseOklchFunc(trimmed)
  }

  if (isColorColumnName(columnName) && Object.prototype.hasOwnProperty.call(NAMED_COLORS, lower)) {
    const resolvedHex = NAMED_COLORS[lower]
    const parsed = parseHex(resolvedHex)
    if (!parsed) return null
    return {
      raw: trimmed,
      cssColor: resolvedHex,
      hexForPicker: parsed.hexForPicker,
      format: 'named',
      alpha: 1,
      isLight: parsed.isLight,
      rgb: parsed.rgb
    }
  }

  return null
}

function formatAlphaNumber(alpha: number): string {
  const rounded = Math.round(clamp(alpha, 0, 1) * 1000) / 1000
  return String(rounded)
}

export function formatPickedColor(
  newHex: string,
  previousDetected?: DetectedColor | null
): string {
  const parsed = parseHex(newHex.trim())
  const upperHex = parsed ? parsed.hexForPicker.toUpperCase() : '#6366F1'
  const rgb: [number, number, number] = parsed ? parsed.rgb : [99, 102, 241]

  if (!previousDetected) return upperHex

  if (previousDetected.format === 'hex-alpha') {
    const alphaByte = byteToHex(clamp(previousDetected.alpha, 0, 1) * 255).toUpperCase()
    return `${upperHex}${alphaByte}`
  }
  if (previousDetected.format === 'rgba') {
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${formatAlphaNumber(previousDetected.alpha)})`
  }
  if (previousDetected.format === 'rgb') {
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
  }
  return upperHex
}
