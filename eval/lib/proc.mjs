import { spawnSync } from 'node:child_process'

const quote = value => {
  const text = String(value)
  return /[\s"&^|<>()]/.test(text) || text === '' ? `"${text.replace(/"/g, '""')}"` : text
}

export function runCommand(command, args = [], options = {}) {
  const { cwd, timeoutMs = 900000, env } = options
  const commandLine = [command, ...args].map(quote).join(' ')
  const started = Date.now()
  const result = spawnSync(commandLine, {
    shell: true,
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 128 * 1024 * 1024,
    env: { ...process.env, ...env },
  })
  return {
    command: commandLine,
    cwd: cwd ?? process.cwd(),
    exitCode: result.status ?? (result.error ? -1 : 0),
    timedOut: Boolean(result.error && result.error.code === 'ETIMEDOUT'),
    error: result.error ? result.error.message : null,
    durationMs: Date.now() - started,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  }
}

export const runPnpm = (args, options) => runCommand('pnpm', args, options)

export function outputTail(text, limit = 4000) {
  const value = String(text).trim()
  if (value.length <= limit) return value
  return `...(${value.length - limit} chars truncated)...\n${value.slice(-limit)}`
}

export const combinedOutput = result => `${result.stdout.trim()}\n${result.stderr.trim()}`.trim()
