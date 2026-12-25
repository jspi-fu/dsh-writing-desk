import test from 'node:test'
import assert from 'node:assert/strict'
import { imageRefs } from '../src/image-refs.js'
import { inspectDraftLimits, inspectPublish } from '../client/publish-check.js'
import { PLATFORM_LIMITS } from '../src/platforms.js'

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

test('还没有文件清单时合法本地引用待核实，非法引用仍直接报裂图', () => {
  assert.equal(inspectPublish(fields({ article: '![a](images/ok-name.png)' })).find(item => item.key === 'images-pending').level, 'blocker')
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
    digest: '摘'.repeat(121),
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
  }), { imageNames: new Set(['images/cover.png', 'images/real.png']) })
  assert.deepEqual(items, [])
})

test('小红书体检:标题 20、正文 1000、话题上限与至少 1 图分别报出', () => {
  const items = inspectDraftLimits({
    title: '题'.repeat(21),
    article: '文'.repeat(1001),
    tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'],
    images: [],
  }, PLATFORM_LIMITS.xiaohongshu)
  for (const key of ['title-length', 'word-count', 'tags-max', 'images-min']) {
    const hit = items.find(item => item.key === key)
    assert.ok(hit, '缺 ' + key)
    assert.equal(hit.level, 'blocker')
  }
  assert.match(items.find(item => item.key === 'title-length').text, /20/)
  assert.match(items.find(item => item.key === 'word-count').text, /1000/)
  assert.match(items.find(item => item.key === 'tags-max').text, /10/)
})

test('公众号体检保留原有提示口径，摘要与封面文案分开检查', () => {
  const items = inspectDraftLimits({
    title: 'T'.repeat(65),
    article: '# '.concat('T'.repeat(65)) + '\n\n' + '字'.repeat(30001),
    coverText: '封'.repeat(41),
    digest: '摘'.repeat(121),
    images: [{ src: 'writing-desk/files/a.png' }],
  }, PLATFORM_LIMITS.weixin)
  assert.equal(items.find(item => item.key === 'title-length').level, 'hint')
  assert.equal(items.find(item => item.key === 'word-count').level, 'hint')
  assert.equal(items.find(item => item.key === 'digest-length').level, 'hint')
  assert.equal(items.find(item => item.key === 'cover-text-length').level, 'hint')
  assert.equal(items.find(item => item.key === 'h1-duplicate').level, 'hint')
  assert.equal(items.find(item => item.key === 'cover-missing').level, 'hint')
})

test('没有 limits 时只做通用正文与标题检查，不套任何平台上限', () => {
  const items = inspectDraftLimits({ title: '题'.repeat(100), article: '正文' }, {})
  assert.deepEqual(items.map(item => item.key), [])
})

test('图片上限按真实封面、配图与正文图合计', () => {
  const article = '![a](images/a.png) ![b](images/b.png)'
  const draft = { title: '标题', article, images: [{ src: 'writing-desk/files/c.png' }], cover: { src: 'writing-desk/files/d.png' } }
  const items = inspectDraftLimits(draft, { imagesMax: 3 })
  assert.equal(items.find(item => item.key === 'images-max').level, 'hint')
  assert.equal(items.find(item => item.key === 'images-max').text.includes('4'), true)
})

test('封面比例按平台 limits 检查，已有合适取景或图片比例通过', () => {
  const draft = { title: '标题', article: '正文', cover: { src: 'writing-desk/files/cover.png', w: 1080, h: 1080 } }
  const bad = inspectDraftLimits(draft, { coverRatios: [0.75] })
  const hit = bad.find(item => item.key === 'cover-ratio')
  assert.equal(hit.level, 'hint')
  assert.match(hit.text, /0.75:1/)

  const ok = inspectDraftLimits({ ...draft, cover: { ...draft.cover, w: 750, h: 1000 } }, { coverRatios: [0.75] })
  assert.equal(ok.some(item => item.key === 'cover-ratio'), false)

  const cropped = inspectDraftLimits({ ...draft, cover: { src: draft.cover.src, crops: { head: {}, card: {} } } }, { coverRatios: [2.35, 1] })
  assert.equal(cropped.some(item => item.key === 'cover-ratio'), false)
})
