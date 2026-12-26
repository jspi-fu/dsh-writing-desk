import React from 'react'
import { setDesk, useDesk } from './desk.js'
import { t } from './i18n.js'
import { produceTargetOptions, startProduce } from './produce.js'
import { Dialog, Icon } from './ui.jsx'

export function ProducePicker() {
  const pending = useDesk(s => s.produce)
  const targets = useDesk(s => s.produceTargets)
  const target = useDesk(s => s.produceTarget)
  const remembered = React.useMemo(() => (targets?.length ? targets : target ? [target] : []), [targets, target])
  const options = produceTargetOptions()
  const optionsKey = options.map(row => `${row.id}:${row.bound ? '1' : '0'}`).join('|')
  const rememberedKey = remembered.join('|')
  const initial = React.useMemo(() => {
    const rememberedIds = remembered.filter(id => options.some(row => row.id === id))
    if (rememberedIds.length) return [...new Set(rememberedIds)]
    const bound = options.filter(row => !row.general && row.bound).map(row => row.id)
    const fallback = options.find(row => !row.general)?.id
    return bound.length ? bound : fallback ? [fallback] : []
  }, [rememberedKey, optionsKey])
  const initialKey = initial.join('|')
  const [picked, setPicked] = React.useState(initial)
  React.useEffect(() => { if (pending) setPicked(initial) }, [pending, initialKey])
  if (!pending) return null
  const close = () => setDesk({ produce: null })
  const toggle = (id) => setPicked(current => {
    const row = options.find(entry => entry.id === id)
    if (row?.general) return current.includes(id) ? [] : [id]
    const next = current.filter(entry => entry !== 'general')
    return next.includes(id) ? next.filter(entry => entry !== id) : [...next, id]
  })
  const start = () => {
    if (!picked.length) return
    setDesk({ produce: null })
    startProduce({ ...pending.input, targets: picked })
  }
  return (
    <Dialog title={t('选择成稿目标')} onClose={close} width={460}>
      <div className="md-form">
        <div className="md-picker">
          {options.map(row => (
            <button type="button" key={row.id} className={`md-picker-row ${picked.includes(row.id) ? 'is-on' : ''}`} aria-pressed={picked.includes(row.id)} onClick={() => toggle(row.id)}>
              <span className="md-picker-text">
                <b>{row.label}</b>
                <em>{row.styleName ? t('文风《{name}》', { name: row.styleName }) : t('默认文风')}</em>
              </span>
              <span className="md-picker-mark">{picked.includes(row.id) ? <Icon name="check" size={12} /> : null}</span>
            </button>
          ))}
        </div>
        <p className="md-muted">{t('选中后打开创作会话，请求会放进输入框，不会自动发送。')}</p>
        <div className="md-form-foot">
          <span className="md-muted">{t('已选 {n} 个平台', { n: picked.length })}</span>
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={close}>{t('取消')}</button>
          <button type="button" className="md-btn is-primary" disabled={!picked.length} onClick={start}>{t('成稿')}</button>
        </div>
      </div>
    </Dialog>
  )
}
