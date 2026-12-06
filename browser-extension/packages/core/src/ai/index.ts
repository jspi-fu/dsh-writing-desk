export interface AIProcessor {
  optimizeTitle(title: string, platform: string): Promise<string[]>

  generateSummary(content: string, maxLength?: number): Promise<string>

  suggestTags(content: string, platform: string): Promise<string[]>

  adaptContent(
    content: string,
    sourcePlatform: string,
    targetPlatform: string
  ): Promise<string>
}

export class NoopAIProcessor implements AIProcessor {
  async optimizeTitle(title: string): Promise<string[]> {
    return [title]
  }

  async generateSummary(content: string, maxLength = 200): Promise<string> {
    const text = content.replace(/<[^>]+>/g, '').trim()
    if (text.length <= maxLength) {
      return text
    }
    return text.slice(0, maxLength - 3) + '...'
  }

  async suggestTags(): Promise<string[]> {
    return []
  }

  async adaptContent(content: string): Promise<string> {
    return content
  }
}

export type AIProcessorFactory = () => AIProcessor

export const defaultAIProcessor = new NoopAIProcessor()

export interface AIConfig {
  provider?: 'none'
}

export function createAIProcessor(config: AIConfig = {}): AIProcessor {
  if ((config.provider !== undefined && config.provider !== 'none') || Object.keys(config).some(key => key !== 'provider')) {
    throw new Error('AI 配置不受支持：当前仅支持 provider: none')
  }
  return new NoopAIProcessor()
}
