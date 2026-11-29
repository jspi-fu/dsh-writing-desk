import test from 'node:test'
import assert from 'node:assert/strict'
import { imageRefs, inspectPublish, publishImageNames } from '../client/publish-check.js'

const fields = over => ({ title: '默认标题', article: '正文', coverText: '', cover: { src: '' }, ...over })

test('imageRefs 只取正文里的 images/ 相对引用并去重', () => {
  const refs = imageRefs('![a](images/1.png) ![b](images/1.png) ![c](images/2.webp)\n![](writing-desk/files/x.png) ![外链](https://a.example/i.png)')
  assert.deepEqual(refs, ['images/1.png', 'images/2.webp'])
})

test('阻断:正文为空', () => {
  const items = inspectPublish(fields({ article: '   ' }))
  const hit = items.find(item => item.key === 'article-empty')
  assert.equal(hit.level, 'blocker')
})

test('阻断:发布包里缺图的引用按裂图计,文案列出引用', () => {
  const items = inspectPublish(fields({ article: '![a](images/gone.png) ![b](images/in.png)' }), {
    imageNames: new Set(['images/in.png']),
  })
  const hit = items.find(item => item.key === 'broken-image')
  assert.equal(hit.level, 'blocker')
  assert.match(hit.text, /images\/gone\.png/)
  assert.doesNotMatch(hit.text, /images\/in\.png/)
})

test('裂图判定走 imageNames 集合差,齐了就不再报', () => {
  const ok = inspectPublish(fields({ article: '![a](images/in.png)' }), { imageNames: new Set(['images/in.png']) })
  assert.ok(!ok.some(item => item.key === 'broken-image'))
  const bad = inspectPublish(fields({ article: '![a](images/in.png)' }), { imageNames: new Set(['images/other.png']) })
  assert.equal(bad.find(item => item.key === 'broken-image').level, 'blocker')
})

test('裂图判定不给 imageNames 时退回形态检查', () => {
  assert.ok(!inspectPublish(fields({ article: '![a](images/ok-name.png)' })).some(item => item.key === 'broken-image'))
  const bad = inspectPublish(fields({ article: '![a](images/no-ext) ![b](images//x.png)' }))
  assert.match(bad.find(item => item.key === 'broken-image').text, /images\/no-ext/)
  assert.match(bad.find(item => item.key === 'broken-image').text, /images\/\/x\.png/)
})

test('提示:标题为空单独报;其余提示(超长标题/字数/封面/摘要/H1 重复)一稿齐报', () => {
  const empty = inspectPublish(fields({ title: '' }))
  assert.equal(empty.find(item => item.key === 'title-empty').level, 'hint')

  const items = inspectPublish(fields({
    title: 'T'.repeat(65),
    article: '# '.concat('T'.repeat(65)) + '\n\n' + '字'.repeat(30001),
    coverText: '摘'.repeat(121),
  }))
  for (const key of ['title-length', 'word-count', 'cover-missing', 'digest-length', 'h1-duplicate']) {
    const hit = items.find(item => item.key === key)
    assert.ok(hit, `缺 ${key}`)
    assert.equal(hit.level, 'hint')
  }
})

test('健康稿件没有任何条目', () => {
  const items = inspectPublish(fields({
    title: '好好写的标题',
    article: '## 小节\n\n一段足够认真的正文,引用一张真实存在的图。\n\n![图](images/real.png)',
    coverText: '一句话摘要',
    cover: { src: 'writing-desk/files/real.png' },
  }), { imageNames: new Set(['images/real.png']) })
  assert.deepEqual(items, [])
})

test('publishImageNames 汇齐正文引用与封面的落包名', () => {
  const names = publishImageNames(fields({
    article: '![a](images/a.png) ![b](images/a.png)',
    cover: { src: 'writing-desk/files/Cover.PNG' },
  }))
  assert.deepEqual([...names].sort(), ['images/a.png', 'images/cover.PNG'])
})
