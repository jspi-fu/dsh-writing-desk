// 风格：一条书脊回答「现在按谁写」，一面卡片墙让你先听见腔调再点用。
// 风格与规则的真源都是磁盘上的 md 文件（skills/writing-desk-voice），这里只编辑它们。
import React from 'react'
import { dispatchOps, EMPTY_LIST, getDesk, harvestText, refreshState, toast, useDesk } from './desk.js'
import { openStyleSession } from './session-link.js'
import { LearnFromWorksDialog } from './learn-from-works.jsx'
import { t, useLang } from './i18n.js'
import { Dialog, Icon, IconButton, STYLE_ICON_NAMES } from './ui.jsx'
import { MarkdownEditorPane } from './md-cm.jsx'
import { parseFrontmatter, parseSkillMd, parseStyleMd, ruleKey, serializeFrontmatter, serializeSkillMd, serializeStyleMd, STYLE_BODY_FIELDS } from '../src/skill-package.js'
import styleEditorCss from './style-editor.css'
import { STYLE_CATEGORIES, hash } from './util.js'
import { STYLE_CATEGORY_ICONS } from '../src/style-presets.js'
import { RULE_DESCRIPTION } from '../src/skill-names.js'

const EMOJI = /\p{Extended_Pictographic}/u

/** 一张风格的图标：lucide 名字 → 图标；旧数据里的 emoji → 文字；都没有 → 板块图标。 */
export function StyleGlyph({ style, size = 18 }) {
  if (typeof style.icon === 'string' && EMOJI.test(style.icon)) return <span aria-hidden="true">{style.icon}</span>
  const name = STYLE_ICON_NAMES.includes(style.icon) ? style.icon : STYLE_CATEGORY_ICONS[style.category] ?? 'pen'
  return <Icon name={name} size={size} />
}

const toneOf = style => `tone-${hash(style.id) % 6}`

// 提炼入口(ADR 0006):模型调用在会话侧——贴的文字直接进 prompt,贴的链接先只抓正文。
function AddStyleDialog({ initialTab, styleNames, onClose }) {
  const [tab, setTab] = React.useState(initialTab)
  const [text, setText] = React.useState('')
  const [urls, setUrls] = React.useState('')
  const [name, setName] = React.useState('')
  const [existing, setExisting] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    let material = text.trim()
    if (tab === 'url') {
      const links = urls.split(/\s+/).filter(Boolean)
      try {
        const data = await harvestText(links)
        for (const failure of data.failures ?? []) toast(failure, { error: true })
        material = data.text
      } catch (err) {
        toast(err.message, { error: true })
        setBusy(false)
        return
      }
    }
    openStyleSession(material, existing || name)
    setBusy(false)
    onClose()
  }
  return (
    <Dialog title={t('交给创作会话提炼')} onClose={onClose} width={520}>
      <div className="md-capture-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'text'} className={tab === 'text' ? 'is-on' : ''} onClick={() => setTab('text')}>{t('贴内容')}</button>
        <button type="button" role="tab" aria-selected={tab === 'url'} className={tab === 'url' ? 'is-on' : ''} onClick={() => setTab('url')}>{t('贴链接')}</button>
      </div>
      <form className="md-form" onSubmit={submit}>
        {tab === 'text' ? (
          <label className="md-field">
            <span>{t('内容')}</span>
            <textarea rows={8} required value={text} onChange={e => setText(e.target.value)} placeholder={t('贴几篇你写过的稿子，越多越准。')} />
          </label>
        ) : (
          <label className="md-field">
            <span>{t('链接')}</span>
            <textarea rows={4} required value={urls} onChange={e => setUrls(e.target.value)} placeholder={t('你自己发过的内容链接\n一行一个，最多 5 个')} />
            <small>{t('只读公开页面。需要登录才能看的内容，把文字直接贴进来。')}</small>
          </label>
        )}
        <label className="md-field">
          <span>{t('名字（可选）')}</span>
          <select value={existing} onChange={e => { setExisting(e.target.value); if (e.target.value) setName('') }}>
            <option value="">{t('新建风格，自己起名')}</option>
            {styleNames.map(option => <option key={option} value={option}>{option}</option>)}
          </select>
          {existing ? null : <input value={name} onChange={e => setName(e.target.value)} placeholder={t('比如我的公众号风格')} />}
        </label>
        <div className="md-form-foot">
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
          <button type="submit" className="md-btn is-primary" disabled={busy}>{busy ? <span className="md-shimmer">{t('正在打开…')}</span> : t('交给创作会话提炼')}</button>
        </div>
      </form>
    </Dialog>
  )
}

function IconPicker({ value, onChange }) {
  return (
    <div className="md-icon-picker" role="radiogroup" aria-label={t('图标')}>
      {STYLE_ICON_NAMES.map(name => (
        <button type="button" key={name} role="radio" aria-checked={value === name} aria-label={name} title={name}
          className={value === name ? 'is-on' : ''} onClick={() => onChange(name)}><Icon name={name} size={16} /></button>
      ))}
    </div>
  )
}

/** 直接编辑风格源文件：同一个编辑区里光标行露原文，其余行即时渲染；名字与图标单独编辑并与 frontmatter 同步。 */
function StyleSourceDialog({ style, onClose }) {
  const [source, setSource] = React.useState(() => serializeStyleMd(style))
  const baseline = React.useRef(source)
  const [name, setName] = React.useState(style.name || '')
  const [icon, setIcon] = React.useState(style.icon || '')
  const patchIdentity = (patch) => {
    setSource(current => {
      const { data, body } = parseFrontmatter(current)
      return serializeFrontmatter({ ...data, name: patch.name ?? name, icon: patch.icon ?? icon }, body)
    })
  }
  const onSource = (text) => {
    setSource(text)
    const { data } = parseFrontmatter(text)
    if (data.name && data.name !== name) setName(data.name)
    if (data.icon && data.icon !== icon) setIcon(data.icon)
  }
  const submit = async () => {
    await refreshState()
    const latest = getDesk().state?.styles?.find(row => row.id === style.id)
    if (latest && serializeStyleMd(latest) !== baseline.current
      && !window.confirm(t('风格文件在别处改过，还要用我的覆盖吗？'))) return
    const parsed = parseStyleMd(source)
    const payload = { op: 'update_style', id: style.id, name: name || parsed.name || style.name, icon }
    for (const key of STYLE_BODY_FIELDS) payload[key] = parsed[key] ?? (Array.isArray(style[key]) ? [] : '')
    // 字段之外的散文行（用户自己加的小标题、说明）也一并写回文件。
    payload.prose = parsed.prose ?? []
    dispatchOps([payload], { label: t('修改风格「{name}」', { name: payload.name }) })
    onClose()
  }
  return (
    <Dialog title={t('编辑风格源文件')} onClose={onClose} width={920} className="md-source-dialog">
      <div className="md-source-head">
        <label className="md-field md-source-name"><span>{t('名字')}</span>
          <input value={name} onChange={e => { setName(e.target.value); patchIdentity({ name: e.target.value }) }} /></label>
      </div>
      <IconPicker value={icon} onChange={value => { setIcon(value); patchIdentity({ icon: value }) }} />
      <p className="md-source-hint">{t('这一个编辑区就是那张风格文件本身：光标停在哪一行，哪一行露出原文，其余行当场渲染。名字与图标会同步写进文件开头。')}</p>
      <MarkdownEditorPane className="md-source-pane" value={source} onChange={onSource} ariaLabel={t('风格源文件')} placeholder={t('整体：…')} minHeight={340} />
      <div className="md-form-foot">
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('保存')}</button>
      </div>
    </Dialog>
  )
}

/** 全局写作规则：与风格分文件，直接编辑规则源文件；候选规则在页顶用「用上 / 不要」两态处理。 */
function RulesSourceDialog({ rules: input, onClose }) {
  const rules = input.filter(rule => !rule.sample)
  // 源文件编辑器显示的就是 SKILL.md 本身：标题下那句描述、规则之外的散文都在里面。
  const proseNow = (getDesk().state?.skillProse ?? EMPTY_LIST)
  const [source, setSource] = React.useState(() => serializeSkillMd({ description: RULE_DESCRIPTION, rules, prose: proseNow }))
  const baseline = React.useRef(source)
  const submit = async () => {
    await refreshState()
    const latest = (getDesk().state?.skills ?? []).filter(row => !row.sample && row.status !== 'proposed')
    const latestProse = (getDesk().state?.skillProse ?? EMPTY_LIST)
    if (serializeSkillMd({ description: RULE_DESCRIPTION, rules: latest, prose: latestProse }) !== baseline.current
      && !window.confirm(t('规则文件在别处改过，还要用我的覆盖吗？'))) return
    const parsed = parseSkillMd(source)
    const byKey = new Map(rules.map(rule => [ruleKey(rule), rule]))
    const kept = new Set()
    const ops = []
    for (const rule of parsed.rules) {
      const old = byKey.get(ruleKey(rule))
      if (old) {
        kept.add(old.id)
        ops.push({ op: 'update_skill', id: old.id, name: rule.name, rule: rule.rule })
      } else {
        ops.push({ op: 'add_skill', name: rule.name, rule: rule.rule, status: 'active', origin: 'manual' })
      }
    }
    for (const old of rules) if (!kept.has(old.id)) ops.push({ op: 'delete_skill', id: old.id })
    if (parsed.prose.join('\n') !== (getDesk().state?.skillProse ?? []).join('\n')) {
      ops.push({ op: 'set_skill_prose', prose: parsed.prose })
    }
    if (ops.length) dispatchOps(ops, { label: t('修改全局写作规则') })
    onClose()
  }
  return (
    <Dialog title={t('编辑全局写作规则')} onClose={onClose} width={920} className="md-source-dialog">
      <p className="md-source-hint">{t('这份文件对所有风格生效。每行一条规则，改名、改正文、增删行都会立刻写回。')}</p>
      <MarkdownEditorPane className="md-source-pane" value={source} onChange={setSource} ariaLabel={t('全局写作规则源文件')} placeholder="- **规则名**:规则正文" minHeight={320} />
      <div className="md-form-foot">
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('保存')}</button>
      </div>
    </Dialog>
  )
}

/** 书脊：现在按谁写、换一个、三个学习入口、规则入口。窄屏时它就是页顶的 hero。 */
export function StyleCover({ active, rulesCount, proposedCount, onSwap, onAdd, onLearn, onRules, coverRef }) {
  return (
    <aside ref={coverRef} className="md-style-cover">
      <span className="md-style-cover-grain" aria-hidden="true" />
      <span className="md-style-cover-plate" aria-hidden="true" />
      <span className="md-style-cover-sheen" aria-hidden="true" />
      <span className="md-style-cover-bands" aria-hidden="true" />
      <div className="md-style-cover-top">
        <span className="md-style-kicker"><Icon name="pen" size={12} />{t('现在按谁写')}</span>
        <button type="button" className="md-style-cover-rule" onClick={onRules}>
          <Icon name="book-open" size={13} />
          {t('写作规则')}
          <span>{rulesCount}</span>
          {proposedCount ? <span className="md-style-cover-rule-badge">{proposedCount}</span> : null}
        </button>
      </div>
      <div className="md-style-cover-hero">
      {active ? (
        <>
          <div className="md-style-now">
            <span className="md-style-now-icon"><StyleGlyph style={active} size={26} /></span>
            <span className="md-style-now-copy">
              <em className="md-style-now-cat">{active.preset ? t(active.category) : t('我的风格')}</em>
              <strong>{active.name}</strong>
            </span>
          </div>
          {active.samples?.[0]
            ? <p className="md-style-quote">{active.samples[0]}</p>
            : active.summary ? <p className="md-style-quote md-style-quote-muted">{active.summary}</p> : null}
        </>
      ) : (
        <>
          <div className="md-style-now">
            <span className="md-style-now-icon"><Icon name="pen" size={24} /></span>
            <span className="md-style-now-copy">
              <em className="md-style-now-cat">{t('点下面任意一张卡就开始')}</em>
              <strong>{t('还没选风格')}</strong>
            </span>
          </div>
          <p className="md-style-quote md-style-quote-muted">{t('选一种预设直接开写，或者贴几篇你写过的稿子，提炼你自己的腔调。')}</p>
        </>
      )}
      </div>
      <div className="md-style-cover-actions">
        <button type="button" className="md-style-swap" onClick={onSwap}>
          <Icon name="shuffle" size={14} />
          {active ? t('换一个') : t('随便挑一个')}
          <Icon name="chevR" size={14} className="md-style-swap-arrow" />
        </button>
        <div className="md-style-learn">
          <button type="button" className="md-style-learn-btn is-solid" onClick={() => onAdd('text')}><Icon name="pen" size={13} />{t('贴内容')}</button>
          <button type="button" className="md-style-learn-btn" onClick={() => onAdd('url')}><Icon name="link" size={13} />{t('贴链接')}</button>
          <button type="button" className="md-style-learn-btn" onClick={onLearn}><Icon name="sparkles" size={13} />{t('从作品学习')}</button>
        </div>
      </div>
      <div className="md-style-cover-foot">
        <span>{t('风格与规则都是能直接改的 md 文件')}</span>
        <span className="md-style-cover-seal" aria-hidden="true"><Icon name="book-open" size={13} /></span>
      </div>
      <span className="md-style-cover-ornament" aria-hidden="true" />
    </aside>
  )
}

/** 一张卡：图标、名字、一句话体感、试音句、口头禅。整张卡就是「用这个写」。 */
export function StyleCard({ style, active, onUse, onEdit }) {
  const words = (style.words ?? []).slice(0, 3)
  const canEdit = !style.preset
  return (
    <article
      className={`md-style-card ${active ? 'is-active' : ''}`}
      onClick={() => { if (!active) onUse(style) }}
    >
      <header>
        <span className={`md-style-card-icon ${toneOf(style)}`} aria-hidden="true"><StyleGlyph style={style} size={19} /></span>
        <span className="md-style-card-title">
          <strong>{style.name}</strong>
          <small>{active ? t('正在使用') : style.preset ? t(style.category) : t('我的风格')}</small>
        </span>
        {canEdit ? (
          <IconButton icon="pen" label={t('编辑「{name}」', { name: style.name })} className="md-style-card-edit"
            onClick={event => { event.stopPropagation(); onEdit(style) }} />
        ) : null}
      </header>
      {style.summary ? <p className="md-style-summary">{style.summary}</p> : null}
      {style.samples?.[0] ? <p className="md-style-voice">「{style.samples[0]}」</p> : <p className="md-style-voice is-muted">{t('还没有试音句，进去写点什么，它就长出来了。')}</p>}
      {words.length ? <div className="md-style-words">{words.map(word => <span key={word} className="md-style-word">{word}</span>)}</div> : null}
      <div className="md-style-foot">
        {canEdit ? <span className="md-style-foot-note">{t('可以直接改它的源文件')}</span> : null}
        <button type="button" className="md-style-use" disabled={active}
          aria-label={active ? t('正在用「{name}」写', { name: style.name }) : t('用「{name}」写', { name: style.name })}
          onClick={event => { event.stopPropagation(); onUse(style) }}>
          {active ? <><Icon name="check" size={12} />{t('正在使用')}</> : <>{t('用这个写')}</>}
        </button>
      </div>
    </article>
  )
}

/** 候选规则：从稿子里看出来的写法，一行一条，只有「用上 / 不要」两态。 */
export function ProposedBand({ proposed, onTake, onDrop }) {
  if (!proposed.length) return null
  return (
    <section className="md-style-band" aria-label={t('待确认的写作规则')}>
      <div className="md-style-band-head">
        <Icon name="sparkles" size={14} />
        <span>{t('这些写法在你的稿子里反复出现，要写成规则吗？')}</span>
        <span className="md-grow" />
        <button type="button" className="md-style-band-act" onClick={() => proposed.forEach(onTake)}>{t('全部用上')}</button>
      </div>
      {proposed.map(rule => (
        <div key={rule.id} className="md-style-band-row">
          <div className="md-style-band-copy">
            <p>{rule.rule}</p>
            {rule.observation ? <small>{rule.observation}</small> : null}
          </div>
          <div className="md-style-band-actions">
            <button type="button" className="md-style-band-act is-primary" onClick={() => onTake(rule)}>{t('用上')}</button>
            <button type="button" className="md-style-band-act" onClick={() => onDrop(rule)}>{t('不要')}</button>
          </div>
        </div>
      ))}
    </section>
  )
}

export function StyleView() {
  useLang()
  const styles = useDesk(s => s.state.styles ?? EMPTY_LIST)
  const activeId = useDesk(s => s.state.activeStyleId)
  const skills = useDesk(s => s.state.skills)
  const [adding, setAdding] = React.useState(null)
  const [learning, setLearning] = React.useState(false)
  const [editing, setEditing] = React.useState(null)
  const [rulesOpen, setRulesOpen] = React.useState(false)
  const coverRef = React.useRef(null)
  React.useEffect(() => {
    const el = coverRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => el.classList.toggle('is-lit', entries.some(entry => entry.isIntersecting)), { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const active = styles.find(row => row.id === activeId)
  const mine = styles.filter(row => !row.preset)
  const presets = styles.filter(row => row.preset)
  const categories = STYLE_CATEGORIES.filter(name => presets.some(row => row.category === name))
  // 示例只用于演示候选带；它不算用户规则，也不进「写作规则」计数与源文件编辑器。
  const userRules = skills.filter(s => !s.sample)
  const proposed = userRules.filter(s => s.status === 'proposed')
  const rules = userRules.filter(s => s.status !== 'proposed')
  const proposedAll = skills.filter(s => s.status === 'proposed')

  const use = (style) => dispatchOps([{ op: 'set_style', id: style.id }], { label: t('切换到「{name}」', { name: style.name }), silent: true })
  const swap = () => {
    const pool = presets.filter(row => row.id !== activeId)
    if (!pool.length) return
    use(pool[Math.floor(Math.random() * pool.length)])
  }
  // 示例候选不属于用户：先复制成一条真规则，再删掉示例，否则它会停在 active 却永远写不进 SKILL.md。
  const take = (rule) => {
    const ops = rule.sample
      ? [{ op: 'add_skill', name: rule.name, rule: rule.rule, status: 'active', origin: 'manual', observation: rule.observation ?? '', evidence: rule.evidence ?? '', support: rule.support ?? 0 },
         { op: 'delete_skill', id: rule.id }]
      : [{ op: 'update_skill', id: rule.id, status: 'active' }]
    dispatchOps(ops, { label: t('用上规则「{name}」', { name: rule.name }), silent: true })
  }
  const drop = (rule) => dispatchOps([{ op: 'delete_skill', id: rule.id }], { label: t('不要规则「{name}」', { name: rule.name }) })

  // 源文件弹窗的初值必须是文件当前的样子：先 refresh，再拿最新一行打开。
  const openSource = async (style) => {
    await refreshState()
    const latest = getDesk().state?.styles?.find(row => row.id === style.id) ?? style
    setEditing(latest)
  }
  const openRules = async () => {
    await refreshState()
    setRulesOpen(true)
  }

  const section = (title, list, icon) => (
    <section key={title} className="md-style-section" aria-label={title}>
      <h2>
        {icon ? <Icon name={icon} size={13} /> : null}
        {title}
        <span className="md-style-count">{list.length}</span>
        <span className="md-style-hair" />
      </h2>
      <div className="md-style-grid">
        {list.map(style => <StyleCard key={style.id} style={style} active={style.id === activeId} onUse={use} onEdit={openSource} />)}
      </div>
    </section>
  )

  return (
    <div className="md-board-page">
      <style>{styleEditorCss}</style>
      <div className="md-style-page">
        <div className="md-style-layout">
          <StyleCover
            coverRef={coverRef}
            active={active}
            rulesCount={rules.length}
            proposedCount={proposedAll.length}
            onSwap={swap}
            onAdd={setAdding}
            onLearn={() => setLearning(true)}
            onRules={openRules}
          />
          <div className="md-style-main">
            <ProposedBand proposed={proposedAll} onTake={take} onDrop={drop} />
            {mine.length ? section(t('我的风格'), mine, 'pen') : null}
            {categories.map(name => section(t(name), presets.filter(row => row.category === name), STYLE_CATEGORY_ICONS[name]))}
          </div>
        </div>
      </div>
      {adding ? <AddStyleDialog initialTab={adding} styleNames={styles.map(row => row.name)} onClose={() => setAdding(null)} /> : null}
      {editing ? <StyleSourceDialog style={editing} onClose={() => setEditing(null)} /> : null}
      {rulesOpen ? <RulesSourceDialog rules={rules} onClose={() => setRulesOpen(false)} /> : null}
      {learning ? <LearnFromWorksDialog onClose={() => setLearning(false)} /> : null}
    </div>
  )
}
