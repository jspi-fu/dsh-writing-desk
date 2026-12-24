import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { writePublishTask } from '../src/bridge.js'
import { currentSnapshot } from '../src/work.js'

test('发布任务载荷携带 tags，投递快照保留 tags 与 digest', async () => {
  const home = await mkdtemp(join(tmpdir(), 'writing-desk-bridge-tags-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const snapshot = currentSnapshot({
      rev: 3,
      contentRev: 2,
      dispatchSequence: 1,
      draftId: 'xiaohongshu',
      title: '小红书标题',
      article: '正文',
      tags: ['AI', '科技'],
      digest: '公众号摘要',
      coverText: '封面文案',
    })
    const task = await writePublishTask({
      itemId: 'w_1',
      title: '小红书标题',
      articleMd: '# 正文',
      images: {},
      platforms: ['xiaohongshu'],
      tags: ['AI', ' 科技 ', 'AI'],
      snapshot,
    })
    const raw = JSON.parse(await readFile(task.file, 'utf8'))
    assert.deepEqual(raw.tags, ['AI', '科技'])
    assert.deepEqual(raw.snapshot.tags, ['AI', '科技'])
    assert.equal(raw.snapshot.digest, '公众号摘要')
    assert.equal(raw.snapshot.coverText, '封面文案')
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  }
})
