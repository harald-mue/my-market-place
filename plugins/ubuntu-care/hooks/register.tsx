import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Card, Disk, Docker, Snapshot } from '../types'

// Change the tag when Card's fields change: it declines what an earlier
// version stored, which outlives a reload.
const cards = atom({ plugin: 'ubuntu-care', key: 'cards' } as const, {}, { shape: 'cards-1' })

const BAR = 18
const GIB = 1024 ** 3

function human(n: number | null | undefined): string {
  if (n === null || n === undefined) return '–'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let i = 0
  while (Math.abs(n) >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return i === 0 ? `${n} B` : `${n.toFixed(n >= 100 ? 0 : 1)} ${units[i]}`
}

function uptime(seconds: number): string {
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`
}

function level(pct: number, warn = 70, crit = 85): 'success' | 'warning' | 'error' {
  return pct >= crit ? 'error' : pct >= warn ? 'warning' : 'success'
}

/** Runs the collector and parses its JSON. */
async function collect($: EngineInterface, fast: boolean): Promise<Snapshot> {
  const env = await $.process.hookEnv()
  const script = `${env.CLAUDE_PLUGIN_ROOT}/scripts/health.mjs`
  const argv = ['node', script, ...(fast ? ['--fast'] : [])]
  const { exitCode, stdout, stderr } = await $.process.run(argv, {
    env,
    timeoutMs: fast ? 15_000 : 60_000,
  })
  if (exitCode !== 0) throw new Error(stderr.trim().split('\n').pop() || `collector exited with ${exitCode}`)
  return JSON.parse(stdout) as Snapshot
}

/** Appends a health card to the transcript and fills it in two passes. */
async function showCard($: EngineInterface): Promise<void> {
  const appended = await $.session.append({
    message: {
      type: 'system',
      name: 'ubuntu-care.health',
      content: [{ type: 'text', text: 'Machine health (ubuntu-care)' }],
    },
  })
  if (appended.deny !== undefined) return
  const id: string = appended.uuid
  const set = (card: Card) => update($, cards, all => ({ ...all, [id]: card }))
  await set({ phase: 'collecting' })
  try {
    const quick = await collect($, true)
    await set({ phase: 'partial', snapshot: quick })
    const full = await collect($, false)
    await set({ phase: 'done', snapshot: full })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await update($, cards, all => {
      const failed: Card = { ...all[id], phase: all[id]?.snapshot ? 'done' : 'error', error: message }
      return { ...all, [id]: failed }
    })
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'health',
      description: 'Show the machine health card (ubuntu-care)',
    })
    if (e.isInteractive) void showCard($)

    return started
  })

  on('command.run', { command: 'health' }, async $ => {
    void showCard($)

    return { text: 'Collecting machine health…', isTextDisplayOnly: true }
  })

  on('ui.render', { plugin: 'ubuntu-care', component: 'health' }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const id = e.requestId.replace(/^row:/, '')
    const card = (await read($, cards))[id]
    const s = card?.snapshot

    const Bar = ({ pct, color }: { pct: number; color: string }) => {
      const filled = Math.max(0, Math.min(BAR, Math.round((pct / 100) * BAR)))
      return (
        <Text>
          <Text color={color}>{'█'.repeat(filled)}</Text>
          <Text dimColor>{'░'.repeat(BAR - filled)}</Text>
        </Text>
      )
    }

    const Row = (p: { label: string; pct: number; color: string; detail: string }) => (
      <Box gap={1}>
        <Box width={9}>
          <Text bold>{p.label}</Text>
        </Box>
        <Bar pct={p.pct} color={p.color} />
        <Box width={5} justifyContent="flex-end">
          <Text color={p.color} bold>{`${Math.round(p.pct)}%`}</Text>
        </Box>
        <Text dimColor>{p.detail}</Text>
      </Box>
    )

    const pending = (v: unknown) => v === undefined
    const Chip = (p: { label: string; value: number | null | undefined; warnAt?: number }) => {
      const big = typeof p.value === 'number' && p.value >= (p.warnAt ?? 5 * GIB)
      return (
        <Text>
          <Text dimColor>{p.label} </Text>
          {pending(p.value) ? (
            <Text dimColor>…</Text>
          ) : (
            <Text color={big ? 'warning' : 'text'} bold={big}>
              {human(p.value)}
            </Text>
          )}
        </Text>
      )
    }

    const header = (
      <Box gap={1}>
        <Text color="claude" bold>
          ◆ {s?.host ?? 'Machine health'}
        </Text>
        {s && <Text dimColor>{`${s.os} · kernel ${s.kernel.split('-')[0]} · up ${uptime(s.uptimeSeconds)}`}</Text>}
        {card?.phase === 'collecting' && <Text dimColor>collecting…</Text>}
        {card?.phase === 'partial' && <Text dimColor>· measuring folders and Docker…</Text>}
      </Box>
    )

    if (!card) {
      return (
        <Box borderStyle="round" borderColor="promptBorder" paddingX={1}>
          <Text dimColor>Machine health card from an earlier session. Run /health for a fresh one.</Text>
        </Box>
      )
    }

    if (!s) {
      return (
        <Box borderStyle="round" borderColor={card.phase === 'error' ? 'error' : 'promptBorder'} paddingX={1} flexDirection="column">
          {header}
          {card.error && <Text color="error">Could not collect: {card.error}</Text>}
        </Box>
      )
    }

    const loadPct = (100 * s.load.load1) / s.load.cpus
    const memPct = s.memory.memTotal ? (100 * s.memory.memUsed) / s.memory.memTotal : 0
    const swapPct = s.memory.swapTotal ? (100 * s.memory.swapUsed) / s.memory.swapTotal : 0
    const diskPct = (d: Disk) => (d.total ? (100 * d.used) / d.total : 0)

    const docker: Docker | null | undefined = s.docker
    const r = s.reclaimable

    const warnings: { text: string; color: string }[] = []
    if (s.rebootRequired) warnings.push({ text: 'reboot required', color: 'warning' })
    if (s.updates?.security) warnings.push({ text: `${s.updates.security} security updates`, color: 'error' })
    if (s.updates?.pending) warnings.push({ text: `${s.updates.pending} updates pending`, color: 'warning' })
    if (s.failedUnits?.length) warnings.push({ text: `failed: ${s.failedUnits.join(', ')}`, color: 'error' })
    if (s.snapDisabled) warnings.push({ text: `${s.snapDisabled} old snap revisions`, color: 'warning' })
    const fullDisk = s.disks.find(d => diskPct(d) >= 85)
    const worst = Math.max(memPct, ...s.disks.map(diskPct))

    const tips: string[] = []
    if (fullDisk) tips.push('/ubuntu-care:disk-usage')
    if ((r.cache ?? 0) + (r.trash ?? 0) + (r.aptCache ?? 0) + (r.journal ?? 0) >= 2 * GIB || s.snapDisabled)
      tips.push('/ubuntu-care:system-cleanup')
    if (docker && 'reclaimable' in docker && docker.reclaimable >= 2 * GIB) tips.push('/ubuntu-care:docker-cleanup')

    return (
      <Box
        borderStyle="round"
        borderColor={worst >= 85 || warnings.some(w => w.color === 'error') ? 'warning' : 'promptBorder'}
        paddingX={1}
        flexDirection="column"
      >
        {header}
        <Box mono flexDirection="column" marginTop={1}>
          <Row
            label="CPU"
            pct={Math.min(100, loadPct)}
            color={level(loadPct, 70, 100)}
            detail={`load ${s.load.load1} · ${s.load.load5} · ${s.load.load15} on ${s.load.cpus} cores`}
          />
          <Row
            label="Memory"
            pct={memPct}
            color={level(memPct, 75, 90)}
            detail={`${human(s.memory.memUsed)} of ${human(s.memory.memTotal)}`}
          />
          {s.memory.swapTotal > 0 && (
            <Row
              label="Swap"
              pct={swapPct}
              color={level(swapPct, 50, 80)}
              detail={`${human(s.memory.swapUsed)} of ${human(s.memory.swapTotal)}`}
            />
          )}
          {s.disks.map(d => (
            <Row
              label={d.mount === '/' ? 'Disk /' : d.mount.length > 9 ? `…${d.mount.slice(-8)}` : d.mount}
              pct={diskPct(d)}
              color={level(diskPct(d))}
              detail={`${human(d.free)} free of ${human(d.total)}`}
            />
          ))}
        </Box>

        <Box flexDirection="column" marginTop={1}>
          <Text bold>Cleanup potential</Text>
          <Box gap={2} flexWrap="wrap">
            <Chip label="Cache" value={r.cache} />
            <Chip label="Trash" value={r.trash} />
            <Chip label="APT" value={r.aptCache} warnAt={GIB} />
            <Chip label="Journal" value={r.journal} warnAt={GIB} />
            <Chip label="/tmp" value={r.tmp} warnAt={2 * GIB} />
          </Box>
          <Box gap={1}>
            <Text dimColor>Docker</Text>
            {docker === undefined ? (
              <Text dimColor>…</Text>
            ) : docker === null || !docker.installed ? (
              <Text dimColor>not installed</Text>
            ) : !docker.reachable ? (
              <Text dimColor>{docker.reason}</Text>
            ) : (
              <Text>
                <Text>{human(docker.size)} used, </Text>
                <Text color={docker.reclaimable >= 10 * GIB ? 'warning' : 'success'} bold>
                  {human(docker.reclaimable)} reclaimable
                </Text>
                <Text dimColor>
                  {' ('}
                  {Object.entries(docker.kinds)
                    .filter(([, k]) => k.reclaimable > 0)
                    .map(([name, k]) => `${name.toLowerCase()} ${human(k.reclaimable)}`)
                    .join(', ')}
                  {')'}
                </Text>
              </Text>
            )}
          </Box>
        </Box>

        {warnings.length > 0 && (
          <Box gap={2} flexWrap="wrap" marginTop={1}>
            {warnings.map(w => (
              <Text color={w.color}>▲ {w.text}</Text>
            ))}
          </Box>
        )}

        {tips.length > 0 && card.phase === 'done' && (
          <Box gap={1} marginTop={1}>
            <Text dimColor>Try</Text>
            <Text color="suggestion">{tips.join('  ')}</Text>
          </Box>
        )}
        {card.error && <Text dimColor>Some values are missing: {card.error}</Text>}
      </Box>
    )
  })
}
