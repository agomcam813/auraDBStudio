import type { Dialog, IpcMain, SafeStorage } from 'electron'
import type {
  CommitMutationsRequest,
  ConnectionConfig,
  TableDataRequest
} from '@shared/types'
import { ConnectionManager, type SecretBox } from './db/connectionManager'
import { previewMongoMutations } from './db/mongodbDriver'
import { previewMutations } from './db/sqlBuilder'

export const DB_IPC_CHANNELS = [
  'db:listConnections',
  'db:saveConnection',
  'db:deleteConnection',
  'db:testConnection',
  'db:connect',
  'db:disconnect',
  'db:getSchemas',
  'db:getSchemaDetails',
  'db:getDatabaseAdminInfo',
  'db:getColumns',
  'db:getTableData',
  'db:executeQuery',
  'db:previewMutationsSql',
  'db:commitMutations',
  'db:pickSqliteFile'
] as const

const ENC_PREFIX = 'enc:'

function createSecretBox(safeStorage?: SafeStorage): SecretBox | undefined {
  if (!safeStorage) return undefined
  return {
    encrypt(plain: string): string {
      if (!safeStorage.isEncryptionAvailable()) {
        return plain
      }
      const buf = safeStorage.encryptString(plain)
      return `${ENC_PREFIX}${buf.toString('base64')}`
    },
    decrypt(cipher: string): string {
      if (!cipher.startsWith(ENC_PREFIX)) {
        return cipher
      }
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('OS encryption unavailable')
      }
      const buf = Buffer.from(cipher.slice(ENC_PREFIX.length), 'base64')
      return safeStorage.decryptString(buf)
    }
  }
}

export let connectionManager: ConnectionManager | null = null

export function getConnectionManager(): ConnectionManager {
  if (!connectionManager) {
    throw new Error('ConnectionManager has not been initialized. Call registerDbIpcHandlers first.')
  }
  return connectionManager
}

export function registerDbIpcHandlers(
  ipcMain: IpcMain,
  dialog: Dialog,
  userDataDir: string,
  safeStorage?: SafeStorage
): ConnectionManager {
  const manager = new ConnectionManager(userDataDir, createSecretBox(safeStorage))
  connectionManager = manager

  for (const channel of DB_IPC_CHANNELS) {
    ipcMain.removeHandler(channel)
  }

  ipcMain.handle('db:listConnections', async () => {
    return manager.listConnections()
  })

  ipcMain.handle(
    'db:saveConnection',
    async (_event, conn: Omit<ConnectionConfig, 'id' | 'createdAt'> & { id?: string }) => {
      return manager.saveConnection(conn)
    }
  )

  ipcMain.handle('db:deleteConnection', async (_event, id: string) => {
    await manager.deleteConnection(id)
  })

  ipcMain.handle('db:testConnection', async (_event, conn: Partial<ConnectionConfig>) => {
    return manager.testConnection(conn)
  })

  ipcMain.handle('db:connect', async (_event, connectionId: string) => {
    return manager.connect(connectionId)
  })

  ipcMain.handle('db:disconnect', async (_event, connectionId: string) => {
    await manager.disconnect(connectionId)
  })

  ipcMain.handle('db:getSchemas', async (_event, connectionId: string) => {
    const driver = await manager.getDriver(connectionId)
    return driver.getSchemas()
  })

  ipcMain.handle('db:getSchemaDetails', async (_event, connectionId: string, schema: string) => {
    const driver = await manager.getDriver(connectionId)
    return driver.getSchemaDetails(schema)
  })

  ipcMain.handle('db:getDatabaseAdminInfo', async (_event, connectionId: string) => {
    const driver = await manager.getDriver(connectionId)
    return driver.getDatabaseAdminInfo()
  })

  ipcMain.handle(
    'db:getColumns',
    async (_event, connectionId: string, schema: string, table: string) => {
      const driver = await manager.getDriver(connectionId)
      return driver.getColumns(schema, table)
    }
  )

  ipcMain.handle('db:getTableData', async (_event, req: TableDataRequest) => {
    const driver = await manager.getDriver(req.connectionId)
    return driver.getTableData(req)
  })

  ipcMain.handle('db:executeQuery', async (_event, connectionId: string, sql: string) => {
    const driver = await manager.getDriver(connectionId)
    return driver.executeQuery(sql)
  })

  ipcMain.handle('db:previewMutationsSql', async (_event, req: CommitMutationsRequest) => {
    const config = manager.getConnection(req.connectionId)
    if (!config) {
      throw new Error(`Connection not found: ${req.connectionId}`)
    }
    if (config.dialect === 'mongodb') {
      return previewMongoMutations(req.mutations, req.table)
    }
    return previewMutations(req.mutations, req.schema, req.table, config.dialect)
  })

  ipcMain.handle('db:commitMutations', async (_event, req: CommitMutationsRequest) => {
    const driver = await manager.getDriver(req.connectionId)
    return driver.commitMutations(req.schema, req.table, req.mutations)
  })

  ipcMain.handle('db:pickSqliteFile', async (_event, mode: 'open' | 'create') => {
    const filters = [
      { name: 'SQLite / NoSQL JSON', extensions: ['sqlite', 'sqlite3', 'db', 'json'] },
      { name: 'All Files', extensions: ['*'] }
    ]
    if (mode === 'create') {
      const res = await dialog.showSaveDialog({
        title: 'Create SQLite Database',
        defaultPath: 'database.sqlite',
        filters
      })
      return res.canceled || !res.filePath ? null : res.filePath
    }
    const res = await dialog.showOpenDialog({
      title: 'Open SQLite Database',
      properties: ['openFile'],
      filters
    })
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0]
  })

  return manager
}
