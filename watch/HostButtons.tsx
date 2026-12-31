import { useState } from 'react'
import type { Person } from '../shared/person.ts'
import { socket } from '../shared/socket.ts'

/** What the host can do to another person. Show it only to the host; the server checks too. */
export function HostButtons({ person }: { person: Person }) {
  const [asking, setAsking] = useState(false)

  if (asking) {
    return (
      <div className="host-buttons" role="group" aria-label={`Remove ${person.name}?`}>
        <p>Remove {person.name}? The invite link will change, so send the new one to anyone still to come.</p>
        <button autoFocus className="quiet" onClick={() => setAsking(false)}>
          Cancel
        </button>
        <button onClick={() => socket.emit('removePerson', person.id)}>Remove</button>
      </div>
    )
  }
  return (
    <div className="host-buttons">
      <button className="quiet" aria-label={`Make ${person.name} host`} onClick={() => socket.emit('makeHost', person.id)}>
        Make host
      </button>
      <button className="quiet" aria-label={`Remove ${person.name}`} onClick={() => setAsking(true)}>
        Remove
      </button>
    </div>
  )
}
