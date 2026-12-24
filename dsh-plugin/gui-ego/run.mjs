import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('writing-desk.ego.mjs', import.meta.url)).replace(/\\/g, '/')
const result = spawnSync(`ego-browser nodejs -e "await import('file:///${script}')"`, { stdio: 'inherit', shell: true })
process.exit(result.status ?? 1)
