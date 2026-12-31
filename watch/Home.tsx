import { useState } from 'react'
import { socket } from '../shared/socket.ts'

export function Home() {
  const [starting, setStarting] = useState(false)

  function startRoom() {
    setStarting(true)
    socket.emit('createRoom', ({ roomId, hostKey }) => {
      localStorage.setItem(`host:${roomId}`, hostKey)
      location.assign(`/room/${roomId}`)
    })
  }

  return (
    <main className="card">
      <h1>Together</h1>
      <p>Watch a video with up to 8 friends.</p>
      <button onClick={startRoom} disabled={starting}>
        {starting ? 'Starting…' : 'Start a room'}
      </button>
    </main>
  )
}
