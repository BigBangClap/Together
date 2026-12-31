import { useState } from 'react'

export function InviteBar({ online }: { online: boolean }) {
  const [message, setMessage] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href)
      setMessage('Copied')
    } catch {
      setMessage('Could not copy. Select the link and copy it yourself.')
    }
  }

  return (
    <header>
      <label htmlFor="invite">Invite link</label>
      <input id="invite" readOnly value={location.href} onFocus={(e) => e.target.select()} />
      <button onClick={copy}>Copy link</button>
      <span role="status">{online ? message : 'Connection lost. Reconnecting…'}</span>
    </header>
  )
}
