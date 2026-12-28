import fs from 'fs'
import path from 'path'
import type { ConnectionConfig } from '@shared/types'
import { loadSqlJs, writeDatabaseAtomic } from './sqliteDriver'

export const DEMO_CONNECTION_ID = 'demo-auradb-sqlite'
export const DEMO_DB_FILENAME = 'demo-workspace.sqlite'

const DEMO_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS brand_palettes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_name TEXT NOT NULL,
  primary_color TEXT,
  accent_color TEXT,
  surface_rgba TEXT,
  glow_hsl TEXT,
  badge_tint TEXT,
  is_active INTEGER DEFAULT 1,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT,
  swatch_hex TEXT,
  price REAL,
  stock INTEGER,
  metadata_json TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_email TEXT,
  status TEXT,
  status_color TEXT,
  total_amount REAL,
  created_at TEXT
);
`

export async function ensureDemoDatabase(
  userDataDir: string
): Promise<{ filePath: string; connection: ConnectionConfig }> {
  fs.mkdirSync(userDataDir, { recursive: true })
  const filePath = path.join(userDataDir, DEMO_DB_FILENAME)

  if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) {
    const SQL = await loadSqlJs()
    const db = new SQL.Database()
    try {
      db.run(DEMO_SCHEMA_SQL)

      const palettes = [
        [
          'Aura Indigo',
          '#6366F1',
          '#EC4899',
          'rgba(15, 23, 42, 0.85)',
          'hsl(199, 89%, 48%)',
          'indigo',
          1,
          '2026-04-01T09:15:00.000Z'
        ],
        [
          'Neon Berry',
          '#EC4899',
          '#8B5CF6',
          'rgba(30, 12, 36, 0.82)',
          'hsl(330, 81%, 60%)',
          'crimson',
          1,
          '2026-04-02T11:30:00.000Z'
        ],
        [
          'Emerald Pulse',
          '#10B981',
          '#06B6D4AA',
          'rgba(6, 78, 59, 0.78)',
          'hsl(160, 84%, 39%)',
          'teal',
          1,
          '2026-04-03T14:20:00.000Z'
        ],
        [
          'Amber Forge',
          '#F59E0B',
          '#EF4444',
          'rgba(69, 26, 3, 0.88)',
          'hsl(38, 92%, 50%)',
          'gold',
          1,
          '2026-04-04T08:45:00.000Z'
        ],
        [
          'Cyan Glass',
          '#06B6D4AA',
          '#3B82F6',
          'rgba(8, 51, 68, 0.75)',
          'hsl(189, 94%, 43%)',
          'teal',
          1,
          '2026-04-05T16:10:00.000Z'
        ],
        [
          'Coral Reef',
          '#FF7F50',
          '#F43F5E',
          'rgba(28, 25, 23, 0.9)',
          'hsl(16, 100%, 66%)',
          'coral',
          1,
          '2026-04-06T12:00:00.000Z'
        ],
        [
          'Violet Mist',
          '#7C3AED',
          '#A78BFA',
          'rgba(46, 16, 101, 0.8)',
          'hsl(262, 83%, 58%)',
          'violet',
          0,
          '2026-04-07T19:25:00.000Z'
        ],
        [
          'Crimson Slate',
          '#DC2626',
          '#FB923C',
          'rgba(15, 23, 42, 0.92)',
          'hsl(0, 72%, 51%)',
          'crimson',
          1,
          '2026-04-08T10:05:00.000Z'
        ]
      ]

      const insertPalette = db.prepare(
        `INSERT INTO brand_palettes (brand_name, primary_color, accent_color, surface_rgba, glow_hsl, badge_tint, is_active, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const row of palettes) {
        insertPalette.run(row)
      }
      insertPalette.free()

      const products = [
        [
          'AUR-001',
          'Lumen Mechanical Keyboard',
          'Peripherals',
          '#6366F1',
          189.0,
          42,
          JSON.stringify({ switches: 'tactile', layout: '75%', wireless: true })
        ],
        [
          'AUR-002',
          'Prism Studio Monitor',
          'Displays',
          '#06B6D4AA',
          649.99,
          14,
          JSON.stringify({ size: '27in', panel: 'IPS', refreshHz: 144 })
        ],
        [
          'AUR-003',
          'Pulse Desk Lamp',
          'Lighting',
          '#F59E0B',
          79.5,
          88,
          JSON.stringify({ lumens: 950, dimmable: true })
        ],
        [
          'AUR-004',
          'Echo Acoustic Panels',
          'Workspace',
          '#10B981',
          129.0,
          31,
          JSON.stringify({ count: 12, nrc: 0.85 })
        ],
        [
          'AUR-005',
          'Nova Ergonomic Mouse',
          'Peripherals',
          '#EC4899',
          99.0,
          67,
          JSON.stringify({ dpi: 26000, weightGrams: 58 })
        ],
        [
          'AUR-006',
          'Obsidian Laptop Stand',
          'Workspace',
          '#1E293B',
          59.0,
          112,
          JSON.stringify({ material: 'anodized-aluminum', adjustable: true })
        ],
        [
          'AUR-007',
          'Coral Keycap Set',
          'Accessories',
          'coral',
          48.0,
          53,
          JSON.stringify({ profile: 'Cherry', material: 'PBT' })
        ],
        [
          'AUR-008',
          'Violet USB-C Dock',
          'Connectivity',
          'violet',
          159.0,
          26,
          JSON.stringify({ ports: 11, pdWatts: 100 })
        ],
        [
          'AUR-009',
          'Gold Coiled Cable',
          'Accessories',
          'gold',
          34.5,
          140,
          JSON.stringify({ connector: 'aviator', lengthMeters: 1.8 })
        ],
        [
          'AUR-010',
          'Teal Wrist Rest',
          'Accessories',
          'teal',
          29.0,
          75,
          JSON.stringify({ size: 'TKL', fill: 'memory-foam' })
        ]
      ]

      const insertProduct = db.prepare(
        `INSERT INTO products (sku, name, category, swatch_hex, price, stock, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      for (const row of products) {
        insertProduct.run(row)
      }
      insertProduct.free()

      const orders = [
        ['maya.lin@kalyxdb.dev', 'delivered', '#10B981', 378.0, '2026-04-01T10:12:00.000Z'],
        ['lucas.ortiz@acme.io', 'shipped', '#06B6D4', 649.99, '2026-04-02T13:40:00.000Z'],
        ['nina.patel@northstar.co', 'processing', '#F59E0B', 208.5, '2026-04-03T08:05:00.000Z'],
        ['devon.cho@pixelcraft.app', 'pending', '#6366F1', 129.0, '2026-04-04T15:22:00.000Z'],
        ['sofia.rossi@studio.it', 'delivered', '#10B981', 198.0, '2026-04-05T09:50:00.000Z'],
        ['ethan.brooks@cloudify.net', 'cancelled', '#EF4444', 159.0, '2026-04-06T18:14:00.000Z'],
        ['hana.sato@kairo.jp', 'shipped', '#06B6D4', 82.5, '2026-04-07T07:33:00.000Z'],
        ['mateo.silva@lumen.br', 'delivered', '#10B981', 288.0, '2026-04-08T11:48:00.000Z'],
        ['claire.dubois@atelier.fr', 'processing', '#F59E0B', 48.0, '2026-04-09T16:02:00.000Z'],
        ['omar.hassan@orbit.dev', 'refunded', '#EC4899', 99.0, '2026-04-10T14:19:00.000Z']
      ]

      const insertOrder = db.prepare(
        `INSERT INTO orders (customer_email, status, status_color, total_amount, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      for (const row of orders) {
        insertOrder.run(row)
      }
      insertOrder.free()

      writeDatabaseAtomic(filePath, db.export())
    } finally {
      db.close()
    }
  }

  const connection: ConnectionConfig = {
    id: DEMO_CONNECTION_ID,
    name: 'KalyxDB Demo (SQLite)',
    dialect: 'sqlite',
    colorTag: '#6366F1',
    database: DEMO_DB_FILENAME,
    filePath,
    isDemo: true,
    createdAt: new Date().toISOString()
  }

  return { filePath, connection }
}

export const DEMO_NOSQL_CONNECTION_ID = 'demo-nosql-studio'
export const DEMO_NOSQL_FILENAME = 'demo-nosql.json'

export function ensureDemoNoSqlDatabase(userDataDir: string): {
  filePath: string
  connection: ConnectionConfig
} {
  fs.mkdirSync(userDataDir, { recursive: true })
  const filePath = path.join(userDataDir, DEMO_NOSQL_FILENAME)

  if (!fs.existsSync(filePath)) {
    const seed = {
      design_tokens: [
        {
          _id: 'tok_001',
          name: 'Indigo Pulse',
          active: true,
          palette: {
            primary: '#6366F1',
            accent: '#EC4899',
            surface: 'rgba(15, 23, 42, 0.85)',
            glow: 'hsl(239, 84%, 67%)'
          },
          tags: ['dark', 'brand', 'modern']
        },
        {
          _id: 'tok_002',
          name: 'Emerald Mint',
          active: true,
          palette: {
            primary: '#10B981',
            accent: '#06B6D4',
            surface: 'rgba(6, 78, 59, 0.72)',
            glow: 'hsl(160, 84%, 39%)'
          },
          tags: ['fresh', 'success', 'ui']
        },
        {
          _id: 'tok_003',
          name: 'Coral Sunset',
          active: false,
          palette: {
            primary: '#FF7F50',
            accent: '#F59E0B',
            surface: 'rgba(28, 25, 23, 0.9)',
            glow: 'hsl(16, 100%, 66%)'
          },
          tags: ['warm', 'editorial']
        }
      ],
      user_events: [
        {
          _id: 'evt_101',
          type: 'theme_changed',
          user: { name: 'Elena', plan: 'pro' },
          payload: { from: 'obsidian', to: 'dracula', accent: '#BD93F9' },
          createdAt: '2026-12-28T11:20:00.000Z'
        },
        {
          _id: 'evt_102',
          type: 'query_executed',
          user: { name: 'Marcos', plan: 'team' },
          payload: { durationMs: 14, rows: 120, cached: true },
          createdAt: '2026-12-28T11:45:00.000Z'
        }
      ],
      app_configs: [
        {
          _id: 'cfg_global',
          environment: 'production',
          autoRefreshDefault: false,
          limits: { maxTabs: 24, pageSize: 50, timeoutMs: 5000 }
        }
      ]
    }
    fs.writeFileSync(filePath, JSON.stringify(seed, null, 2), 'utf-8')
  }

  const connection: ConnectionConfig = {
    id: DEMO_NOSQL_CONNECTION_ID,
    name: 'Demo NoSQL (Documentos)',
    dialect: 'mongodb',
    colorTag: '#22C55E',
    database: DEMO_NOSQL_FILENAME,
    filePath,
    isDemo: true,
    createdAt: new Date().toISOString()
  }

  return { filePath, connection }
}
