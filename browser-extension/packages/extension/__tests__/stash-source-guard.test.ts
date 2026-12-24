import { describe, expect, it, vi } from 'vitest'
import { submitWhenSourceMatches } from '../src/popup/stores/stash'

const chromeMock = (global as any).chrome as Record<string, any>

describe('提交前核对侧栏持有的页面', () => {
  it('标签页 URL 已经变化:不发送请求,交出横幅所需的当前来源', async () => {
    chromeMock.tabs.get = vi.fn(async () => ({ id: 7, url: 'https://example.com/next' }))
    const submit = vi.fn(async () => 'sent')

    const outcome = await submitWhenSourceMatches(7, 'https://example.com/old', submit)

    expect(outcome).toEqual({ sent: false, source: { tabId: 7, url: 'https://example.com/next' } })
    expect(submit).not.toHaveBeenCalled()
  })

  it('URL 一致:照常提交', async () => {
    chromeMock.tabs.get = vi.fn(async () => ({ id: 7, url: 'https://example.com/old' }))
    const submit = vi.fn(async () => 'sent')

    const outcome = await submitWhenSourceMatches(7, 'https://example.com/old', submit)

    expect(outcome).toEqual({ sent: true, result: 'sent' })
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('标签页已关闭或没有 tabId:不挡提交', async () => {
    chromeMock.tabs.get = vi.fn(async () => {
      throw new Error('No tab with id: 7')
    })
    const submit = vi.fn(async () => 'sent')

    expect(await submitWhenSourceMatches(7, 'https://example.com/old', submit)).toEqual({ sent: true, result: 'sent' })
    expect(await submitWhenSourceMatches(undefined, 'https://example.com/old', submit)).toEqual({ sent: true, result: 'sent' })
    expect(submit).toHaveBeenCalledTimes(2)
  })
})