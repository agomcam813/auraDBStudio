import fs from 'fs'
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
import { join } from 'path'
import { registerDbIpcHandlers, connectionManager } from './ipc'
import { registerAutoUpdater } from './updater'

function migrateLegacyUserData(targetDir: string): void {
  try {
    const legacyDir = join(app.getPath('appData'), 'auradb-studio')
    if (legacyDir === targetDir || !fs.existsSync(legacyDir)) return
    const targetConnections = join(targetDir, 'connections.json')
    if (fs.existsSync(targetConnections)) return

    fs.mkdirSync(targetDir, { recursive: true })
    for (const file of [
      'connections.json',
      'demo-state.json',
      'demo-workspace.sqlite',
      'demo-nosql.json'
    ]) {
      const src = join(legacyDir, file)
      const dst = join(targetDir, file)
      if (fs.existsSync(src) && !fs.existsSync(dst)) {
        fs.copyFileSync(src, dst)
      }
    }
  } catch (err) {
    console.error('[KalyxDB] Error migrating legacy user data:', err)
  }
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#09090b',
    title: 'KalyxDB',
    icon: join(__dirname, '../../resources/icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.on('ready-to-show', () => {
    win.show()
  })

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.kalyxdb.app')

  const userDataDir = app.getPath('userData')
  migrateLegacyUserData(userDataDir)

  const manager = registerDbIpcHandlers(
    ipcMain,
    dialog,
    userDataDir,
    safeStorage
  )
  registerAutoUpdater(ipcMain)

  try {
    await manager.ensureDemoSeeded()
  } catch (err) {
    console.error('[KalyxDB] Error seeding demo database:', err)
  }

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('before-quit', async () => {
  if (connectionManager) {
    try {
      await connectionManager.disconnectAll()
    } catch (err) {
      console.error('[KalyxDB] Error disconnecting drivers:', err)
    }
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
