import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DefaultEventsMap, Server } from 'socket.io'
import type { BrowserToServer, ServerToBrowser } from '../shared/messages.ts'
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
  // Databases made before the video player don't have this column yet.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('rooms') WHERE name = 'video'").get()) {
    db.exec('ALTER TABLE rooms ADD COLUMN video TEXT')
  }
  const insert = db.prepare('INSERT INTO rooms (id, host_key, last_used) VALUES (?, ?, ?)')
  const find = db.prepare('SELECT host_key, video FROM rooms WHERE id = ?')
  const saveVideo = db.prepare('UPDATE rooms SET video = ? WHERE id = ?')
  const touch = db.prepare('UPDATE rooms SET last_used = ? WHERE id = ?')
  const expire = db.prepare('DELETE FROM rooms WHERE last_used < ?')

  const peopleIn = (roomId: string) =>
    [...(io.sockets.adapter.rooms.get(roomId) ?? [])].map((id) => io.sockets.sockets.get(id)!.data.person!)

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
      socket.emit('video', room.video as string | null)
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
      io.to(roomId).emit('video', link)
    })

    socket.on('disconnect', () => {
      const { roomId } = socket.data
      if (roomId) io.to(roomId).emit('people', peopleIn(roomId))
    })
  })
}
