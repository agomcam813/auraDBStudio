import type { DbApi } from '@shared/types'

declare global {
  interface Window {
    dbApi: DbApi
  }
}

export {}
