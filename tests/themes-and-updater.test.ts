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

  it('includes electron-builder.yml, workflows, and open-source docs', () => {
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

    const releaseYml = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8')
    expect(releaseYml).toContain('electron-builder --publish always')
    expect(releaseYml).toContain('github.repository_owner')
  })
})
