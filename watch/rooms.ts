import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DefaultEventsMap, Server } from 'socket.io'
import type { BrowserToServer, Playback, ServerToBrowser } from '../shared/messages.ts'
import type { Person } from '../shared/person.ts'
import { parseVideo } from './video.ts'

const MAX_PEOPLE = 8
const MAX_NAME = 30
const DAY = 24 * 60 * 60 * 1000

type SocketData = { roomId?: string; person?: Person }
export type RoomServer = Server<BrowserToServer, ServerToBrowser, DefaultEventsMap, SocketData>

const secret = () => randomBytes(12).toString('base64url')

export function addRooms(io: RoomServer, db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, host_key TEXT NOT NULL, last_used INTEGER NOT NULL) STRICT')
  // Added after the first version, so an older database may not have them yet.
  const columns = db.prepare("SELECT name FROM pragma_table_info('rooms')").all().map((column) => column.name)
  for (const [name, type] of [
    ['video', 'TEXT'],
    ['playing', 'INTEGER NOT NULL DEFAULT 0'],
    ['position', 'REAL NOT NULL DEFAULT 0'],
    ['changed_at', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (!columns.includes(name)) db.exec(`ALTER TABLE rooms ADD COLUMN ${name} ${type}`)
  }
  const insert = db.prepare('INSERT INTO rooms (id, host_key, last_used) VALUES (?, ?, ?)')
  const find = db.prepare('SELECT host_key FROM rooms WHERE id = ?')
  const findVideo = db.prepare('SELECT video, playing, position, changed_at FROM rooms WHERE id = ?')
  const saveVideo = db.prepare('UPDATE rooms SET video = ?, playing = 0, position = 0 WHERE id = ?')
  const savePlayback = db.prepare('UPDATE rooms SET playing = ?, position = ?, changed_at = ? WHERE id = ?')
  const touch = db.prepare('UPDATE rooms SET last_used = ? WHERE id = ?')
  const expire = db.prepare('DELETE FROM rooms WHERE last_used < ?')

  const peopleIn = (roomId: string) =>
    [...(io.sockets.adapter.rooms.get(roomId) ?? [])].map((id) => io.sockets.sockets.get(id)!.data.person!)

  const changeHostKey = db.prepare('UPDATE rooms SET host_key = ? WHERE id = ?')
  const changeId = db.prepare('UPDATE rooms SET id = ? WHERE id = ?')

  /** Finds a person by the id the browser sent, but only in the given room. */
  function socketIn(roomId: string, personId: string) {
    const found = io.sockets.sockets.get(personId)
    return found?.data.roomId === roomId ? found : undefined
  }

  /** Makes one person the only host. The old host's key stops working. */
  function setHost(roomId: string, personId: string) {
    const target = socketIn(roomId, personId)
    if (!target) return
    const key = secret()
    changeHostKey.run(key, roomId)
    for (const person of peopleIn(roomId)) person.isHost = person.id === personId
    target.emit('hostKey', key)
    io.to(roomId).emit('people', peopleIn(roomId))
    // The old host's last click may have been refused, so put everyone back in step.
    io.to(roomId).emit('video', videoIn(roomId))
  }

  function videoIn(roomId: string): Playback | null {
    const row = findVideo.get(roomId) as { video: string | null; playing: number; position: number; changed_at: number } | undefined
    if (!row?.video) return null
    const played = row.playing ? (Date.now() - row.changed_at) / 1000 : 0
    return { link: row.video, playing: Boolean(row.playing), position: row.position + played }
  }

  io.on('connection', (socket) => {
    // Anyone can send anything here, so check every value before using it.
    socket.on('createRoom', (reply) => {
      if (typeof reply !== 'function') return
      expire.run(Date.now() - DAY)
      const room = { roomId: secret(), hostKey: secret() }
      insert.run(room.roomId, room.hostKey, Date.now())
      reply(room)
    })

    socket.on('joinRoom', (request, reply) => {
      if (typeof reply !== 'function') return
      const { roomId, name, hostKey } = request ?? {}
      if (typeof roomId !== 'string' || typeof name !== 'string') return reply({ error: 'That request was not valid.' })
      if (socket.data.roomId) {
        return reply(socket.data.roomId === roomId ? {} : { error: 'You are already in another room.' })
      }
      const cleanName = name.trim()
      if (!cleanName || cleanName.length > MAX_NAME) return reply({ error: `Enter a name of up to ${MAX_NAME} letters.` })

      expire.run(Date.now() - DAY)
      const room = find.get(roomId)
      if (!room) return reply({ error: 'This room has ended or the link is wrong. Ask for a new link.' })
      if (peopleIn(roomId).length >= MAX_PEOPLE) return reply({ error: `This room is full (${MAX_PEOPLE} people).` })

      touch.run(Date.now(), roomId)
      socket.data.roomId = roomId
      socket.data.person = { id: socket.id, name: cleanName, isHost: hostKey === room.host_key }
      socket.join(roomId)
      reply({})
      io.to(roomId).emit('people', peopleIn(roomId))
      socket.emit('video', videoIn(roomId))
    })

    socket.on('setVideo', (link, reply) => {
      if (typeof reply !== 'function') return
      const { roomId, person } = socket.data
      if (!roomId || !person?.isHost) return reply({ error: 'Only the host can pick the video.' })
      if (typeof link !== 'string' || !parseVideo(link)) {
        return reply({ error: 'Use a YouTube video link, or a link ending in .mp4 or .webm.' })
      }
      saveVideo.run(link, roomId)
      reply({})
      io.to(roomId).emit('video', videoIn(roomId))
    })

    socket.on('setPlayback', (state) => {
      const { roomId, person } = socket.data
      const { playing, position } = state ?? {}
      if (!roomId || !person?.isHost || !videoIn(roomId)) return
      if (typeof playing !== 'boolean' || !Number.isFinite(position) || position < 0) return
      savePlayback.run(playing ? 1 : 0, position, Date.now(), roomId)
      // Not back to the host: an old echo could undo their next click.
      socket.to(roomId).emit('video', videoIn(roomId))
    })

    socket.on('makeHost', (personId) => {
      const { roomId, person } = socket.data
      if (roomId && person?.isHost) setHost(roomId, personId)
    })

    socket.on('takeOver', () => {
      const { roomId } = socket.data
      if (roomId && !peopleIn(roomId).some((person) => person.isHost)) setHost(roomId, socket.id)
    })

    socket.on('removePerson', (personId) => {
      const { roomId, person } = socket.data
      if (!roomId || !person?.isHost || personId === socket.id) return
      const target = socketIn(roomId, personId)
      if (!target) return
      target.leave(roomId)
      target.data = {}
      target.emit('removed')

      // Without accounts, only a new link keeps a removed person out.
      const newId = secret()
      changeId.run(newId, roomId)
      for (const { id } of peopleIn(roomId)) {
        const other = io.sockets.sockets.get(id)!
        other.leave(roomId)
        other.join(newId)
        other.data.roomId = newId
      }
      io.to(newId).emit('roomMoved', newId)
      io.to(newId).emit('people', peopleIn(newId))
    })

    socket.on('disconnect', () => {
      const { roomId } = socket.data
      if (!roomId) return
      const people = peopleIn(roomId)
      io.to(roomId).emit('people', people)
      // Don't let the film run on in an empty room.
      const video = people.length === 0 && videoIn(roomId)
      if (video) savePlayback.run(0, video.position, Date.now(), roomId)
    })
  })
}
