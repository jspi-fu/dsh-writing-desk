import assert from 'node:assert/strict'
import test from 'node:test'
import { dispatchDraftGroups, inspectTargetDraft, switchWorkDraft } from '../client/variant-client.js'
import { openWorkDraft } from '../client/work-save.js'
import { renderNeutralPage } from '../client/template.js'

const tick = () => new Promise(resolve => setImmediate(resolve))

const work = () => ({
  id: 'work-multiple',
  current: { title: '通用标题', article: '通用正文', rev: 8, contentRev: 5, cover: { src: 'general.png' }, themeId: 'serif' },
  variants: {
    weixin: { current: { title: '公众号标题', article: '公众号正文', rev: 2, contentRev: 1, cover: { src: 'weixin.png' } } },
    zhihu: { current: { title: '知乎标题', article: '知乎正文', rev: 3, contentRev: 2, images: [{ ref: '图一', file: 'zhihu.png' }] } },
    'cms-blog': { current: { title: '博客标题', article: '博客正文', rev: 1, contentRev: 1 } },
  },
})

for (const failure of [{ ok: false, message: 'offline' }, { ok: false, conflict: true, rev: 4 }]) {
  test(`切稿先等保存，${failure.conflict ? '冲突' : '保存失败'}后保留原稿和本地末稿`, async () => {
    const pending = Promise.withResolvers()
    const id = `switch-${failure.conflict ? 'conflict' : 'offline'}`
    const session = openWorkDraft(id, { article: '原稿' }, 1, () => pending.promise, { draftId: 'general', contentRev: 1 })
    session.edit('article', '未保存末稿')
    let selected = 'general'
    const switching = switchWorkDraft(session, 'zhihu', draftId => { selected = draftId })
    await tick()
    assert.equal(selected, 'general')
    assert.equal(session.getSnapshot().saving, true)
    pending.resolve(failure)
    assert.deepEqual(await switching, failure)
    assert.equal(selected, 'general')
    const reopened = openWorkDraft(id, { article: '过期镜像' }, 1, () => assert.fail('必须沿用原保存会话'), { draftId: 'general' })
    assert.equal(reopened.getSnapshot().draft.article, '未保存末稿')
    assert.equal(reopened.getSnapshot().dirty, true)
    session.reset()
  })
}

test('当前稿保存确认后才切换，并保留新 revision 和稿件身份', async () => {
  const pending = Promise.withResolvers()
  const session = openWorkDraft('switch-saved', { article: '原稿' }, 4, () => pending.promise, { draftId: 'zhihu', contentRev: 2 })
  session.edit('article', '知乎末稿')
  const selected = []
  const switching = switchWorkDraft(session, 'general', id => selected.push(id))
  await tick()
  assert.deepEqual(selected, [])
  pending.resolve({ ok: true, rev: 5, contentRev: 3 })
  assert.deepEqual((await switching).fields, { article: '知乎末稿', draftId: 'zhihu', rev: 5, contentRev: 3 })
  assert.deepEqual(selected, ['general'])
})

test('每个目标默认取自己的平台稿，按稿件和载荷格式分组而不受当前编辑稿影响', () => {
  const groups = dispatchDraftGroups(work(), ['weixin', 'zhihu', 'juejin', 'weibo', 'cms-blog', 'zhihu'], {}, { draftId: 'zhihu', fields: { article: '已保存的知乎末稿', rev: 4, contentRev: 3 } })
  assert.deepEqual(groups.map(({ draftId, format, platforms, snapshot }) => ({ draftId, format, platforms, article: snapshot.article, rev: snapshot.rev })), [
    { draftId: 'weixin', format: 'html', platforms: ['weixin'], article: '公众号正文', rev: 2 },
    { draftId: 'zhihu', format: 'markdown', platforms: ['zhihu'], article: '已保存的知乎末稿', rev: 4 },
    { draftId: 'general', format: 'markdown', platforms: ['juejin', 'weibo'], article: '通用正文', rev: 8 },
    { draftId: 'cms-blog', format: 'markdown', platforms: ['cms-blog'], article: '博客正文', rev: 1 },
  ])
})

test('每目标可强制使用通用稿，公众号 HTML 与其余 Markdown 分组仍独立', () => {
  const groups = dispatchDraftGroups(work(), ['weixin', 'zhihu', 'juejin'], { weixin: 'general', zhihu: 'general' })
  assert.deepEqual(groups.map(({ draftId, format, platforms }) => ({ draftId, format, platforms })), [
    { draftId: 'general', format: 'html', platforms: ['weixin'] },
    { draftId: 'general', format: 'markdown', platforms: ['zhihu', 'juejin'] },
  ])
  assert.deepEqual(groups.map(group => group.snapshot.article), ['通用正文', '通用正文'])
  assert.equal(dispatchDraftGroups(work(), ['zhihu'], { zhihu: null })[0].draftId, 'zhihu')
})

test('分组载荷冻结所选稿件、封面与图片，之后的编辑不改变已取正文', () => {
  const source = work()
  const local = { draftId: 'zhihu', fields: { article: '知乎冻结正文', rev: 9, images: [{ ref: '图一', file: 'final.png' }] } }
  const groups = dispatchDraftGroups(source, ['weixin', 'zhihu', 'juejin'], {}, local)
  source.current.article = '稍后通用改动'
  source.variants.weixin.current.cover.src = 'changed.png'
  local.fields.article = '稍后知乎改动'
  local.fields.images[0].file = 'changed.png'
  assert.deepEqual(groups.map(group => [group.snapshot.draftId, group.snapshot.article]), [
    ['weixin', '公众号正文'], ['zhihu', '知乎冻结正文'], ['general', '通用正文'],
  ])
  assert.equal(groups[0].snapshot.cover.src, 'weixin.png')
  assert.equal(groups[1].snapshot.images[0].file, 'final.png')
})

test('非公众号体检去掉公众号限制，保留空正文等共通阻断', () => {
  const snapshot = { title: '长'.repeat(65), article: '正文', coverText: '长'.repeat(121) }
  assert.ok(inspectTargetDraft(snapshot, 'weixin', new Map()).some(row => row.key === 'title-length'))
  assert.deepEqual(inspectTargetDraft(snapshot, 'zhihu', new Map()), [])
  assert.ok(inspectTargetDraft({ ...snapshot, article: '' }, 'zhihu', new Map()).some(row => row.level === 'blocker'))
})

test('中性预览保留标题正文和相对图片解析，不呈现公众号署名', () => {
  const html = renderNeutralPage('正文\n\n![说明](images/picture.png)', 'serif', { title: '知乎标题', accountName: '公众号署名', resolveImage: src => `https://example.com/${src}` })
  assert.match(html, /知乎标题/)
  assert.match(html, /正文/)
  assert.match(html, /https:\/\/example.com\/images\/picture.png/)
  assert.doesNotMatch(html, /公众号署名|wd-account/)
})
