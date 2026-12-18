export type Disk = { mount: string; fs: string; total: number; used: number; free: number }

export type DockerKind = { count: number; active: number; size: number; reclaimable: number }

export type Docker =
  | { installed: false }
  | { installed: true; reachable: false; reason: string }
  | {
      installed: true
      reachable: true
      kinds: Record<string, DockerKind>
      size: number
      reclaimable: number
    }

/** What scripts/health.mjs prints. A value left out (undefined) was not measured yet; null means it could not be measured. */
export type Snapshot = {
  version: number
  complete: boolean
  takenAt: number
  host: string
  os: string
  kernel: string
  uptimeSeconds: number
  load: { load1: number; load5: number; load15: number; cpus: number }
  memory: { memTotal: number; memUsed: number; swapTotal: number; swapUsed: number }
  disks: Disk[]
  reclaimable: {
    cache?: number | null
    trash?: number | null
    tmp?: number | null
    aptCache?: number | null
    journal?: number | null
  }
  docker?: Docker | null
  updates: { pending: number; security: number } | null
  failedUnits: string[] | null
  snapDisabled: number | null
  rebootRequired: boolean
  durationMs: number
}

/** One health card in the transcript, keyed by its row id. */
export type Card = {
  phase: 'collecting' | 'partial' | 'done' | 'error'
  snapshot?: Snapshot
  error?: string
}

declare module 'claude-code' {
  interface PluginState {
    'ubuntu-care': { cards: Shaped<Record<string, Card>> }
  }
}
