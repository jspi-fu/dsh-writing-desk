import { describe, expect, it } from 'vitest'
import { buildClipboardMarkdown } from '../src/popup/stores/stash'

describe('buildClipboardMarkdown', () => {
  it('wraps title, source and tags in YAML frontmatter', () => {
    const markdown = buildClipboardMarkdown({
      title: '示例文章',
      url: 'https://example.com/post',
      body: '## 二级标题\n\n正文',
      tags: ['科技', 'AI'],
    })
    expect(markdown).toBe([
      '---',
      'title: "示例文章"',
      'source: "https://example.com/post"',
      'tags:',
      '  - "科技"',
      '  - "AI"',
      '---',
      '',
      '## 二级标题',
      '',
      '正文',
    ].join('\n'))
  })

  it('keeps an empty tag list valid', () => {
    const markdown = buildClipboardMarkdown({ title: '标题', url: 'https://example.com', body: '正文', tags: [] })
    expect(markdown).toContain('tags: []')
  })

  it('escapes quotes, backslashes and newlines', () => {
    const markdown = buildClipboardMarkdown({ title: 'a "quote"\\path', url: 'https://example.com', body: '', tags: ['line\nbreak'] })
    expect(markdown).toContain('title: "a \\"quote\\"\\\\path"')
    expect(markdown).toContain('  - "line\\nbreak"')
  })
})
