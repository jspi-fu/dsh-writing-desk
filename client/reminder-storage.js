const ACK_STORE = 'md.reminder.acked'
const ACK_LIMIT = 120

export function readAcked() {
  try {
    const rows = JSON.parse(globalThis.window?.localStorage.getItem(ACK_STORE) ?? 'null')
    if (Array.isArray(rows)) return new Set(rows.filter(key => typeof key === 'string').slice(-ACK_LIMIT))
  } catch { /* Restricted storage and corrupt values must not suppress reminders. */ }
  return new Set()
}

export function saveAcked(acked) {
  try {
    globalThis.window?.localStorage.setItem(ACK_STORE, JSON.stringify([...acked].slice(-ACK_LIMIT)))
  } catch { /* The in-memory acknowledgement still applies for this session. */ }
}
