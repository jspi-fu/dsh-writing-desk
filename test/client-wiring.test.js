// 客户端接线：用到的版本 API 必须真的 import 进来。
// esbuild 不会对未定义变量报错（它按全局变量处理），少了 import 只会在渲染时 ReferenceError。
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const DIR = new URL('../client/', import.meta.url)

// 各模块导出的 API 与组件用法：openCapsule 等是函数调用，CapsuleCard 等是 JSX 组件
// 工单 #6：统一成稿入口——编辑界面 / 画布多选 / 胶囊对话框 / 标签资料架都经 session-link 进创作会话
// 工单 #9：发布交接——作品编辑器经 desk.js 的 dispatchPublish 写 outbox
const WIRED = [
  ['./desk.js', ['openItem', 'openCapsule', 'openWork', 'toggleSelect', 'clearSelection'], name => `${name}(`],
  ['./capsule.jsx', ['CapsuleCard', 'CapsuleView'], name => `<${name}`],
  ['./ui.jsx', ['PickCreateField'], name => `<${name}`],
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

// 统一成稿入口(工单 #6):client 侧的输入归一与 Host 共用同一个解析模块,不许各写一套。
// ADR 0006 后入口在 session-link.js(引用到对话/去创作会话),不在 desk.js。
test('session-link.js：统一成稿入口与 Host 共用 produce-input 解析模块', () => {
  const source = readFileSync(new URL('./session-link.js', DIR), 'utf8')
  assert.match(source, /import\s*\{[^}]*resolveProduceInput[^}]*\}\s*from\s*'\.\.\/src\/produce-input\.js'/)
})

// 成稿操作页已退役(ADR 0006):produce 页与它的 live/进度体系不再回来
test('produce 操作页已删除,写回链路没有内置流水线痕迹', () => {
  assert.throws(() => readFileSync(new URL('produce.jsx', DIR), 'utf8'), { code: 'ENOENT' }, 'produce.jsx 应已删除')
  const desk = readFileSync(new URL('./desk.js', DIR), 'utf8')
  for (const fn of ['runProduce', 'cancelProduce', 'regenAsset', 'watchProduction', 'testImage']) {
    assert.ok(!desk.includes(fn), `desk.js 不应再有内置流水线入口 ${fn}`)
  }
})

// 状态权威迁移(工单 #5):四个面板的「已成稿 / 已排期 / 面板状态」判断统一走 src/state.js
// 的共享谓词,不许再内联等价判断——四套字段各说各话正是历史不一致的根源。
// 灵感墙改造后,墙面只放灵感、不画成稿状态(卡上不再有四色状态),所以状态谓词只剩
// 收发室(内容页)与排期页两处;墙与卡仍受「不许内联」约束,防止旧口径偷偷回流。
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

// 校样浮层已换成作品编辑器(ADR 0015):旧 proof.jsx 与快照相位不许回来
test('校样浮层已换成作品编辑器,不再有旧快照口径', () => {
  assert.throws(() => readFileSync(new URL('proof.jsx', DIR), 'utf8'), { code: 'ENOENT' }, 'proof.jsx 应已删除')
  const source = readFileSync(new URL('work-editor.jsx', DIR), 'utf8')
  assert.doesNotMatch(source, /production\??\.status\s*===\s*'(running|done)'/, 'work-editor.jsx 内联了 production.status 判断')
  assert.doesNotMatch(source, /\bdrafts\??\.article/, 'work-editor.jsx 内联了遗留草稿口径')
  assert.doesNotMatch(source, /snapshots/, '作品编辑器不再有快照相位(ADR 0014)')
  // ADR 0024 撤了「保存文件夹/导出发布包」两个按钮：稿子的落盘口收窄成 update_work
  // （saveWorkFields，带 rev 乐观锁），只剩这一条路径才算「保存」。
  assert.match(source, /saveWorkFields/, '保存走作品落盘接口')
})

// 复盘与 Monid 已整体裁剪(ADR 0005):导航、数据采集入口与相关路由都不再出现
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

// 遗留口径清理(工单 #7):草稿字段已整体下线,client 的任何面板都不许再引用它
test('client 不再引用遗留的草稿字段口径', () => {
  for (const file of readdirSync(DIR)) {
    if (!file.endsWith('.jsx')) continue
    const source = readFileSync(new URL(file, DIR), 'utf8')
    assert.doesNotMatch(source, /\bdrafts\b/, `${file} 还在引用遗留的草稿字段`)
  }
})

// React #185 防复发:useDesk 走 useSyncExternalStore,选择器缺字段时用 ?? [] 兜底
// 会在每次渲染返回新数组,判定为快照持续变化,无限重渲染直到 'main' slot 崩溃。
// 缺字段一律回落 desk.js 导出的 EMPTY_LIST(同一个引用)。
test('useDesk 选择器不得每次渲染返回新数组(React #185 防复发)', () => {
  for (const file of readdirSync(DIR)) {
    if (!file.endsWith('.jsx') && !file.endsWith('.js')) continue
    const source = readFileSync(new URL(file, DIR), 'utf8')
    assert.doesNotMatch(source, /useDesk\([^\n]*\?\? \[\]/, `${file} 的 useDesk 选择器里还有 ?? [],要改用 desk.js 的 EMPTY_LIST`)
  }
})

// 拖拽接线(ADR 0011 补充):灵感卡与胶囊卡都能拖走,落手由接驳条在 window 捕获阶段接管,
// 灵感墙上一张卡拖到另一张卡上 = 合成胶囊。这三处任何一处掉线,用户看到的就是「拖不动」。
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

// 胶囊改名(需求):浮层标题点一下就地编辑,回车/失焦即存,只走 update_capsule 的 name;
// 输入框里按 Esc 只还原名字,不能连浮层一起关掉。
test('胶囊改名：标题可点开编辑,提交落 update_capsule 的 name', () => {
  const capsule = readFileSync(new URL('./capsule.jsx', DIR), 'utf8')
  assert.match(capsule, /op: 'update_capsule', id: capsule\.id, name/, '改名要落在 update_capsule 的 name 上')
  assert.match(capsule, /onBlur=\{commit\}/, '点到别处要自动保存')
  assert.match(capsule, /<CapsuleName capsule=\{capsule\} \/>/, '浮层标题要用可编辑的那一个')
  assert.match(capsule, /const typing = event\.target\.closest\?\.\('input,textarea,select'\)/, 'Esc 要先看焦点在不在输入框里')
})

// 胶囊是一张卡(ADR 0011):排期与成稿都按整体算,托盘里不拆成员
test('排期页把胶囊当一张卡：拖到日历全体一起排、成稿按整张走', () => {
  const schedule = readFileSync(new URL('./schedule.jsx', DIR), 'utf8')
  assert.match(schedule, /awaitingSchedule\(state, item\)/, '待排期托盘要用共享谓词')
  assert.doesNotMatch(schedule, /capsuleDrafted/, '胶囊已用口径改由作品引用派生,不再看素材状态')
  assert.match(schedule, /const members = capsule\.itemIds\.map\(itemId => byId\.get\(itemId\)\)/, '拖到日历要取全部成员')
  assert.doesNotMatch(schedule, /filter(row => row && awaitingSchedule(row))/, '不能只排还没排期的成员,否则一张胶囊摊在两处')
})

// 来源打开是整组按钮：箭头只是语义提示，不能成为唯一可点目标；胶囊里还要隔离排序与整卡打开。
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
  assert.match(source, /revRef\.current = result\.rev/, '保存成功要同步刷新 rev，队列后一次不能继续用旧 rev')
  assert.match(source, /const fields = flushed\.fields/, '发布必须使用 flush 实际保存的快照')
})

test('预览即发布(ADR 0026):iframe 同源产物、公众号两档宽度、粘贴走上传原语、体检前置', () => {
  const source = readFileSync(new URL('./work-editor.jsx', DIR), 'utf8')
  // 预览与投递共用同一份内核产物:iframe srcDoc 吃 renderPage,相对引用解析成宿主地址
  assert.match(source, /srcDoc=\{srcDoc\}/, '预览走 iframe srcdoc')
  assert.match(source, /renderPage\(deferred, theme, \{[\s\S]*?resolveImage/, '渲染内核产整页,预览解析 images/ 相对引用')
  assert.match(source, /writing-desk\/files\//, '相对引用映射到宿主资产路由')
  assert.match(source, /sandbox="allow-same-origin"/, 'iframe 同源沙箱:宿主主题渗透不进来,滚动可读')
  assert.doesNotMatch(source, /renderBody/, '旧的双产物渲染已退役')
  // 两档宽度:390 公众号阅读视图 / 677 正文全宽;375/578 退役
  const css = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.match(css, /\.md-work-device\.is-phone \{ width: 390px/, '手机档 390 公众号模拟')
  assert.match(css, /\.md-work-device\.is-desktop \{ width: 677px/, '桌面档 677 正文全宽')
  assert.ok(!css.includes('375px') || !/\.md-work-device[^}]*375px/.test(css), '375 退役')
  assert.ok(!css.includes('578px'), '578 退役')
  // 粘贴/拖入配图:走 uploadFile 上传原语,光标处插 images/… 相对引用;源文不嵌 data URI
  assert.match(source, /takePicture/, '粘贴配图有独立入口')
  assert.match(source, /uploadFile\(file\)/, '图片上传走既有原语')
  assert.match(source, /insert\?\.\(`!\[\$\{file\.name\}\]\(images\/\$\{name\}\)`\)/, '光标处插 images/ 相对引用')
  assert.match(source, /addEventListener\('paste'/, '写作区抢 paste 事件')
  assert.match(source, /addEventListener\('drop'/, '写作区抢 drop 事件')
  assert.doesNotMatch(source, /dataURI|data:/, '源文永不嵌 data URI')
  // 滚动同步:比例换算 + 布尔锁 + rAF + passive
  assert.match(source, /scrollLockRef\.current/, '滚动同步有布尔锁')
  assert.match(source, /requestAnimationFrame/, '滚动同步走 rAF 合帧')
  assert.match(source, /\{ passive: true \}/, '滚动监听 passive')
  // 体检前置:blocker 禁发布;公众号名称存作品字段
  assert.match(source, /blockers\.length > 0/, '阻断条目禁用发布按钮')
  assert.match(source, /accountName/, '公众号名称存作品字段')
  // 阅读视图头(修订):标题/头像/昵称/日期长在预览文档内部,旧壳(状态栏/返回条/赞在看)退役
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
  assert.ok(style.includes('styles.filter(row => !row.preset)'), '提炼写回不覆盖预设卡')
  assert.ok(style.includes('onTakeAll={takeAll}'), '全部用上只提交一次')

  const dock = readFileSync(new URL('./dock.jsx', DIR), 'utf8')
  assert.ok(!dock.includes("phase === 'dormant' ? null"), '接驳条空闲也有提示')
})

// 胶囊成员是等宽等高的两列网格，不用瀑布流或取消两行标题最低高度来制造参差。
test('胶囊成员两列等尺寸，头部图标在窄栏保持清晰', () => {
  const styles = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.match(styles, /\.md-pile-grid \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 12px; align-items: stretch; \}/)
  assert.match(styles, /\.md-pile-card > \.md-tile\.is-bare \{ display: flex; flex-direction: column; height: 100%; \}/)
  assert.match(styles, /\.md-pile-card \.md-tile\.is-bare \.md-tile-title \{ min-height: calc\(1\.42em \* 2\); \}/)
  assert.match(styles, /\.md-root \.md-capsule-action svg \{ flex: none; width: 22px; height: 22px; \}/)
})

// 模板选择器给缩略图卡片(所见即所得),设置页头像可点击放大、替换按钮在头像右侧。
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
  assert.ok(style.includes('styles.filter(row => !row.preset)'), '提炼写回不覆盖预设卡')
  assert.ok(style.includes('onTakeAll={takeAll}'), '全部用上只提交一次')

  const dock = readFileSync(new URL('./dock.jsx', DIR), 'utf8')
  assert.ok(!dock.includes("phase === 'dormant' ? null"), '接驳条空闲也有提示')
})

// 胶囊成员是等宽等高的两列网格，不用瀑布流或取消两行标题最低高度来制造参差。
test('胶囊成员两列等尺寸，头部图标在窄栏保持清晰', () => {
  const styles = readFileSync(new URL('./styles.css', DIR), 'utf8')
  assert.match(styles, /\.md-pile-grid \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 12px; align-items: stretch; \}/)
  assert.match(styles, /\.md-pile-card > \.md-tile\.is-bare \{ display: flex; flex-direction: column; height: 100%; \}/)
  assert.match(styles, /\.md-pile-card \.md-tile\.is-bare \.md-tile-title \{ min-height: calc\(1\.42em \* 2\); \}/)
  assert.match(styles, /\.md-root \.md-capsule-action svg \{ flex: none; width: 22px; height: 22px; \}/)
})

// 模板选择器给缩略图卡片(所见即所得),设置页头像可点击放大、替换按钮在头像右侧。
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
