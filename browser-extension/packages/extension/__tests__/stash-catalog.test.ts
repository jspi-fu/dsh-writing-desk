import { describe, expect, it, vi } from 'vitest'
import {
  findCatalogItem,
  isPendingCaptureStale,
  requestStashCatalog,
  requestStashEntry,
  requestStashTags,
  type StashCatalog,
} from '../src/popup/stores/stash'

const chromeMock = (global as any).chrome as Record<string, any>

function catalogOf(items: StashCatalog['items']): StashCatalog {
  return { at: '2026-12-01T00:00:00.000Z', tags: [], urls: {}, items }
}

describe('目录:items 是真源', () => {
  it('解析 items,保留 urls/tags,坏条目丢弃', async () => {
    chromeMock.runtime.sendMessage = vi.fn(async () => ({
      at: '2026-12-01T00:00:00.000Z',
      tags: ['参考', 42],
      urls: { 'https://a/p': 'it_a', bad: 1 },
      items: {
        'https://a/p': { id: 'it_a', tags: ['参考', 'AI', 7] },
        'https://b/p': { tags: ['没有 id'] },
        bad: 'nope',
      },
    }))

    const catalog = await requestStashCatalog()

    expect(catalog.items).toEqual({ 'https://a/p': { id: 'it_a', tags: ['参考', 'AI'] } })
    expect(catalog.urls).toEqual({ 'https://a/p': 'it_a' })
    expect(catalog.tags).toEqual(['参考'])
  })

  it('已收录由 items 命中决定,条目被删除后回到可收录', () => {
    const captured = catalogOf({ 'https://a/p': { id: 'it_a', tags: ['参考'] } })
    expect(findCatalogItem(captured, 'https://a/p')).toEqual({ id: 'it_a', tags: ['参考'] })
    expect(findCatalogItem(catalogOf({}), 'https://a/p')).toBeNull()
    expect(findCatalogItem(captured, '')).toBeNull()
  })

  it('工作台改过的标签从 items 带回', () => {
    const catalog = catalogOf({ 'https://a/p': { id: 'it_a', tags: ['工作台改的标签'] } })
    expect(findCatalogItem(catalog, 'https://a/p')?.tags).toEqual(['工作台改的标签'])
  })
})

describe('乐观已收录:受理后的收敛', () => {
  const at0 = '2026-12-01T00:00:00.000Z'
  const at1 = '2026-12-01T00:00:05.000Z'
  const url = 'https://a/p'
  const catalogAt = (at: string, items: StashCatalog['items'] = {}): StashCatalog => ({ at, tags: [], urls: {}, items })

  it('受理后目录更新且没有这条 → 收敛回可收录', () => {
    expect(isPendingCaptureStale({ itemId: null, acceptedAt: at0 }, catalogAt(at1), url)).toBe(true)
  })

  it('目录不比受理时刻新且没有这条 → 仍然算已收录', () => {
    expect(isPendingCaptureStale({ itemId: null, acceptedAt: at1 }, catalogAt(at1), url)).toBe(false)
    expect(isPendingCaptureStale({ itemId: null, acceptedAt: at1 }, catalogAt(at0), url)).toBe(false)
  })

  it('目录里已出现这条 → 不由乐观态收敛', () => {
    expect(
      isPendingCaptureStale({ itemId: null, acceptedAt: at0 }, catalogAt(at1, { [url]: { id: 'it_a', tags: [] } }), url),
    ).toBe(false)
  })

  it('受理时工作台离线、没有目录修订 → 不凭时间戳收敛', () => {
    expect(isPendingCaptureStale({ itemId: null, acceptedAt: '' }, catalogAt(at1), url)).toBe(false)
  })

  it('目录取不到(at 为空) → 不收敛', () => {
    expect(isPendingCaptureStale({ itemId: 'it_a', acceptedAt: at0 }, catalogAt(''), url)).toBe(false)
  })

  it('回执带回 itemId 后,下一份没有这条的目录按到达顺序收敛', () => {
    expect(isPendingCaptureStale({ itemId: 'it_a', acceptedAt: at1 }, catalogAt(at1), url)).toBe(true)
  })
})

describe('提取结果:带结构化原因', () => {
  it('被拦下时透出 reason', async () => {
    chromeMock.runtime.sendMessage = vi.fn(async () => ({
      ok: false,
      error: '浏览器内部页面不能收录',
      reason: 'restricted',
    }))

    const result = await requestStashEntry()

    expect(result.entry).toBeNull()
    expect(result.reason).toBe('restricted')
  })

  it('未知原因不冒充结构化原因', async () => {
    chromeMock.runtime.sendMessage = vi.fn(async () => ({ ok: false, error: '炸了', reason: 'unknown' }))

    const result = await requestStashEntry()

    expect(result.reason).toBeUndefined()
    expect(result.error).toBe('炸了')
  })
})

describe('标签窄通道', () => {
  it('STASH_TAGS 发送 {operationId,url,tags} 并接回 ok/queued', async () => {
    const sendMessage = vi.fn(async () => ({ ok: true, queued: true }))
    chromeMock.runtime.sendMessage = sendMessage

    const result = await requestStashTags({ operationId: 'tags-1', url: 'https://a/p', tags: ['参考'] })

    expect(sendMessage).toHaveBeenCalledWith({
      type: 'STASH_TAGS',
      payload: { operationId: 'tags-1', url: 'https://a/p', tags: ['参考'] },
    })
    expect(result).toEqual({ ok: true, queued: true })
  })

  it('工作台拒收时给出可读错误', async () => {
    chromeMock.runtime.sendMessage = vi.fn(async () => ({ ok: false, error: 'item-not-found' }))

    const result = await requestStashTags({ operationId: 'tags-1', url: 'https://a/p', tags: [] })

    expect(result.ok).toBe(false)
    expect(result.error).toBe('item-not-found')
  })
})