import { useEffect, useState, type SubmitEvent } from 'react'
import { PeopleArea } from '../people/PeopleArea.tsx'
import type { Playback, QueueItem } from '../shared/messages.ts'
import type { Person } from '../shared/person.ts'
import { socket } from '../shared/socket.ts'
import { InviteBar } from './InviteBar.tsx'
import { MovieArea, type RoomVideo } from './MovieArea.tsx'

export function Room({ roomId: firstRoomId }: { roomId: string }) {
  const [roomId, setRoomId] = useState(firstRoomId)
  const [name, setName] = useState(localStorage.getItem('name') ?? '')
  const [status, setStatus] = useState<'out' | 'joining' | 'in' | 'removed'>('out')
  const [online, setOnline] = useState(true)
  const [error, setError] = useState('')
  const [people, setPeople] = useState<Person[]>([])
  const [video, setVideo] = useState<RoomVideo | null>(null)
  const [queue, setQueue] = useState<QueueItem[]>([])

  function join() {
    const hostKey = localStorage.getItem(`host:${roomId}`) ?? undefined
    socket.emit('joinRoom', { roomId, name, hostKey }, (result) => {
      setStatus(result.error ? 'out' : 'in')
      setError(result.error ?? '')
    })
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()
    localStorage.setItem('name', name)
    setStatus('joining')
    join()
  }

  useEffect(() => {
    const showVideo = (next: Playback | null) => setVideo(next && { ...next, at: performance.now() })
    socket.on('people', setPeople)
    socket.on('video', showVideo)
    socket.on('queue', setQueue)
    return () => {
      socket.off('people', setPeople)
      socket.off('video', showVideo)
      socket.off('queue', setQueue)
    }
  }, [])

  useEffect(() => {
    const keepKey = (key: string) => localStorage.setItem(`host:${roomId}`, key)
    const move = (newId: string) => {
      const key = localStorage.getItem(`host:${roomId}`)
      if (key) localStorage.setItem(`host:${newId}`, key)
      localStorage.removeItem(`host:${roomId}`)
      history.replaceState(null, '', `/room/${newId}`)
      setRoomId(newId)
    }
    const removed = () => setStatus('removed')
    socket.on('hostKey', keepKey)
    socket.on('roomMoved', move)
    socket.on('removed', removed)
    return () => {
      socket.off('hostKey', keepKey)
      socket.off('roomMoved', move)
      socket.off('removed', removed)
    }
  }, [roomId])

  // The server forgets us when the connection drops, so join again when it comes back.
  useEffect(() => {
    if (status !== 'in') return
    const back = () => {
      setOnline(true)
      join()
    }
    const lost = () => setOnline(false)
    socket.on('connect', back)
    socket.on('disconnect', lost)
    return () => {
      socket.off('connect', back)
      socket.off('disconnect', lost)
    }
  }, [status, roomId])

  if (status === 'removed') {
    return (
      <main className="card">
        <h1>You left the room</h1>
        <p role="alert">The host removed you from this room.</p>
        <a href="/">Start a new room</a>
      </main>
    )
  }

  if (status !== 'in') {
    return (
      <main className="card">
        <h1>Join the room</h1>
        <form onSubmit={submit}>
          <label htmlFor="name">Your name</label>
          <input id="name" name="name" autoComplete="nickname" required maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
          <button disabled={status === 'joining'}>{status === 'joining' ? 'Joining…' : 'Join'}</button>
        </form>
        <p role="alert">{error}</p>
        {error && <a href="/">Start a new room</a>}
      </main>
    )
  }

  const isHost = people.some((person) => person.id === socket.id && person.isHost)
  return (
    <main className="room">
      <InviteBar key={roomId} online={online} />
      <MovieArea video={video} queue={queue} isHost={isHost} hostHere={people.some((person) => person.isHost)} />
      <PeopleArea people={people} isHost={isHost} />
    </main>
  )
}
