// 风格：按博主类型分板块的预设，加上从创作会话提炼的专属风格。选哪张，就按哪张写。
import React from 'react'
import { dispatchOps, EMPTY_LIST, getDesk, harvestText, refreshState, toast, useDesk } from './desk.js'
import { openStyleSession } from './session-link.js'
import { LearnFromWorksDialog } from './learn-from-works.jsx'
import evidenceCss from './style-evidence.css'
import { lang, t, useLang } from './i18n.js'
import { Dialog, Icon, IconButton, ICON_NAMES } from './ui.jsx'
import { MarkdownEditorPane } from './md-editor.jsx'
import { parseFrontmatter, parseSkillMd, parseStyleMd, serializeFrontmatter, serializeSkillMd, serializeStyleMd, STYLE_BODY_FIELDS } from '../src/skill-package.js'
import styleEditorCss from './style-editor.css'
import { STYLE_CATEGORIES, hash, styleIcon } from './util.js'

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
      {ICON_NAMES.map(name => (
        <button type="button" key={name} role="radio" aria-checked={value === name} aria-label={name} title={name}
          className={value === name ? 'is-on' : ''} onClick={() => onChange(name)}><Icon name={name} size={16} /></button>
      ))}
    </div>
  )
}

/** 直接编辑风格源文件：正文即 md，名字和图标单独编辑并与 frontmatter 同步。 */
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
    if (latest && serializeStyleMd(latest) !== baseline.current && source !== baseline.current
      && !window.confirm(t('风格文件在别处改过，还要用我的覆盖吗？'))) return
    const parsed = parseStyleMd(source)
    const payload = { op: 'update_style', id: style.id, name: name || parsed.name || style.name, icon }
    for (const key of STYLE_BODY_FIELDS) payload[key] = parsed[key] ?? (Array.isArray(style[key]) ? [] : '')
    dispatchOps([payload], { label: t('修改风格「{name}」', { name: payload.name }) })
    onClose()
  }
  return (
    <Dialog title={t('编辑风格源文件')} onClose={onClose} width={920} className="md-source-dialog">
      <div className="md-source-head">
        <label className="md-field md-source-name"><span>{t('名字')}</span>
          <input value={name} onChange={e => { setName(e.target.value); patchIdentity({ name: e.target.value }) }} /></label>
        <label className="md-field md-source-name"><span>{t('图标')}</span>
          <input value={icon} onChange={e => { setIcon(e.target.value); patchIdentity({ icon: e.target.value }) }} placeholder="✍️ 或图标名" /></label>
      </div>
      <IconPicker value={icon} onChange={value => { setIcon(value); patchIdentity({ icon: value }) }} />
      <p className="md-source-hint">{t('左边直接改这张风格的源文件，右边实时渲染；名字与图标写在文件开头。')}</p>
      <MarkdownEditorPane value={source} onChange={onSource} ariaLabel={t('风格源文件')} placeholder={t('整体：…')} />
      <div className="md-form-foot">
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('保存')}</button>
      </div>
    </Dialog>
  )
}

/** 全局写作规则：与风格卡分文件，直接编辑规则源文件。 */
function RulesSourceDialog({ rules, onClose }) {
  const [source, setSource] = React.useState(() => serializeSkillMd({ rules }))
  const baseline = React.useRef(source)
  const submit = async () => {
    await refreshState()
    const latest = (getDesk().state?.skills ?? []).filter(row => !row.sample && (row.status === 'active' || row.status === 'exported'))
    if (serializeSkillMd({ rules: latest }) !== baseline.current && source !== baseline.current
      && !window.confirm(t('规则文件在别处改过，还要用我的覆盖吗？'))) return
    const parsed = parseSkillMd(source)
    const byId = new Map(rules.map(rule => [rule.id, rule]))
    const kept = new Set()
    const ops = []
    for (const rule of parsed.rules) {
      if (rule.id && byId.has(rule.id)) {
        kept.add(rule.id)
        ops.push({ op: 'update_skill', id: rule.id, name: rule.name, rule: rule.rule, kind: rule.kind, confidence: rule.confidence, status: 'active', source: rule.source, evidence: rule.evidence })
      } else {
        ops.push({ op: 'add_skill', name: rule.name, rule: rule.rule, kind: rule.kind, confidence: rule.confidence, status: 'active', source: rule.source || 'manual', evidence: rule.evidence })
      }
    }
    for (const old of rules) if (!kept.has(old.id)) ops.push({ op: 'delete_skill', id: old.id })
    if (ops.length) dispatchOps(ops, { label: t('修改全局写作规则') })
    onClose()
  }
  return (
    <Dialog title={t('编辑全局写作规则')} onClose={onClose} width={920} className="md-source-dialog">
      <p className="md-source-hint">{t('这份文件对所有风格生效。每行一条规则，改名、改正文、增删行都会立刻写回。')}</p>
      <MarkdownEditorPane value={source} onChange={setSource} ariaLabel={t('全局写作规则源文件')} placeholder={'- **规则名**:规则正文'} />
      <div className="md-form-foot">
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" onClick={submit}>{t('保存')}</button>
      </div>
    </Dialog>
  )
}

function StyleCard({ style, active, onEdit }) {
  return (
    <article className={`md-style ${active ? 'is-active' : ''}`}>
      <header>
        <span className={`md-style-icon tone-${hash(style.id) % 6}`} aria-hidden="true">{ICON_NAMES.includes(style.icon) ? <Icon name={style.icon} size={20} /> : styleIcon(style)}</span>
        <div>
          <strong>{style.name}</strong>
          <small>{active ? t('正在使用') : style.preset ? t(style.category) : style.source ?? t('手动')}</small>
        </div>
        <span className="md-grow" />
        <IconButton icon="edit" label={t('编辑「{name}」', { name: style.name })} onClick={() => onEdit(style)} />
      </header>
      {style.summary ? <p className="md-style-summary">{style.summary}</p> : null}
      {style.samples?.[0] ? <blockquote>{style.samples[0]}</blockquote> : null}
      <footer>
        <button type="button" className={`md-pill is-small ${active ? '' : 'is-primary'}`} onClick={() => dispatchOps([{ op: 'set_style', id: active ? null : style.id }], { label: t('切换风格'), silent: true })}>{active ? t('不用了') : t('用这个写')}</button>
      </footer>
    </article>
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
  const heroRef = React.useRef(null)
  const [category, setCategory] = React.useState('全部')
  React.useEffect(() => {
    const el = heroRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => el.classList.toggle('is-ripple-active', entries.some(entry => entry.isIntersecting)), { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const active = styles.find(row => row.id === activeId)
  const mine = styles.filter(row => !row.preset)
  const presets = styles.filter(row => row.preset)
  const categories = STYLE_CATEGORIES.filter(name => presets.some(row => row.category === name))
  const shown = category === '全部' ? categories : categories.filter(name => name === category)
  const proposed = skills.filter(s => s.status === 'proposed')
  const rules = skills.filter(s => s.status !== 'proposed')
  // 证据链上屏:启用前先看得到硬/软、置信度与原文出处,别让用户盲目确认一条编造的规则。
  const rule = skill => {
    const number = typeof skill.confidence === 'number' && Number.isFinite(skill.confidence) ? skill.confidence : 0.5
    const bandKey = number >= 0.8 ? 'high' : number >= 0.6 ? 'mid' : 'low'
    const bandLabel = bandKey === 'high' ? t('高') : bandKey === 'mid' ? t('中') : t('低')
    const kind = skill.kind === 'soft' ? t('软范式') : t('硬规则')
    const evidence = typeof skill.evidence === 'string' ? skill.evidence.trim() : ''
    return (
      <li key={skill.id} className="md-rule">
        <div>
          <div className="md-rule-head">
            <strong>{skill.name}</strong>
            <span className={`md-rule-kind ${skill.kind === 'soft' ? 'is-soft' : ''}`}>{kind}</span>
            <span className={`md-rule-conf is-${bandKey}`}>{t('置信度')}{bandLabel}</span>
          </div>
          {/* 来源(工单 #10):「成稿反馈」的规则是从你对成稿的修改里沉淀的,一眼能认出来 */}
          {skill.source ? <small className="md-rule-source">{skill.source}</small> : null}
          <p>{skill.rule}</p>
          {evidence ? <small className="md-rule-evidence" title={evidence}>{evidence}</small> : null}
          {skill.status === 'proposed' && evidence.length < 20 ? <small className="md-rule-warn">{t('依据不足，启用前请核对原文出处')}</small> : null}
        </div>
        {skill.status === 'proposed'
          ? <button type="button" className="md-pill is-small is-primary" onClick={() => dispatchOps([{ op: 'update_skill', id: skill.id, status: 'active' }], { label: t('启用规则「{name}」', { name: skill.name }), silent: true })}>{t('启用')}</button>
          : <button type="button" className="md-pill is-small" onClick={() => dispatchOps([{ op: 'update_skill', id: skill.id, status: 'proposed' }], { label: t('停用规则「{name}」', { name: skill.name }), silent: true })}>{t('停用')}</button>}
        <IconButton icon="trash" label={t('删除规则「{name}」', { name: skill.name })} onClick={() => dispatchOps([{ op: 'delete_skill', id: skill.id }], { label: t('删除规则「{name}」', { name: skill.name }) })} />
      </li>
    )
  }
  return (
    <div className="md-board-page">
      {/* 证据链样式单独成文件，这里随 StyleView 注入（main 槽）。 */}
      <style>{evidenceCss}</style>
      <style>{styleEditorCss}</style>
      <div className="md-style-page">
        <section ref={heroRef} className="md-tile md-i-hero md-style-hero">
          <div className="md-hero-copy">
            <h1 className="md-i-line">
              {active ? <>{t('现在按')} <span className="md-inline-emoji" aria-hidden="true">{styleIcon(active)}</span> <b>{active.name}</b> {t('的风格写。')}</> : <>{t('选一种预设直接开写，')}<br />{t('或者贴几篇你写过的稿子，提炼你的风格。')}</>}
            </h1>
            <div className="md-hero-actions">
              <button type="button" className="md-pill is-primary" onClick={() => setAdding('text')}><Icon name="pen" size={14} />{t('贴内容')}</button>
              <button type="button" className="md-pill" onClick={() => setAdding('url')}><Icon name="link" size={14} />{t('贴链接')}</button>
              <button type="button" className="md-pill" onClick={() => setLearning(true)}><Icon name="branch" size={14} />{t('从作品学习')}</button>
            </div>
          </div>
        </section>

        {mine.length ? (
          <section className="md-style-section" aria-label={t('我的风格')}>
            <h2><span aria-hidden="true">✍️</span>{t('我的风格')}</h2>
            <div className="md-style-grid">{mine.map(style => <StyleCard key={style.id} style={style} active={style.id === activeId} onEdit={setEditing} />)}</div>
          </section>
        ) : null}

        <div className="md-style-filter" role="tablist" aria-label={t('博主类型')}>
          {['全部', ...categories].map(name => <button type="button" key={name} role="tab" aria-selected={category === name} className={category === name ? 'is-on' : ''} onClick={() => setCategory(name)}>{t(name)}</button>)}
        </div>

        {shown.map(name => (
          <section key={name} className="md-style-section" aria-label={t(name)}>
            <h2>{t(name)}</h2>
            <div className="md-style-grid">{presets.filter(row => row.category === name).map(style => <StyleCard key={style.id} style={style} active={style.id === activeId} />)}</div>
          </section>
        ))}

        <section className="md-tile md-rules">
          <header className="md-tile-head">
            <h2>{t('写作规则')}</h2>
            <span className="md-tile-meta">{t('每种风格都会遵守')}</span>
            <span className="md-grow" />
            <button type="button" className="md-pill is-small is-primary" onClick={() => setRulesOpen(true)}><Icon name="edit" size={13} />{t('编辑规则文件')}</button>
          </header>
          <ul>
            {proposed.map(rule)}
            {rules.map(rule)}
            {!proposed.length && !rules.length ? <li className="md-muted md-rule-empty">{t('在创作会话里确认的规则会出现在这里；编辑即写回全局规则文件。')}</li> : null}
          </ul>
        </section>
      </div>
      {adding ? <AddStyleDialog initialTab={adding} styleNames={styles.map(row => row.name)} onClose={() => setAdding(null)} /> : null}
      {editing ? <StyleSourceDialog style={editing} onClose={() => setEditing(null)} /> : null}
      {rulesOpen ? <RulesSourceDialog rules={rules} onClose={() => setRulesOpen(false)} /> : null}
      {learning ? <LearnFromWorksDialog onClose={() => setLearning(false)} /> : null}
    </div>
  )
}
