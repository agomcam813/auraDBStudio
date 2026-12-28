import fs from 'fs'
import path from 'path'
import { app, BrowserWindow, type IpcMain } from 'electron'
import updaterPkg from 'electron-updater'
import type { AppUpdateStatus } from '@shared/types'

const { autoUpdater } = updaterPkg

function extractReleaseNotes(notes: unknown): string | undefined {
  if (!notes) return undefined
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) {
    return notes
      .map((n) => (typeof n === 'object' && n !== null && 'note' in n ? String((n as { note: unknown }).note ?? '') : ''))
      .filter(Boolean)
      .join('\n')
  }
  return undefined
}

function hasFeedConfig(): boolean {
  if (!app.isPackaged) return false
  try {
    return fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
  } catch {
    return false
  }
}

export function registerAutoUpdater(ipcMain: IpcMain): void {
  const currentVersion = app.getVersion()
  const feedReady = hasFeedConfig()

  let currentStatus: AppUpdateStatus = feedReady
    ? {
        state: 'idle',
        currentVersion,
        message: 'Listo para comprobar actualizaciones en GitHub Releases.'
      }
    : {
        state: 'dev-mode',
        currentVersion,
        message:
          'Compilación local: las actualizaciones automáticas se activan al instalar desde GitHub Releases.'
      }

  const broadcast = (status: AppUpdateStatus) => {
    currentStatus = status
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('app:updateStatus', status)
      }
    }
  }

  if (feedReady) {
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true

    autoUpdater.on('checking-for-update', () => {
      broadcast({
        state: 'checking',
        currentVersion,
        message: 'Buscando nuevas versiones en GitHub Releases...'
      })
    })

    autoUpdater.on('update-available', (info) => {
      broadcast({
        state: 'available',
        currentVersion,
        availableVersion: info.version,
        releaseNotes: extractReleaseNotes(info.releaseNotes),
        message: `Nueva versión v${info.version} disponible.`
      })
    })

    autoUpdater.on('update-not-available', () => {
      broadcast({
        state: 'not-available',
        currentVersion,
        message: `Ya tienes la última versión (v${currentVersion}).`
      })
    })

    autoUpdater.on('download-progress', (progress) => {
      broadcast({
        state: 'downloading',
        currentVersion,
        availableVersion: currentStatus.availableVersion,
        progressPercent: Math.round(progress.percent),
        message: `Descargando actualización... ${Math.round(progress.percent)}%`
      })
    })

    autoUpdater.on('update-downloaded', (info) => {
      broadcast({
        state: 'downloaded',
        currentVersion,
        availableVersion: info.version,
        progressPercent: 100,
        releaseNotes: extractReleaseNotes(info.releaseNotes),
        message: `Versión v${info.version} descargada y lista para instalar.`
      })
    })

    autoUpdater.on('error', (err) => {
      broadcast({
        state: 'error',
        currentVersion,
        message: err instanceof Error ? err.message : String(err)
      })
    })

    // Silent background check 6 seconds after launch
    setTimeout(() => {
      void autoUpdater.checkForUpdates().catch(() => {})
    }, 6000)
  }

  for (const ch of [
    'app:getUpdateStatus',
    'app:checkForUpdates',
    'app:downloadUpdate',
    'app:quitAndInstallUpdate'
  ]) {
    ipcMain.removeHandler(ch)
  }

  ipcMain.handle('app:getUpdateStatus', async () => currentStatus)

  ipcMain.handle('app:checkForUpdates', async () => {
    if (!feedReady) {
      return currentStatus
    }
    try {
      await autoUpdater.checkForUpdates()
    } catch (err) {
      broadcast({
        state: 'error',
        currentVersion,
        message: err instanceof Error ? err.message : String(err)
      })
    }
    return currentStatus
  })

  ipcMain.handle('app:downloadUpdate', async () => {
    if (!feedReady) {
      return currentStatus
    }
    try {
      broadcast({
        state: 'downloading',
        currentVersion,
        availableVersion: currentStatus.availableVersion,
        progressPercent: 0,
        message: 'Iniciando descarga...'
      })
      await autoUpdater.downloadUpdate()
    } catch (err) {
      broadcast({
        state: 'error',
        currentVersion,
        message: err instanceof Error ? err.message : String(err)
      })
    }
    return currentStatus
  })

  ipcMain.handle('app:quitAndInstallUpdate', async () => {
    if (feedReady) {
      autoUpdater.quitAndInstall(false, true)
    }
  })
}
