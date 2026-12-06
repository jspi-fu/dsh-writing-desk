type LogLevel = 'debug' | 'info' | 'warn' | 'error'

interface LoggerConfig {
  enabled: boolean
  level: LogLevel
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

const isProd = import.meta.env.PROD

let config: LoggerConfig = {
  enabled: true,
  level: isProd ? 'warn' : 'debug',
}

async function loadConfig() {
  try {
    const result = await chrome.storage.local.get('loggerConfig')
    if (result.loggerConfig) {
      config = { ...config, ...result.loggerConfig }
    }
  } catch {
  }
}

loadConfig()

export async function setLoggerConfig(newConfig: Partial<LoggerConfig>) {
  config = { ...config, ...newConfig }
  await chrome.storage.local.set({ loggerConfig: config })
}

export function getLoggerConfig(): LoggerConfig {
  return { ...config }
}

export function createLogger(prefix: string) {
  const shouldLog = (level: LogLevel): boolean => {
    if (!config.enabled) return false
    return LOG_LEVELS[level] >= LOG_LEVELS[config.level]
  }

  return {
    debug: (...args: unknown[]) => {
      if (shouldLog('debug')) {
        console.log(`[${prefix}]`, ...args)
      }
    },
    info: (...args: unknown[]) => {
      if (shouldLog('info')) {
        console.log(`[${prefix}]`, ...args)
      }
    },
    warn: (...args: unknown[]) => {
      if (shouldLog('warn')) {
        console.warn(`[${prefix}]`, ...args)
      }
    },
    error: (...args: unknown[]) => {
      if (shouldLog('error')) {
        console.error(`[${prefix}]`, ...args)
      }
    },
  }
}

export const logger = createLogger('WechatSync')
