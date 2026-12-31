import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DefaultEventsMap, Server } from 'socket.io'
import type { BrowserToServer, Playback, QueueItem, ServerToBrowser } from '../shared/messages.ts'
import type { Person } from '../shared/person.ts'
import { videoTitle } from './title.ts'
import { parseVideo } from './video.ts'

const MAX_PEOPLE = 8
const MAX_NAME = 30
const MAX_QUEUE = 50
const BAD_LINK = 'Use a YouTube video link, or a link ending in .mp4 or .webm.'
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
  // The queue follows its room when the room's id changes, and goes when the room ends.
  db.exec(`CREATE TABLE IF NOT EXISTS queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT NOT NULL REFERENCES rooms (id) ON UPDATE CASCADE ON DELETE CASCADE,
    link TEXT NOT NULL,
    title TEXT NOT NULL,
    added_by TEXT NOT NULL
  ) STRICT`)
  const findQueue = db.prepare('SELECT id, link, title, added_by AS addedBy FROM queue WHERE room_id = ? ORDER BY id')
  const queueUp = db.prepare('INSERT INTO queue (room_id, link, title, added_by) VALUES (?, ?, ?, ?)')
  const unqueue = db.prepare('DELETE FROM queue WHERE id = ? AND room_id = ?')
  const queueIn = (roomId: string) => findQueue.all(roomId) as unknown as QueueItem[]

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

  function playQueued(roomId: string, item: QueueItem) {
    unqueue.run(item.id, roomId)
    saveVideo.run(item.link, roomId)
    io.to(roomId).emit('video', { link: item.link, playing: false, position: 0, autoplay: true })
    io.to(roomId).emit('queue', queueIn(roomId))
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
      socket.emit('queue', queueIn(roomId))
    })

    socket.on('setVideo', (link, reply) => {
      if (typeof reply !== 'function') return
      const { roomId, person } = socket.data
      if (!roomId || !person?.isHost) return reply({ error: 'Only the host can pick the video.' })
      if (typeof link !== 'string' || !parseVideo(link)) {
        return reply({ error: BAD_LINK })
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

    socket.on('videoEnded', (link) => {
      const { roomId, person } = socket.data
      if (!roomId || !person?.isHost || videoIn(roomId)?.link !== link) return
      const [next] = queueIn(roomId)
      if (next) playQueued(roomId, next)
    })

    socket.on('addToQueue', async (link, reply) => {
      if (typeof reply !== 'function') return
      const video = typeof link === 'string' && parseVideo(link)
      if (!video) return reply({ error: BAD_LINK })
      if (!socket.data.roomId) return reply({ error: 'Join the room first.' })
      const title = await videoTitle(video)

      // The person may have left, or the room may have moved or ended, while we looked up the title.
      const { roomId, person } = socket.data
      if (!roomId || !person || !find.get(roomId)) return reply({ error: 'This room has ended.' })
      if (queueIn(roomId).length >= MAX_QUEUE) return reply({ error: `The queue is full (${MAX_QUEUE} videos).` })
      queueUp.run(roomId, link, title, person.name)
      reply({})
      io.to(roomId).emit('queue', queueIn(roomId))
    })

    socket.on('playFromQueue', (itemId) => {
      const { roomId, person } = socket.data
      if (!roomId || !person?.isHost) return
      const item = queueIn(roomId).find(({ id }) => id === itemId)
      if (item) playQueued(roomId, item)
    })

    socket.on('removeFromQueue', (itemId) => {
      const { roomId, person } = socket.data
      if (!roomId || !person?.isHost || !Number.isSafeInteger(itemId)) return
      unqueue.run(itemId, roomId)
      io.to(roomId).emit('queue', queueIn(roomId))
    })

    socket.on('startCountdown', () => {
      const { roomId, person } = socket.data
      if (roomId && person?.isHost) io.to(roomId).emit('countdown')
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
