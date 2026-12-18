#!/usr/bin/env node
// Collect a quick, read-only health snapshot of an Ubuntu machine.
//
// Prints JSON (default) or a human-readable report (--text). All probes run
// in parallel, each with its own timeout. --fast skips the slow probes (folder
// sizes and Docker), which can take many seconds on a full disk. Nothing on
// the machine is changed. No dependencies besides Node.js.

import { execFile } from 'node:child_process'
import { existsSync, readFileSync, statfsSync } from 'node:fs'
import { cpus, homedir, hostname, loadavg, release } from 'node:os'
import { join } from 'node:path'

const HOME = homedir()
const SKIP_FS = new Set([
  'tmpfs', 'devtmpfs', 'squashfs', 'overlay', 'proc', 'sysfs', 'cgroup', 'cgroup2',
  'efivarfs', 'fuse.portal', 'fuse.gvfsd-fuse', 'nsfs', 'tracefs', 'debugfs',
  'securityfs', 'pstore', 'bpf', 'autofs', 'mqueue', 'hugetlbfs', 'configfs',
  'fusectl', 'binfmt_misc', 'ramfs', 'devpts', 'fuse.snapfuse',
])
const GIB = 1024 ** 3

/** Run a command; resolve { code, stdout, stderr }, or null when it cannot run or times out. */
function run(argv, timeoutMs = 3000) {
  return new Promise(resolve => {
    execFile(argv[0], argv.slice(1), { timeout: timeoutMs, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
      if (err && (err.code === 'ENOENT' || err.killed)) return resolve(null)
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr })
    })
  })
}

/** Size of a path in bytes, or null when missing, unreadable or too slow. */
async function duBytes(path, timeoutMs = 15000) {
  if (!existsSync(path)) return null
  const r = await run(['du', '-sb', '--one-file-system', path], timeoutMs)
  const n = r && parseInt(r.stdout.split(/\s+/)[0], 10)
  return Number.isFinite(n) ? n : null
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

function osInfo() {
  const pretty = readText('/etc/os-release').match(/^PRETTY_NAME="?([^"\n]*)"?/m)
  return {
    host: hostname(),
    os: pretty ? pretty[1] : 'Linux',
    kernel: release(),
    uptimeSeconds: Math.floor(parseFloat(readText('/proc/uptime')) || 0),
  }
}

function loadInfo() {
  const [l1, l5, l15] = loadavg().map(v => Math.round(v * 100) / 100)
  return { load1: l1, load5: l5, load15: l15, cpus: cpus().length || 1 }
}

function memInfo() {
  const m = {}
  for (const line of readText('/proc/meminfo').split('\n')) {
    const [k, v] = line.split(':')
    if (v) m[k] = parseInt(v, 10) * 1024
  }
  const total = m.MemTotal ?? 0
  const swapTotal = m.SwapTotal ?? 0
  return {
    memTotal: total,
    memUsed: total - (m.MemAvailable ?? 0),
    swapTotal,
    swapUsed: swapTotal - (m.SwapFree ?? 0),
  }
}

function disks() {
  const out = []
  const seen = new Set()
  for (const line of readText('/proc/mounts').split('\n')) {
    const [dev, rawMount, fs] = line.split(' ')
    if (!dev || !dev.startsWith('/') || SKIP_FS.has(fs) || seen.has(dev)) continue
    const mount = rawMount.replaceAll('\\040', ' ')
    if (/^\/(snap|boot\/efi|var\/snap|run)(\/|$)/.test(mount)) continue
    let st
    try {
      st = statfsSync(mount)
    } catch {
      continue
    }
    const total = st.blocks * st.bsize
    if (total < GIB) continue // ignore tiny filesystems
    seen.add(dev)
    const free = st.bavail * st.bsize
    out.push({ mount, fs, total, used: total - free, free })
  }
  out.sort((a, b) => (a.mount === '/' ? -1 : b.mount === '/' ? 1 : a.mount.localeCompare(b.mount)))
  return out.slice(0, 5)
}

async function journalBytes() {
  const r = await run(['journalctl', '--disk-usage'])
  if (!r) return null
  // "Archived and active journals take up 1.2G in the file system."
  const m = (r.stdout + r.stderr).match(/(\d+(?:[.,]\d+)?)([BKMGT])\b/)
  if (!m) return null
  const mult = { B: 1, K: 1024, M: 1024 ** 2, G: GIB, T: 1024 ** 4 }[m[2]]
  return Math.round(parseFloat(m[1].replace(',', '.')) * mult)
}

function parseDockerSize(text = '0B') {
  const m = String(text).match(/^([\d.]+)\s*([kKMGT]?B)/)
  if (!m) return 0
  const mult = { B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 }[m[2]] ?? 1
  return Math.round(parseFloat(m[1]) * mult)
}

async function dockerInfo() {
  const r = await run(['docker', 'system', 'df', '--format', '{{json .}}'], 30000)
  if (r === null) {
    const installed = (await run(['docker', '--version'], 1500)) !== null
    return installed ? { installed, reachable: false, reason: 'not reachable' } : { installed: false }
  }
  if (r.code !== 0) {
    const reason = /permission denied/i.test(r.stderr)
      ? 'no permission (user not in docker group?)'
      : 'daemon not reachable'
    return { installed: true, reachable: false, reason }
  }
  const kinds = {}
  for (const line of r.stdout.split('\n')) {
    if (!line.trim()) continue
    try {
      const row = JSON.parse(line)
      kinds[row.Type ?? '?'] = {
        count: parseInt(row.TotalCount, 10) || 0,
        active: parseInt(row.Active, 10) || 0,
        size: parseDockerSize(row.Size),
        reclaimable: parseDockerSize(row.Reclaimable),
      }
    } catch {
      // skip a line that is not JSON
    }
  }
  const sum = key => Object.values(kinds).reduce((a, k) => a + k[key], 0)
  return { installed: true, reachable: true, kinds, size: sum('size'), reclaimable: sum('reclaimable') }
}

async function updates() {
  const checker = '/usr/lib/update-notifier/apt-check'
  if (!existsSync(checker)) return null
  const r = await run([checker], 4000)
  const m = r && r.stderr.trim().match(/^(\d+);(\d+)/)
  return m ? { pending: +m[1], security: +m[2] } : null
}

async function failedUnits() {
  const r = await run(['systemctl', '--failed', '--no-legend', '--plain'])
  if (!r) return null
  return r.stdout.split('\n').filter(l => l.trim()).map(l => l.trim().split(/\s+/)[0])
}

async function snapDisabled() {
  const r = await run(['snap', 'list', '--all'])
  if (!r) return null
  return r.stdout.split('\n').slice(1).filter(l => /\bdisabled\b/.test(l)).length
}

/** Never let one probe break the snapshot. */
const safe = p => p.catch(() => null)

export async function collect({ fast = false } = {}) {
  const started = Date.now()
  const slow = fn => (fast ? Promise.resolve(undefined) : fn())
  const [cache, trash, tmp, aptCache, journal, docker, upd, failed, snaps] = await Promise.all([
    slow(() => duBytes(join(HOME, '.cache'))),
    slow(() => duBytes(join(HOME, '.local/share/Trash'))),
    slow(() => duBytes('/tmp')),
    slow(() => duBytes('/var/cache/apt/archives')),
    journalBytes(),
    slow(() => dockerInfo()),
    updates(),
    failedUnits(),
    snapDisabled(),
  ].map(safe))
  return {
    version: 1,
    complete: !fast,
    takenAt: Math.floor(started / 1000),
    ...osInfo(),
    load: loadInfo(),
    memory: memInfo(),
    disks: disks(),
    reclaimable: { cache, trash, tmp, aptCache, journal },
    docker,
    updates: upd,
    failedUnits: failed,
    snapDisabled: snaps,
    rebootRequired: existsSync('/var/run/reboot-required'),
    durationMs: Date.now() - started,
  }
}

export function human(n) {
  if (n === null || n === undefined) return '-'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let i = 0
  while (Math.abs(n) >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return i === 0 ? `${n} B` : `${n.toFixed(1)} ${units[i]}`
}

export function asText(h) {
  const lines = [`${h.host} | ${h.os} | kernel ${h.kernel} | up ${Math.floor(h.uptimeSeconds / 3600)} h`]
  const ld = h.load
  lines.push(`Load: ${ld.load1} / ${ld.load5} / ${ld.load15} on ${ld.cpus} CPUs`)
  const m = h.memory
  lines.push(`Memory: ${human(m.memUsed)} of ${human(m.memTotal)} | Swap: ${human(m.swapUsed)} of ${human(m.swapTotal)}`)
  for (const d of h.disks) {
    const pct = d.total ? Math.round((100 * d.used) / d.total) : 0
    lines.push(`Disk ${d.mount}: ${pct}% used, ${human(d.free)} free of ${human(d.total)}`)
  }
  const r = Object.entries(h.reclaimable).filter(([, v]) => v !== null && v !== undefined)
  lines.push('Cleanup candidates: ' + r.map(([k, v]) => `${k} ${human(v)}`).join(', '))
  const dk = h.docker
  if (dk?.reachable) lines.push(`Docker: ${human(dk.size)} used, ${human(dk.reclaimable)} reclaimable`)
  else if (dk?.installed) lines.push(`Docker: ${dk.reason}`)
  if (h.updates) lines.push(`Updates: ${h.updates.pending} pending (${h.updates.security} security)`)
  if (h.failedUnits?.length) lines.push(`Failed units: ${h.failedUnits.join(', ')}`)
  if (h.snapDisabled) lines.push(`Old snap revisions: ${h.snapDisabled}`)
  if (h.rebootRequired) lines.push('Reboot required')
  return lines.join('\n')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const snapshot = await collect({ fast: process.argv.includes('--fast') })
  console.log(process.argv.includes('--text') ? asText(snapshot) : JSON.stringify(snapshot))
}
