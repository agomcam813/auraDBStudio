import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { getThemeMeta, isValidThemeId, THEMES } from '@renderer/hooks/useTheme'

describe('theme system', () => {
  it('provides 5 unique themes including dark palettes and one light theme', () => {
    expect(THEMES).toHaveLength(5)
    const ids = new Set(THEMES.map((t) => t.id))
    expect(ids).toEqual(new Set(['obsidian', 'dracula', 'nord', 'emerald', 'light']))
    expect(THEMES.filter((t) => t.isLight)).toHaveLength(1)
    expect(getThemeMeta('light').isLight).toBe(true)
    expect(isValidThemeId('dracula')).toBe(true)
    expect(isValidThemeId('invalid')).toBe(false)
  })
})

describe('release and community files', () => {
  const root = path.resolve(__dirname, '..')

  it('includes valid 512px PNG icon, electron-builder.yml, workflows, and open-source docs', () => {
    const required = [
      'electron-builder.yml',
      'resources/icon.ico',
      'resources/icon.png',
      '.github/workflows/ci.yml',
      '.github/workflows/release.yml',
      '.github/ISSUE_TEMPLATE/bug_report.md',
      '.github/ISSUE_TEMPLATE/feature_request.md',
      'CONTRIBUTING.md',
      'SECURITY.md',
      'CHANGELOG.md',
      'README.md',
      'LICENSE'
    ]
    for (const rel of required) {
      expect(fs.existsSync(path.join(root, rel)), `Missing ${rel}`).toBe(true)
    }

    // Verify macOS/Linux PNG icon is at least 512x512 by reading PNG IHDR header
    const pngBuf = fs.readFileSync(path.join(root, 'resources/icon.png'))
    expect(pngBuf.readUInt32BE(16)).toBeGreaterThanOrEqual(512)
    expect(pngBuf.readUInt32BE(20)).toBeGreaterThanOrEqual(512)

    // Verify Windows ICO icon is 256x256 (0 in ICONDIRENTRY represents 256px)
    const icoBuf = fs.readFileSync(path.join(root, 'resources/icon.ico'))
    expect(icoBuf.readUInt8(6)).toBe(0)
    expect(icoBuf.readUInt8(7)).toBe(0)
    expect(icoBuf.readUInt32BE(22 + 16)).toBe(256)
    expect(icoBuf.readUInt32BE(22 + 20)).toBe(256)

    // Verify author email exists for Linux .deb packaging
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    expect(pkg.author).toMatch(/<[^>]+@[^>]+>/)

    const builderYml = fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')
    expect(builderYml).toContain('productName: KalyxDB')
    expect(builderYml).toContain('appId: com.kalyxdb.app')
    expect(builderYml).toContain('provider: github')
    expect(builderYml).toContain('AppImage')
    expect(builderYml).toContain('deb')
    expect(builderYml).toContain('maintainer:')

    const releaseYml = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8')
    expect(releaseYml).toContain('shell: bash')
    expect(releaseYml).toContain('npx electron-builder --publish always')
    expect(releaseYml).not.toContain('-c.publish.')
  })
})
