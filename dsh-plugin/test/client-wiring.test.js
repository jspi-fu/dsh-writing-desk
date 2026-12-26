import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const DIR = new URL('../client/', import.meta.url)

const WIRED = [
  ['./desk.js', ['openItem', 'openCapsule', 'openWork', 'toggleSelect', 'clearSelection'], name => `${name}(`],
  ['./capsule.jsx', ['CapsuleCard', 'CapsuleView'], name => `<${name}`],
  ['./ui.jsx', ['PickCreateField', 'ConfirmAction'], name => `<${name}`],
]

for (const file of readdirSync(DIR)) {
  if (!file.endsWith('.jsx')) continue
  const source = readFileSync(new URL(file, DIR), 'utf8')
  const imported = /import\s*\{([^}]*)\}\s*from\s*'\.\/version\.js'/.exec(source)?.[1] ?? ''
  for (const name of ['useVersionInfo', 'updateUrl']) {
    if (!source.includes(`${name}(`)) continue
    test(`${file}：用 ${name}() 之前先从 ./version.js import`, () => {
      assert.ok(imported.includes(name), `${file} 用了 ${name}()，却没从 ./version.js import`)
    })
  }
  for (const [module, names, used] of WIRED) {
    const imported = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*'\\.${module.slice(1).replace(/\./g, '\\.')}'`).exec(source)?.[1] ?? ''
    for (const name of names) {
      if (!source.includes(used(name))) continue
      test(`${file}：用 ${name} 之前先从 ${module} import`, () => {
        assert.ok(imported.includes(name), `${file} 用了 ${name}，却没从 ${module} import`)
      })
    }
  }
}

test('session-link.js：统一成稿入口与 Host 共用 produce-input 解析模块', () => {
  const source = readFileSync(new URL('./session-link.js', DIR), 'utf8')
  assert.match(source, /import\s*\{[^}]*resolveProduceInput[^}]*\}\s*from\s*'\.\.\/src\/produce-input\.js'/)
})

test('produce 操作页已删除,写回链路没有内置流水线痕迹', () => {
  assert.throws(() => readFileSync(new URL('produce.jsx', DIR), 'utf8'), { code: 'ENOENT' }, 'produce.jsx 应已删除')
  const desk = readFileSync(new URL('./desk.js', DIR), 'utf8')
  for (const fn of ['runProduce', 'cancelProduce', 'regenAsset', 'watchProduction', 'testImage']) {
    assert.ok(!desk.includes(fn), `desk.js 不应再有内置流水线入口 ${fn}`)
  }
})

const WORK_SURFACES = ['content.jsx']
const PANELS = ['schedule.jsx']
const IDEA_SURFACES = ['wall.jsx', 'card.jsx', 'capsule.jsx']
const SHARED_PREDICATE = /import\s*\{[^}]*\b(?:awaitingSchedule|isScheduled|reminderDue)\b[^}]*\}\s*from\s*'\.\.\/src\/state\.js'/
const SHARED_WORK = /import\s*\{[^}]*\b(?:workState|workHasText|workTitle|PUBLICATION_LABEL)\b[^}]*\}\s*from\s*'\.\.\/src\/work\.js'/

test('面板的状态口径统一走 src/state.js 与 src/work.js 共享谓词', () => {
  for (const file of WORK_SURFACES) {
    const source = readFileSync(new URL(file, DIR), 'utf8')
    assert.match(source, SHARED_WORK, `${file} 要从 src/work.js 引作品状态谓词`)
  }
  for (const file of PANELS) {
    const source = readFileSync(new URL(file, DIR), 'utf8')
    assert.match(source, SHARED_PREDICATE, `${file} 要从 src/state.js 引共享谓词`)
  }
  for (const file of [...PANELS, ...WORK_SURFACES, ...IDEA_SURFACES]) {
    const source = readFileSync(new URL(file, DIR), 'utf8')
    for (const [pattern, what] of [
      [/production\??\.status\s*===\s*'(running|done)'/, 'production.status 判断'],
      [/drafts\??\.article/, 'drafts.article 遗留口径'],
      [/status\s*!==\s*'published'/, '已排期判断'],
    ]) {
      assert.doesNotMatch(source, pattern, `${file} 内联了${what},改用共享谓词`)
    }
  }
})

test('校样浮层已换成作品编辑器,不再有旧快照口径', () => {
  assert.throws(() => readFileSync(new URL('proof.jsx', DIR), 'utf8'), { code: 'ENOENT' }, 'proof.jsx 应已删除')
  const source = readFileSync(new URL('work-editor.jsx', DIR), 'utf8')
  assert.doesNotMatch(source, /production\??\.status\s*===\s*'(running|done)'/, 'work-editor.jsx 内联了 production.status 判断')
  assert.doesNotMatch(source, /\bdrafts\??\.article/, 'work-editor.jsx 内联了遗留草稿口径')
  assert.doesNotMatch(source, /snapshots/, '作品编辑器不再有快照相位(ADR 0014)')
  assert.match(source, /saveWorkFields/, '保存走作品落盘接口')
})

test('复盘与 Monid 已整体裁剪,主流程没有数据采集入口(ADR 0005)', () => {
  const index = readFileSync(new URL('./index.jsx', DIR), 'utf8')
  assert.doesNotMatch(index, /insights/, '导航里不应再有复盘')
  const desk = readFileSync(new URL('./desk.js', DIR), 'utf8')
  for (const fn of ['fetchInsights', 'importAccount', 'monidStatus', 'learnSkills', 'feedbackSkills', 'refreshAccount']) {
    assert.ok(!desk.includes(fn), `desk.js 不应再有数据采集/提炼入口 ${fn}`)
  }
  for (const route of ['monid/', 'insights', 'skills/learn', 'skills/feedback', 'account/refresh']) {
    assert.ok(!desk.includes(`'${route}'`), `desk.js 不应再接 ${route} 路由`)
  }
  const learn = new URL('../src/learn.js', DIR)
  assert.equal(existsSync(learn), false, '单向导出 learn.js 已删除,文件即真源')
})

test('client 不再引用遗留的草稿字段口径', () => {
  for (const file of readdirSync(DIR)) {
    if (!file.endsWith('.jsx')) continue
    const source = readFileSync(new URL(file, DIR), 'utf8')
    assert.doesNotMatch(source, /\bdrafts\b/, `${file} 还在引用遗留的草稿字段`)
  }
})

test('useDesk 选择器不得每次渲染返回新数组(React #185 防复发)', () => {
  for (const file of readdirSync(DIR)) {
    if (!file.endsWith('.jsx') && !file.endsWith('.js')) continue
    const source = readFileSync(new URL(file, DIR), 'utf8')
    assert.doesNotMatch(source, /useDesk\([^\n]*\?\? \[\]/, `${file} 的 useDesk 选择器里还有 ?? [],要改用 desk.js 的 EMPTY_LIST`)
  }
})

test('拖拽接线：卡能拖、接驳条接管落手、墙面卡到卡合成胶囊', () => {
  const card = readFileSync(new URL('./card.jsx', DIR), 'utf8')
  assert.match(card, /startRefDrag\(\{\s*itemIds/, '灵感卡开始拖时要通知接驳条')
  assert.match(card, /endRefDrag\(\)/, '灵感卡拖完要收回落点提示')

  const capsule = readFileSync(new URL('./capsule.jsx', DIR), 'utf8')
  assert.match(capsule, /setData\('text\/writing-desk-capsule', capsule\.id\)/)
  assert.match(capsule, /onDragStart=\{dragStart\}/, '胶囊卡要真的挂上拖拽')
  assert.match(capsule, /startRefDrag\(\{\s*capsuleIds/, '胶囊卡开始拖时要通知接驳条')

  const dock = readFileSync(new URL('./dock.jsx', DIR), 'utf8')
  assert.match(dock, /addEventListener\('drop', onWindowDrop, true\)/, '落手在 window 捕获阶段接管')
  assert.match(dock, /rows\(dt\.getData\('text\/writing-desk-capsule'\)\)/, '胶囊 ID 单独成条,不混进灵感 ID')
  assert.match(dock, /registerDockRect\(\(\) => zoneRectOf\(elRef\.current, surfaceRef\.current\)\)/, '落点要放大到整块输入卡,并把浮起来的面板算进去')
  assert.match(dock, /addReferenceToCurrentSession\(entries\)/, '落手要与「添加到当前会话」按钮同一条路')
  assert.doesNotMatch(dock, /referenceIntoDraft|md-dock-chips/, '接驳条不再自己画签条、不再整段替换草稿')

  const wall = readFileSync(new URL('./wall.jsx', DIR), 'utf8')
  assert.match(wall, /op: 'add_capsule', itemIds: \[entry\.item\.id/, '拖到另一张卡上合成胶囊')
  assert.match(wall, /is-merge/, '合并目标要能看出高亮')
})

test('胶囊改名：标题可点开编辑,提交落 update_capsule 的 name', () => {
  const capsule = readFileSync(new URL('./capsule.jsx', DIR), 'utf8')
  assert.match(capsule, /op: 'update_capsule', id: capsule\.id, name/, '改名要落在 update_capsule 的 name 上')
  assert.match(capsule, /onBlur=\{commit\}/, '点到别处要自动保存')
  assert.match(capsule, /<CapsuleName capsule=\{capsule\} \/>/, '浮层标题要用可编辑的那一个')
  assert.match(capsule, /const typing = event\.target\.closest\?\.\('input,textarea,select'\)/, 'Esc 要先看焦点在不在输入框里')
})

test('排期页把胶囊当一张卡：拖到日历全体一起排、成稿按整张走', () => {
  const schedule = readFileSync(new URL('./schedule.jsx', DIR), 'utf8')
  assert.match(schedule, /awaitingSchedule\(state, item\)/, '待排期托盘要用共享谓词')
  assert.doesNotMatch(schedule, /capsuleDrafted/, '胶囊已用口径改由作品引用派生,不再看素材状态')
  assert.match(schedule, /const members = capsule\.itemIds\.map\(itemId => byId\.get\(itemId\)\)/, '拖到日历要取全部成员')
  assert.doesNotMatch(schedule, /filter(row => row && awaitingSchedule(row))/, '不能只排还没排期的成员,否则一张胶囊摊在两处')
})

test('灵感来源文字与箭头共用打开入口，胶囊内不冒泡成编辑或拖拽', () => {
  const card = readFileSync(new URL('./card.jsx', DIR), 'utf8')
  assert.match(card, /className="md-tile-site md-tile-source"[\s\S]*?onClick=\{open\}/)
  assert.match(card, /onPointerDown=\{event => event\.stopPropagation\(\)\}/)
  assert.doesNotMatch(card, /className="md-tile-open"/, '外链箭头不再单独充当按钮')

  const capsule = readFileSync(new URL('./capsule.jsx', DIR), 'utf8')
  assert.match(capsule, /if \(event\.target !== event\.currentTarget\) return/, '成员卡键盘事件只处理当前包装格，不抢来源按钮的事件')
})

test('作品编辑器:窄屏即写即渲染,模板与正文共用保存队列', () => {
  const source = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  assert.match(source, /mode=\{wide \? 'source' : 'rich'\}/, '窄屏编辑态要隐藏 Markdown 标记')
  assert.match(source, /shape=\{shape\}/, '窄屏预览仍可切手机/桌面')
  assert.doesNotMatch(source, /saveWorkFields\(work\.id, \{ themeId/, '模板不能绕过保存队列单独写 rev')
  assert.match(source, /dispatchDraftGroups\(savedWork, platforms, overrides\)/, '发布必须使用 flush 确认后的已保存作品稿件，不叠加编辑器默认字段')
})

test('作品编辑器顶栏保留模板、来源、删除与稿件下拉，模板只在公众号稿出现', () => {
  const source = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  const head = source.slice(source.indexOf('function WorkHead'), source.indexOf('function ArticleInfo'))
  assert.match(head, /t\('交给会话'\)/, '交给会话带文字')
  assert.match(head, /md-work-editor-theme/, '公众号稿的模板入口在顶栏')
  assert.match(head, /onSources/, '来源入口在顶栏')
  assert.match(head, /onDelete/, '删除作品入口在顶栏')
  assert.match(head, /children/, '稿件下拉作为顶栏子项渲染')
  assert.equal((source.match(/label=\{t\('编辑与预览'\)\}/g) ?? []).length, 1, '全屏只有一组编辑/预览')
  assert.match(source, /md-work-stage-switch/, '窄屏切换器在写作区共享')
  assert.match(source, /neutral=\{draftId !== 'weixin'\}/, '通用稿与非公众号用中性预览')
  assert.match(source, /weixin=\{draftId === 'weixin'\}/, '公众号判断进入预览')
  assert.match(source, /weixin \? <div className="md-work-preview-bar">/, '设备切换只在公众号预览出现')
  assert.doesNotMatch(source.slice(source.indexOf('function PreviewPane'), source.indexOf('function budgetClass')), /md-work-editor-theme|onTheme/, '模板入口不在预览区重复')
})

test('按平台改写走 startProduce，不创建原文副本', () => {
  const source = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  assert.match(source, /import \{ startProduce \} from '\.\/produce\.js'/)
  assert.match(source, /startProduce\(\{ workId: work\.id, targets: targetIds, sourceDraftId: draftId, intent: 'platform', newSession: options\.newSession \}\)/)
  assert.match(source, /platformTargetRows\(targets, state, knownSites\)/, '目标面板用统一平台目录')
  assert.match(source, /t\('将重写现有稿'\)/, '已有稿标将重写')
  assert.match(source, /t\('按平台改写'\)/, '右侧固定按平台改写')
  assert.doesNotMatch(source, /t\('复制哪份稿件'\)|t\('创建并交给会话改写'\)|t\('创建'\)/, '不再提供复制原文按钮')
})

test('作品页未发布行用图标归档删除，线索用平台图标与可访问提示', () => {
  const content = readFileSync(new URL('./content.jsx', DIR), 'utf8')
  assert.match(content, /className="md-work-row-actions"/)
  assert.match(content, /<IconButton icon="archive" label=\{t\('归档《\{title\}》', \{ title \}\)\} tooltip=\{t\('归档'\)\}/)
  assert.match(content, /<IconButton icon="trash" tone="danger" label=\{t\('删除《\{title\}》', \{ title \}\)\} tooltip=\{t\('删除'\)\}/)
  assert.doesNotMatch(content, /className="md-work-row-act is-danger"/, '危险动作不再用可见红字文字按钮')
  assert.doesNotMatch(content, /t\('稿：'\)|t\('已发：'\)/, '稿件线索不再用可见前缀文字')
  assert.match(content, /function WorkTrailIcon/, '通用稿用文件图标、平台稿用平台图标')
  assert.match(content, /name="file-text"/)
  assert.match(content, /function DraftTrail/, '平台稿线索组件存在')
  assert.match(content, /function PublishedTrail/, '已发目标线索组件存在')
  assert.match(content, /aria-label=\{label\} data-tooltip=\{label\}/, '稿件目标保留可访问名与提示')
  assert.match(content, /hasUnpublishedChange\(work, targetId\)/, '有改动逐目标判断')
  assert.match(content, /dispatchUrlOf\(work, targetId\)/, '已发目标取各自草稿箱')
  assert.equal((content.match(/<PublishedTrail work=\{work\} \/>/g) ?? []).length, 3, '作品行、卡与归档卡共用纯图标已发线索')
  assert.doesNotMatch(content, /<PublishedTrail work=\{work\} detailed \/>/)
  assert.match(content, /openWorkDraft\(work\.id, id\)/, '点平台稿线索打开对应稿')
  assert.match(content, /workDraft: \{ workId, draftId \}/, '把稿件身份交给作品编辑器')
  const styles = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.doesNotMatch(styles, /\.md-work-row-act\s*\{/, '行尾动作不再有文字按钮样式')
  const actions = styles.slice(styles.indexOf('.md-work-row-actions'), styles.indexOf('.md-works-rubric'))
  assert.match(actions, /opacity: 1/, '行尾操作常显')
  assert.match(actions, /\.md-work-row-actions \.md-icon-btn \{ width: 28px; height: 28px;/)
  assert.match(styles, /\.md-work-trail-target \{ position: relative;[^}]*width: 24px; height: 24px;/, '稿件目标用紧凑图标热区')
  assert.match(styles, /\.md-work-trail-icon\.is-general/, '通用稿用单色图标')
  assert.match(styles, /\.md-work-trail-change/, '有改动以小角点提示')
})

test('文风卡平台胶囊单行、默认按钮悬停显形', () => {
  const style = readFileSync(new URL('./style.jsx', DIR), 'utf8')
  assert.ok(style.includes('platforms.slice(0, 5)'), '平台胶囊最多五个')
  assert.ok(style.includes('className="md-style-platform-more"'), '超出五个显示省略号')
  assert.ok(style.includes('onUse={setDefault}'), '非默认卡点击按钮走 setDefault')
  const css = readFileSync(new URL('./style-editor.css', DIR), 'utf8')
  assert.ok(css.includes('height: 18px;'), '平台胶囊与名称同行等高')
  assert.ok(css.includes('.md-style-card:hover .md-style-use,'), '默认按钮悬停显形')
  assert.ok(css.includes('.md-style-card:focus-within .md-style-use'), '默认按钮聚焦显形')
  assert.ok(style.includes('className="md-style-card-tail"'), '平台胶囊与切换按钮共用尾部')
  assert.match(css, /\.md-style-use \{[^}]*position: absolute;/, '切换按钮叠在平台胶囊位置')
  assert.match(css, /\.md-style-use \{[^}]*min-width: 100%;/, '切换按钮覆盖整组平台胶囊')
  assert.match(css, /\.md-style-ripple-field \{[^}]*inset: 0 0 42% 0;/, 'Hero 纹理覆盖名称行')
  assert.ok(css.includes('opacity: 0;'), '默认按钮默认隐藏')
})

test('发布弹窗按稿件分组、缺稿写平台稿并按作品暂存勾选', () => {
  const editor = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  assert.match(editor, /inspectDraftLimits\(snapshot, limitsForTarget\(targetId, targets\)\)/, '体检用共享平台限制')
  assert.doesNotMatch(editor, /WEIXIN_HINTS/, '去掉公众号提示过滤')
  assert.match(editor, /const publishDrafts = new Map\(\)/, '按作品暂存发布勾选')
  assert.match(editor, /function seedPublishDraft/, '重开恢复勾选')
  assert.match(editor, /t\('写平台稿'\)/, '缺平台稿行内给写平台稿')
  assert.match(editor, /startProduce\(\{ workId: work\.id, targets: \[targetId\], sourceDraftId: draftId \}\)/, '写平台稿让出编辑器')
  assert.match(editor, /targets === undefined \?/, '目标未加载显示等待态')
  assert.match(editor, /正在读取发布目标…/)
  assert.match(editor, /t\('改回平台稿'\)/)
  assert.match(editor, /t\('去提炼这篇的腔调'\)/)
  assert.doesNotMatch(editor, /t\('本次投递'\)|t\('投递记录'\)|t\('最多同时投递/, '用户可见文案统一用发布')
  assert.doesNotMatch(editor, /发布成功后记一笔已发布/, '删掉底栏归档说明')
  assert.doesNotMatch(editor, /<small>\{t\(draftLabel/, '目标 chip 只显平台名')
  const variant = readFileSync(new URL('./variant-client.js', DIR), 'utf8')
  assert.match(variant, /inspectDraftLimits\(snapshot, limits\)/)
  assert.match(variant, /limitsForTarget\(targetId, targets\)/)
  assert.doesNotMatch(variant, /WEIXIN_HINTS/)
})

test('稿件栏两条内联提示各带一键改写，底栏按平台限制显示预算', () => {
  const source = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  assert.match(source, /draftSessionIds\(work, draftId\)\.filter\(id => !legacySessionIds\.has\(id\)\)\.slice\(-3\)/, '交给会话只看当前稿最近三个会话')
  assert.match(source, /t\('新对话改这份稿'\)/, '新对话动作明确改当前稿')
  assert.match(source, /status\.sourceChanged/, '来源已更新提示存在')
  assert.match(source, /t\('平台文风已改为《\{name\}》'/, '平台文风已换提示存在')
  assert.match(source, /openRewriteSession\(work\.id, draftId, sourceDraftId, \{ intent \}\)/, '两条提示各走 openRewriteSession')
  assert.match(source, /limitsForTarget\(/, '底栏读取平台硬限制')
  assert.match(source, /draftImageCount\(draft\)/, '预算统计图片')
  assert.match(source, /t\('话题'\)/, '预算显示话题')
})

test('预览即发布(ADR 0026):iframe 同源产物、公众号两档宽度、粘贴走上传原语、体检前置', () => {
  const source = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  assert.match(source, /srcDoc=\{srcDoc\}/, '预览走 iframe srcdoc')
   assert.match(source, /\(neutral \? renderNeutralPage : renderPage\)\(deferred, theme, \{[\s\S]*?resolveImage/, '渲染内核产整页,预览解析 images/ 相对引用')
  assert.match(source, /writing-desk\/files\//, '相对引用映射到宿主资产路由')
  assert.match(source, /sandbox="allow-same-origin"/, 'iframe 同源沙箱:宿主主题渗透不进来,滚动可读')
  assert.doesNotMatch(source, /renderBody/, '旧的双产物渲染已退役')
  const css = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.match(css, /\.md-work-device\.is-phone \{ width: 390px/, '手机档 390 公众号模拟')
  assert.match(css, /\.md-work-device\.is-desktop \{ width: 677px/, '桌面档 677 正文全宽')
  assert.ok(!css.includes('375px') || !/\.md-work-device[^}]*375px/.test(css), '375 退役')
  assert.ok(!css.includes('578px'), '578 退役')
  assert.match(source, /takePicture/, '粘贴配图有独立入口')
  assert.match(source, /uploadFile\(file\)/, '图片上传走既有原语')
  assert.match(source, /insert\?\.\(`!\[\$\{file\.name\}\]\(images\/\$\{name\}\)`\)/, '光标处插 images/ 相对引用')
  assert.match(source, /addEventListener\('paste'/, '写作区抢 paste 事件')
  assert.match(source, /addEventListener\('drop'/, '写作区抢 drop 事件')
  assert.doesNotMatch(source, /dataURI|data:/, '源文永不嵌 data URI')
  assert.match(source, /blockers\.length > 0/, '阻断条目禁用发布按钮')
  assert.match(source, /accountName/, '公众号名称存作品字段')
  assert.match(source, /title=\{draft\.title\} accountName=\{draft\.accountName\}/, '标题与昵称进预览头')
  assert.match(source, /wd-account/, '昵称槽接 iframe 内编辑')
  assert.doesNotMatch(source, /reader-chrome|reader-foot|reader-status/, '旧公众号壳已拆')
  const avatar = readFileSync(new URL('./avatar.js', DIR), 'utf8')
  assert.match(avatar, /data:image\/jpeg;base64/, '固定头像是内嵌的 data URI 资产')
})

test('灵感墙与胶囊审计接线:危险确认、触屏常显、胶囊名搜索与成员返回', () => {
  const wall = readFileSync(new URL('./wall.jsx', DIR), 'utf8')
  assert.ok(wall.includes("setConfirming(true)"), '批量删除先进入确认')
  assert.ok(wall.includes("capsule.name.toLowerCase().includes(word)"), '搜索命中胶囊名')
  assert.ok(wall.includes("entryTagShelf(entries)"), '标签计数按墙面条目')
  assert.ok(wall.includes("t('本周')"), '时间轴保留本周标签')
  assert.ok(wall.includes("t('未排期')"), '时间轴保留未排期标签')
  assert.ok(!wall.includes("t('其余已排期')"), '时间轴中间段不单独标字')
  assert.ok(!wall.includes("t('已排期')"), '不再退回已排期/未排期两段')

  const capsule = readFileSync(new URL('./capsule.jsx', DIR), 'utf8')
  assert.ok(capsule.includes('md-capsule-member-remove'), '成员有移出入口')
  assert.ok(capsule.includes('md-capsule-mosaic is-4'), '胶囊卡固定四格形态')
  assert.ok(capsule.includes('md-capsule-cell is-empty'), '不足四张保留空槽')
  assert.ok(!capsule.slice(capsule.indexOf('const more ='), capsule.indexOf('return (')).includes("t('解散胶囊')"), '解散不再收进卡片菜单')
  const openMember = capsule.slice(capsule.indexOf('const openMember'), capsule.indexOf('const pageItems'))
  assert.ok(!openMember.includes('closeCapsule()'), '编辑成员后保留原胶囊与原页码')

  const styles = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.ok(styles.includes('@media (hover: none)'), '触屏常显勾选与删除')
  assert.ok(styles.includes('touch-action: pan-y'), '胶囊成员拖拽不抢页面滚动')
})

test('排期/提醒/设置审计接线:统一时段、逐条排期、静默迁移与简化桥接', () => {
  const schedule = readFileSync(new URL('./schedule.jsx', DIR), 'utf8')
  assert.ok(schedule.includes('nextSlot(new Date(), date)'), '拖放排期走统一时段')
  assert.ok(schedule.includes("t('本月排期')"), '统计文案不再冒充发布')
  assert.ok(schedule.includes('<button type="button" className="md-cal-more"'), '日历溢出可点开')
  assert.ok(!schedule.includes('md-tray-quick'), '托盘点按快捷按钮撤回')
  assert.ok(!schedule.includes("t('排到今天')"), '不再提供排到今天快捷按钮')
  assert.ok(schedule.includes('<ScheduleBox item={members[0]} variant="plus" />'), '胶囊逐条 + 进入排期')
  assert.ok(schedule.includes('<ScheduleBox item={item} variant="plus" />'), '灵感逐条 + 进入排期')
  const form = readFileSync(new URL('./schedule-form.jsx', DIR), 'utf8')
  assert.ok(form.includes('nextSlot()'), '表单默认走统一时段')
  assert.ok(form.includes("variant === 'plus'"), '排期面板支持托盘 + 形态')
  assert.ok(!form.includes('type="checkbox"'), '提醒开关改为默认值')
  const takeIn = readFileSync(new URL('./take-in.js', DIR), 'utf8')
  assert.ok(takeIn.includes('nextSlot(new Date(), day)'), '文件拖落也走统一时段')
  const settings = readFileSync(new URL('./settings.jsx', DIR), 'utf8')
  assert.ok(settings.includes('previewMediaDesk().then'), '打开设置静默探测迁移')
  assert.ok(settings.includes("saveSettings({ language: option.value })"), '语言选中即生效')
  assert.ok(settings.includes('role="switch"'), '自动归档使用开关语义')
  assert.ok(settings.includes('saveSettings({ autoArchive: checked })'), '自动归档切换即保存')
  assert.ok(settings.includes('关掉后，发布过的作品会留在未发布里，需要你自己归档。'), '关闭自动归档显示提醒')
  assert.ok(settings.includes('md-select-button'), '默认排版风格使用项目菜单')
  assert.ok(settings.includes('md-select-menu'), '风格下拉与触发按钮等宽')
  assert.ok(!settings.includes('openMenuAt'), '风格选择不借用右上角菜单')
  assert.ok(!settings.includes('<select'), '设置不再使用原生下拉')
  assert.ok(settings.includes('md-folder-btn'), '文件夹只保留图标按钮')
  assert.ok(!settings.includes("t('浏览器收件')"), '连接行只保留插件名')
  assert.ok(!settings.includes('<strong>DSwritesync</strong>'), '桥接不再暴露旧内部名')
})

test('全局壳与风格页审计接线:错误边界、切页 flush、未保存保护与安全反馈', () => {
  const ui = readFileSync(new URL('./ui.jsx', DIR), 'utf8')
  assert.ok(ui.includes('event.stopImmediatePropagation()'), 'Esc 层栈要阻止同窗口后续监听器')
  assert.ok(ui.includes('enabled = true'), '层栈支持只在顶层启用')
  assert.ok(ui.includes('dirty = false'), 'Dialog 支持未保存拦截')
  assert.ok(ui.includes('md-toast-details'), '错误可展开')
  assert.ok(ui.includes('toast.retry'), '错误可安全重试')
  assert.ok(ui.includes("addEventListener('focusin'"), '菜单在焦点离开后收起')

  const wall = readFileSync(new URL('./wall.jsx', DIR), 'utf8')
  assert.ok(wall.includes('md-tagrow-action'), '标签操作直接显示')
  assert.ok(!wall.includes('md-tagrow-more'), '标签不再套一层 ellipsis 菜单')

  const index = readFileSync(new URL('./index.jsx', DIR), 'utf8')
  assert.ok(index.includes('class DeskErrorBoundary'), 'Desk 有错误边界')
  assert.ok(index.includes('await flushWork()'), '切页前等待作品保存')
  assert.ok(!index.includes('function SampleBadge'), '示例清理不再占顶栏')

  const style = readFileSync(new URL('./style.jsx', DIR), 'utf8')
  assert.ok(!style.includes('window.confirm'), '风格源文件确认走统一 Dialog')
  assert.ok(style.includes('styles.filter(row => !row.sample)'), '提炼可以迭代任何一张现有文风')
  assert.ok(style.includes('onTakeAll={takeAll}'), '全部用上只提交一次')
  assert.ok(style.includes('s.state.styleProposals'), '风格页要展示 state.styleProposals')
  assert.match(style, /<StyleProposalBand proposals=\{styleProposals\}/, '候选风格带挂到风格页')
  assert.match(style, /op: 'accept_style_proposal', id/, '接受候选走 accept_style_proposal')
  assert.match(style, /op: 'delete_style_proposal', id/, '不要候选走 delete_style_proposal')
  assert.match(style, /<details[^>]+className="md-style-proposal"/, '每个候选可展开查看字段')
  assert.match(style, /t\('接受'\)/, '候选操作提供接受')
  assert.match(style, /t\('不要'\)/, '候选操作提供不要')
  assert.doesNotMatch(style, /accept_style_proposal', id[^\n]*activate/, '接受候选默认不切换 active style')

  const dock = readFileSync(new URL('./dock.jsx', DIR), 'utf8')
  assert.ok(!dock.includes("phase === 'dormant' ? null"), '接驳条空闲也有提示')
})

test('胶囊成员两列等尺寸，头部图标在窄栏保持清晰', () => {
  const styles = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.match(styles, /\.md-pile-grid \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 12px; align-items: stretch; \}/)
  assert.match(styles, /\.md-pile-card > \.md-tile\.is-bare \{ display: flex; flex-direction: column; height: 100%; \}/)
  assert.match(styles, /\.md-pile-card \.md-tile\.is-bare \.md-tile-title \{ min-height: calc\(1\.42em \* 2\); \}/)
  assert.match(styles, /\.md-root \.md-capsule-action svg \{ flex: none; width: 22px; height: 22px; \}/)
})

test('模板缩略图与设置页头像放大(ADR 0026 接线)', () => {
  const editor = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  assert.ok(editor.includes('renderThumb(row.id)'), '模板卡直接渲染真实内核产物')
  assert.ok(editor.includes('md-work-theme-thumb'), '缩略图容器存在')
  assert.ok(editor.includes('md-work-theme-name'), '模板名仍在卡片上')

  const template = readFileSync(new URL('./template.js', DIR), 'utf8')
  assert.ok(template.includes('export function renderThumb'), '缩略图原语导出')
  assert.ok(template.includes('export const THUMB_ARTICLE'), '样例文常量导出')
  assert.ok(template.includes('transform:scale('), '缩略图按比例缩小')
  assert.ok(!template.includes('renderBody'), '旧渲染入口不再回来')

  const styles = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.match(styles, /\.md-work-theme-thumb iframe \{[^}]*transform: scale\(0\.385\)/, 'iframe 预放大,缩略图不糊')
  assert.ok(styles.includes('.md-account-avatar-btn'), '头像可点击')
  assert.ok(styles.includes('.md-account-zoom'), '放大浮层存在')

  const settings = readFileSync(new URL('./settings.jsx', DIR), 'utf8')
  assert.ok(settings.includes('md-account-avatar-btn'), '头像按钮在昵称之前(替换按钮在头像右侧)')
  assert.ok(settings.includes("setAvatarZoom(true)"), '点击放大')
  assert.ok(settings.includes("setAvatarZoom(false)"), '点浮层关闭')
})

test('封面取景:两种比例各一块锁定比例的框,可拖可拉,取消/确定一次写回(ADR 0026)', () => {
  const editor = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  assert.ok(editor.includes('CoverCropPreview'), '比例预览卡组件存在')
  assert.match(editor, /md-work-cover-frame/, '取景框可见')
  assert.match(editor, /md-work-cover-handle/, '八个把手')
  assert.match(editor, /onPointerDown={onDown}/, '大图拖拽取景')
  assert.match(editor, /coverCrops: fields\.cover\?\.crops \?\? null/, '取景随 extras 顶层透传')
  assert.ok(!editor.includes('coverCrop:'), '旧的单块框选已退役')
  assert.match(editor, /t\('取消'\)[\s\S]*t\('确定'\)/, '右下角是取消/确定')
  assert.ok(!editor.includes('3 / 4'), '3:4 不是公众号图文封面比例,已移除')

  const crop = readFileSync(new URL('./cover-crop.js', DIR), 'utf8')
  assert.match(crop, /export const COVER_RATIOS/, '比例表导出')
  assert.match(crop, /cdn_235_1_url0[\s\S]*cdn_1_1_url0/, '只有 2.35:1 与 1:1 两个真实位')
  assert.match(crop, /export function normalizeCrops/, '每种比例各一块框的规整导出')
  assert.match(crop, /export function fitCrop/, '默认取景导出')
  assert.match(crop, /export function shiftCrop/, '整体位移导出')
  assert.match(crop, /export function resizeCrop/, '把手缩放导出')
  assert.ok(!crop.includes('cropWindow'), '区域内取窗的旧算法已退役')

  const styles = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.match(styles, /\.md-work-cover-dim \{[^}]*9999px/, '框外压暗且被图框裁住')
  assert.match(styles, /\.md-work-cover-frame \{[^}]*inset 0 0 0 1\.5px/, '取景框是绿描边')
  assert.match(styles, /\.md-work-cover-handle\.is-nw/, '八向把手')
  assert.match(styles, /\.md-work-cover-crop\.is-active/, '正在取景的比例有选中态')
  assert.match(styles, /\.md-work-cover-crops \{ flex: none/, '右侧预览列')

  const ops = readFileSync(new URL('../src/ops.js', DIR), 'utf8')
  assert.match(ops, /normalizeCrops\(value\.crops\)/, 'media 清洗保留取景框(0~1 夹取)')

  const host = readFileSync(new URL('../src/host.js', DIR), 'utf8')
  assert.match(host, /normalizeCrops\(body\.coverCrops\)/, '宿主用同一份规整函数校验')
})
