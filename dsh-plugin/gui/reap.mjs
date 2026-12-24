import { execFile } from 'node:child_process'

const MARKERS = ['--profile gui-test', 'playwright_chromiumdev_profile']
const LIST_SCRIPT = [
  'Get-CimInstance Win32_Process',
  `| Where-Object { $_.CommandLine -match '${MARKERS.map(marker => marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}' }`,
  '| ForEach-Object { [pscustomobject]@{ Id = [int]$_.ProcessId; Age = [int]((Get-Date) - $_.CreationDate).TotalSeconds; Cmd = $_.CommandLine } }',
  '| ConvertTo-Json -Compress',
].join(' ')

function run(command, args) {
  return new Promise(resolve => {
    execFile(command, args, { windowsHide: true, maxBuffer: 1 << 22 }, (error, stdout) => {
      resolve(error ? '' : String(stdout).trim())
    })
  })
}

export function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return Promise.resolve(false)
  return run('taskkill', ['/pid', String(pid), '/T', '/F']).then(text => text.length > 0)
}

export function selectVerificationProcesses(rows, { minAgeSeconds = 0, exclude = [], selfPid = process.pid } = {}) {
  return rows
    .filter(row => Number.isInteger(row?.Id) && row.Id !== selfPid && !exclude.includes(row.Id))
    .filter(row => Number(row.Age) >= minAgeSeconds)
    .map(row => ({ id: row.Id, age: Number(row.Age), command: String(row.Cmd ?? '') }))
}

export async function listVerificationProcesses({ minAgeSeconds = 0, exclude = [] } = {}) {
  if (process.platform !== 'win32') return []
  const raw = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', LIST_SCRIPT])
  if (!raw) return []
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed]
  return selectVerificationProcesses(rows, { minAgeSeconds, exclude })
}

export async function reapStaleVerificationProcesses({ minAgeSeconds = 600, exclude = [], listProcesses = listVerificationProcesses, killProcess = killTree } = {}) {
  const stale = await listProcesses({ minAgeSeconds, exclude })
  const killed = []
  for (const row of stale) {
    if (await killProcess(row.id)) killed.push(row)
  }
  return killed
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  const index = process.argv.indexOf('--min-age')
  const minAgeSeconds = index >= 0 ? Number(process.argv[index + 1]) : 600
  const killed = await reapStaleVerificationProcesses({ minAgeSeconds })
  console.log(killed.length
    ? `已回收 ${killed.length} 个验证残留：${killed.map(row => `${row.id}(${row.age}s)`).join(', ')}`
    : `没有超过 ${minAgeSeconds}s 的验证残留`)
}
