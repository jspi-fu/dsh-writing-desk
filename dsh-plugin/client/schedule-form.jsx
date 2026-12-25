import React from 'react'
import { dispatchOps, EMPTY_LIST, useDesk } from './desk.js'
import { t } from './i18n.js'
import { produceTargetOptions } from './produce.js'
import { Icon, useEscapeLayer } from './ui.jsx'
import { fmtFullTime, fmtWhen, toLocalInput } from './util.js'
import { nextSlot, tonightTwenty, tomorrowNine } from './schedule-time.js'

export function ScheduleBox({ item, variant = 'inline' }) {
  const capsules = useDesk(state => state.state?.capsules ?? EMPTY_LIST)
  const knownSites = useDesk(state => state.state?.knownSites)
  const capsule = capsules.find(row => (row.itemIds ?? []).includes(item.id))
  const targets = React.useMemo(() => produceTargetOptions().filter(row => !row.general), [knownSites])
  const [open, setOpen] = React.useState(false)
  const [at, setAt] = React.useState('')
  const [platform, setPlatform] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const dateRef = React.useRef(null)
  const rootRef = React.useRef(null)
  useEscapeLayer(() => setOpen(false), variant === 'plus' && open)
  React.useEffect(() => {
    if (variant !== 'plus' || !open) return undefined
    const onPointerDown = event => { if (!rootRef.current?.contains(event.target)) setOpen(false) }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [variant, open])

  const expand = () => {
    if (open) {
      setOpen(false)
      return
    }
    setAt(toLocalInput(item.scheduledAt) || toLocalInput(nextSlot().toISOString()))
    setPlatform(item.platform ?? '')
    setOpen(true)
  }

  const save = async () => {
    if (busy || !at) return
    const date = new Date(at)
    if (Number.isNaN(date.getTime())) return
    setBusy(true)
    await dispatchOps([{ op: 'schedule_item', id: item.id, scheduledAt: date.toISOString(), reminder: true, platform: platform || null }], { label: t('排期') })
    setBusy(false)
    setOpen(false)
  }

  const unschedule = async () => {
    if (busy) return
    setBusy(true)
    await dispatchOps([{ op: 'schedule_item', id: item.id, scheduledAt: null }], { label: t('取消排期') })
    setBusy(false)
    setOpen(false)
  }

  const now = new Date()
  const canTonight = tonightTwenty(now).getTime() > now.getTime()
  const platformLabel = item.platform ? t(targets.find(row => row.id === item.platform)?.label ?? item.platform) : ''
  const panel = open ? (
    <div className={`md-schedule-panel ${variant === 'plus' ? 'is-tray' : ''}`}>
      {capsule ? <p className="md-schedulebox-hint">{t('这张灵感属于胶囊「{name}」：整张胶囊一起排期。', { name: capsule.name })}</p> : null}
      <div className="md-field">
        <span>{t('提醒时间')}</span>
        <div className="md-schedule-quick">
          <button type="button" className="md-btn is-mini" disabled={!canTonight} onClick={() => setAt(toLocalInput(tonightTwenty().toISOString()))}>{t('今晚 20:00')}</button>
          <button type="button" className="md-btn is-mini" onClick={() => setAt(toLocalInput(tomorrowNine().toISOString()))}>{t('明早 09:00')}</button>
          <button type="button" className="md-btn is-mini" onClick={() => dateRef.current?.focus()}>{t('自定义')}</button>
        </div>
        <input ref={dateRef} type="datetime-local" value={at} onChange={event => setAt(event.target.value)} />
        <p className="md-field-hint">{t('到点会在应用内提醒，不需要每次再打开开关。')}</p>
      </div>
      <label className="md-field">
        <span>{t('打算发去哪')}</span>
        <select value={platform} onChange={event => setPlatform(event.target.value)}>
          <option value="">{t('不指定')}</option>
          {targets.map(row => <option key={row.id} value={row.id}>{t(row.label)}</option>)}
        </select>
      </label>
      <div className="md-schedulebox-foot">
        {item.scheduledAt ? <button type="button" className="md-btn is-danger" disabled={busy} onClick={unschedule}>{t('取消排期')}</button> : null}
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={() => setOpen(false)}>{t('收起')}</button>
        <button type="button" className="md-btn is-primary" disabled={busy || !at} onClick={save}>{busy ? t('保存中…') : t('排期')}</button>
      </div>
    </div>
  ) : null
  if (variant === 'plus') {
    return (
      <span className="md-schedule-pop" ref={rootRef}>
        <button
          type="button"
          className={`md-schedule-plus ${open ? 'is-open' : ''}`}
          aria-label={t('设置排期')}
          data-tooltip={t('设置排期')}
          aria-expanded={open}
          onClick={expand}
        >
          <Icon name="plus" size={14} />
        </button>
        {panel}
      </span>
    )
  }
  return (
    <>
      <button
        type="button"
        className={`md-schedule-inline ${item.scheduledAt ? 'is-set' : ''} ${open ? 'is-open' : ''}`}
        aria-expanded={open}
        data-tooltip={item.scheduledAt ? t('排期：{when}', { when: fmtFullTime(item.scheduledAt) }) : undefined}
        onClick={expand}
      >
        <Icon name="calendar" size={13} />
        <span>{fmtWhen(item.scheduledAt)}{platformLabel ? ` · ${platformLabel}` : ''}</span>
      </button>
      {panel}
    </>
  )
}
