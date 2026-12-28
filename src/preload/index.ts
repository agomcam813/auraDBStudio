import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppUpdateStatus,
  CommitMutationsRequest,
  ConnectionConfig,
  DbApi,
  TableDataRequest
} from '@shared/types'

const dbApi: DbApi = {
  listConnections: () => ipcRenderer.invoke('db:listConnections'),
  saveConnection: (conn: Omit<ConnectionConfig, 'id' | 'createdAt'> & { id?: string }) =>
    ipcRenderer.invoke('db:saveConnection', conn),
  deleteConnection: (id: string) => ipcRenderer.invoke('db:deleteConnection', id),
  testConnection: (conn: Partial<ConnectionConfig>) =>
    ipcRenderer.invoke('db:testConnection', conn),
  connect: (connectionId: string) => ipcRenderer.invoke('db:connect', connectionId),
  disconnect: (connectionId: string) => ipcRenderer.invoke('db:disconnect', connectionId),
  getSchemas: (connectionId: string) => ipcRenderer.invoke('db:getSchemas', connectionId),
  getSchemaDetails: (connectionId: string, schema: string) =>
    ipcRenderer.invoke('db:getSchemaDetails', connectionId, schema),
  getDatabaseAdminInfo: (connectionId: string) =>
    ipcRenderer.invoke('db:getDatabaseAdminInfo', connectionId),
  getColumns: (connectionId: string, schema: string, table: string) =>
    ipcRenderer.invoke('db:getColumns', connectionId, schema, table),
  getTableData: (req: TableDataRequest) => ipcRenderer.invoke('db:getTableData', req),
  executeQuery: (connectionId: string, sql: string) =>
    ipcRenderer.invoke('db:executeQuery', connectionId, sql),
  previewMutationsSql: (req: CommitMutationsRequest) =>
    ipcRenderer.invoke('db:previewMutationsSql', req),
  commitMutations: (req: CommitMutationsRequest) =>
    ipcRenderer.invoke('db:commitMutations', req),
  pickSqliteFile: (mode: 'open' | 'create') => ipcRenderer.invoke('db:pickSqliteFile', mode),
  getUpdateStatus: () => ipcRenderer.invoke('app:getUpdateStatus'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  quitAndInstallUpdate: () => ipcRenderer.invoke('app:quitAndInstallUpdate'),
  onUpdateStatus: (callback: (status: AppUpdateStatus) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: AppUpdateStatus) => {
      callback(status)
    }
    ipcRenderer.on('app:updateStatus', handler)
    return () => {
      ipcRenderer.removeListener('app:updateStatus', handler)
    }
  }
}

contextBridge.exposeInMainWorld('dbApi', dbApi)
