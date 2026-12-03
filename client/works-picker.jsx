// 作品勾选(ADR 0014/0028/0029):选 1–6 篇有正文的作品当提炼样本。
// 只在风格页的提炼面板里出现;应用不改动原作品,也不自动启用候选规则/风格卡。
// 已经提炼过的作品退出新样本序列(ADR 0029):默认收起在末尾一小行里,要重读再展开。
import React from 'react'
import { PUBLICATION_LABEL, workDistilled, workHasText, workState, workTitle } from '../src/work.js'
import { toast } from './desk.js'
import { t } from './i18n.js'
import { Icon } from './ui.jsx'

const MAX_WORKS = 6

/** 能当材料的作品：有正文就行。归档不等于不可用——投递即发布后，归档里的恰恰是最该学的那些。 */
export function workCandidates(works) {
  return (works ?? []).filter(workHasText)
}

/** 作品勾选列表：1–6 篇，按「已发布优先 + 最近改动」排序。风格页的提炼面板直接用它。 */
export function WorksPicker({ works, ids, onChange }) {
  const sorted = [...works].sort((a, b) => {
    const published = (workState(b) === 'published') - (workState(a) === 'published')
    return published || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))
  })
  const fresh = sorted.filter(work => !workDistilled(work))
  const done = sorted.filter(work => workDistilled(work))
  // 从发布处带进来的预勾选可能正是提炼过的那篇:开头就把那一组摊开,之后由用户自己收放。
  const [open, setOpen] = React.useState(() => done.some(work => (ids ?? []).includes(work.id)))
  const toggle = (id) => {
    if (ids.includes(id)) { onChange(ids.filter(row => row !== id)); return }
    if (ids.length >= MAX_WORKS) { toast(t('一次最多选 {n} 篇', { n: MAX_WORKS })); return }
    onChange([...ids, id])
  }
  if (!works.length) return <p className="md-muted">{t('还没有可以提炼的作品。先成稿，再写一点正文。')}</p>

  const row = (work) => {
    const state = workState(work)
    const checked = ids.includes(work.id)
    const sessions = (work.sessionIds ?? []).filter(id => typeof id === 'string' && id).length
    return (
      <label key={work.id} className={`md-learn-row ${checked ? 'is-on' : ''}`}>
        <input type="checkbox" checked={checked} onChange={() => toggle(work.id)} />
        <span className="md-learn-main">
          <strong>{workTitle(work)}</strong>
          <small>
            {t(PUBLICATION_LABEL[state])}
            {' · '}
            {sessions ? t('{n} 段创作会话', { n: sessions }) : t('没有登记创作会话')}
            {workDistilled(work) ? ` · ${t('已提炼')}` : ''}
          </small>
        </span>
      </label>
    )
  }

  return (
    <>
      {fresh.length ? (
        <div className="md-learn-list" role="group" aria-label={t('选择作品')}>{fresh.map(row)}</div>
      ) : (
        <p className="md-muted">{t('有正文的作品都提炼过了；要重读，展开下面的「已提炼」。')}</p>
      )}
      {done.length ? (
        <div className="md-learn-done">
          <button type="button" className="md-learn-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
            <Icon name={open ? 'chevD' : 'chevR'} size={12} />
            {t('已提炼 {n} 篇', { n: done.length })}
          </button>
          {open ? (
            <div className="md-learn-list" role="group" aria-label={t('已提炼的作品')}>{done.map(row)}</div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}