import { describe, expect, it } from 'vitest'
import { createAIProcessor, type AIConfig } from '@wechatsync/core'

describe('core AI 配置契约', () => {
  it.each([undefined, {}, { provider: 'none' }] satisfies (AIConfig | undefined)[])(
    '默认配置 %o 保留本地处理行为', async config => {
      const processor = createAIProcessor(config)
      await expect(processor.optimizeTitle('原题', 'weixin')).resolves.toEqual(['原题'])
      await expect(processor.generateSummary('<p>123456789</p>', 6)).resolves.toBe('123...')
      await expect(processor.suggestTags('正文', 'weixin')).resolves.toEqual([])
      await expect(processor.adaptContent('正文', 'weixin', 'other')).resolves.toBe('正文')
    },
  )

  it.each([
    { provider: 'openai' }, { provider: 'claude' }, { provider: 'local' },
    { apiKey: 'test' }, { baseUrl: 'https://example.invalid' }, { model: 'test' },
  ])('拒绝尚不支持的运行时配置 %o', config => {
    expect(() => Reflect.apply(createAIProcessor, undefined, [config])).toThrow(/仅支持.*none/)
  })
})
