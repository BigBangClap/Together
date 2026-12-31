import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { Server } from 'socket.io'
import { io as connect, type Socket } from 'socket.io-client'
import type { BrowserToServer, Playback, ServerToBrowser } from '../shared/messages.ts'
import type { Person } from '../shared/person.ts'
import { addRooms } from './rooms.ts'

const http = createServer()
const io = new Server(http)
const db = new DatabaseSync(':memory:')
addRooms(io, db)
await new Promise<void>((done) => http.listen(0, done))
const url = `http://localhost:${(http.address() as AddressInfo).port}`

const browsers: Socket<ServerToBrowser, BrowserToServer>[] = []
function browser() {
  const socket: Socket<ServerToBrowser, BrowserToServer> = connect(url, { forceNew: true })
  browsers.push(socket)
  return socket
}
after(() => {
  browsers.forEach((b) => b.close())
  io.close()
})

const untilPeople = (b: Socket<ServerToBrowser, BrowserToServer>, count: number) =>
  new Promise<Person[]>((done) => b.on('people', (people) => people.length === count && done(people)))

const nextVideo = (b: Socket<ServerToBrowser, BrowserToServer>) => new Promise<Playback | null>((done) => b.once('video', done))

test('only the person with the host key is host, and leaving updates the list', async () => {
  const [host, guest] = [browser(), browser()]
  const { roomId, hostKey } = await host.emitWithAck('createRoom')
  assert.deepEqual(await host.emitWithAck('joinRoom', { roomId, name: ' Ana ', hostKey }), {})

  const bothSeen = untilPeople(host, 2)
  const arrived = untilPeople(guest, 2)
  assert.deepEqual(await guest.emitWithAck('joinRoom', { roomId, name: 'Ben', hostKey: 'guess' }), {})
  assert.deepEqual((await arrived).map((p) => [p.name, p.isHost]), [['Ana', true], ['Ben', false]])

  await bothSeen
  const left = untilPeople(host, 1)
  guest.close()
  assert.deepEqual((await left).map((p) => p.name), ['Ana'])
})

test('a ninth person is refused, and a free seat can be taken', async () => {
  const { roomId } = await browser().emitWithAck('createRoom')
  const eight = Array.from({ length: 8 }, browser)
  const full = untilPeople(eight[0], 8)
  for (const b of eight) assert.deepEqual(await b.emitWithAck('joinRoom', { roomId, name: 'Friend' }), {})
  const ninth = browser()
  assert.match((await ninth.emitWithAck('joinRoom', { roomId, name: 'Late' })).error!, /full/)

  await full
  const left = untilPeople(eight[0], 7)
  eight[7].close()
  await left
  assert.deepEqual(await ninth.emitWithAck('joinRoom', { roomId, name: 'Late' }), {})
})

test('a room ends after a day without anyone joining', async () => {
  const b = browser()
  const { roomId } = await b.emitWithAck('createRoom')
  db.prepare('UPDATE rooms SET last_used = ? WHERE id = ?').run(Date.now() - 25 * 60 * 60 * 1000, roomId)
  assert.match((await b.emitWithAck('joinRoom', { roomId, name: 'Ana' })).error!, /ended/)
})

test('only the host picks the video, and people who join later get it', async () => {
  const [host, guest, late] = [browser(), browser(), browser()]
  const { roomId, hostKey } = await host.emitWithAck('createRoom')
  const film = 'https://example.com/film.mp4'
  assert.ok((await host.emitWithAck('setVideo', film)).error, 'not in a room yet')

  const empty = [nextVideo(host), nextVideo(guest)]
  await host.emitWithAck('joinRoom', { roomId, name: 'Ana', hostKey })
  await guest.emitWithAck('joinRoom', { roomId, name: 'Ben' })
  assert.deepEqual(await Promise.all(empty), [null, null])

  assert.match((await guest.emitWithAck('setVideo', film)).error!, /host/)
  assert.ok((await host.emitWithAck('setVideo', 'https://example.com/')).error)
  assert.ok((await (host as unknown as Socket).emitWithAck('setVideo', { bad: true })).error)

  const shown = nextVideo(guest)
  assert.deepEqual(await host.emitWithAck('setVideo', film), {})
  assert.deepEqual(await shown, { link: film, playing: false, position: 0 })

  const lateVideo = nextVideo(late)
  await late.emitWithAck('joinRoom', { roomId, name: 'Cy' })
  assert.equal((await lateVideo)?.link, film)
})

test('only the host can play, pause and skip, and the server keeps the time', async () => {
  const [host, guest, late] = [browser(), browser(), browser()]
  const { roomId, hostKey } = await host.emitWithAck('createRoom')
  await host.emitWithAck('joinRoom', { roomId, name: 'Ana', hostKey })
  await guest.emitWithAck('joinRoom', { roomId, name: 'Ben' })
  const picked = new Promise<void>((done) => guest.on('video', (video) => video && done()))
  await host.emitWithAck('setVideo', 'https://example.com/film.mp4')
  await picked

  const heard: Playback[] = []
  guest.on('video', (video) => video && heard.push(video))
  guest.emit('setPlayback', { playing: true, position: 99 })
  const raw = host as unknown as Socket
  for (const bad of [undefined, null, {}, { playing: 1, position: 5 }, { playing: true, position: -1 }, { playing: true, position: '5' }, { playing: true, position: NaN }]) {
    raw.emit('setPlayback', bad)
  }
  const started = nextVideo(guest)
  host.emit('setPlayback', { playing: true, position: 60 })
  await started
  assert.deepEqual(heard.map((v) => [v.playing, Math.round(v.position)]), [[true, 60]])

  await new Promise((done) => setTimeout(done, 300))
  const lateVideo = nextVideo(late)
  await late.emitWithAck('joinRoom', { roomId, name: 'Cy' })
  const { position } = (await lateVideo)!
  assert.ok(position >= 60.29 && position < 62, `late joiner got ${position}`)
})

test('the film pauses when the last person leaves', async () => {
  const [host, watcher] = [browser(), browser()]
  const { roomId, hostKey } = await host.emitWithAck('createRoom')
  await host.emitWithAck('joinRoom', { roomId, name: 'Ana', hostKey })
  await host.emitWithAck('setVideo', 'https://example.com/film.mp4')
  host.emit('setPlayback', { playing: true, position: 60 })
  await host.emitWithAck('setVideo', '') // refused, but proves the message before it arrived
  host.close()
  await new Promise((done) => setTimeout(done, 100))
  const video = nextVideo(watcher)
  await watcher.emitWithAck('joinRoom', { roomId, name: 'Ben' })
  const { playing, position } = (await video)!
  assert.equal(playing, false)
  assert.ok(position >= 60 && position < 62)
})

test('rooms made before the video player still open', () => {
  const old = new DatabaseSync(':memory:')
  old.exec('CREATE TABLE rooms (id TEXT PRIMARY KEY, host_key TEXT NOT NULL, last_used INTEGER NOT NULL) STRICT')
  old.exec("INSERT INTO rooms VALUES ('a', 'k', 1)")
  const server = new Server()
  addRooms(server, old)
  addRooms(server, old)
  assert.equal(old.prepare('SELECT video FROM rooms').get()!.video, null)
})

test('bad messages are refused and do not stop the server', async () => {
  const b = browser()
  const { roomId } = await b.emitWithAck('createRoom')
  const raw = b as unknown as Socket
  raw.emit('createRoom')
  raw.emit('joinRoom')
  raw.emit('joinRoom', null, 'not a function')
  for (const bad of [null, 5, {}, { roomId: {}, name: 'Ana' }, { roomId, name: '   ' }, { roomId, name: 'x'.repeat(31) }]) {
    assert.ok((await raw.emitWithAck('joinRoom', bad)).error)
  }
  assert.deepEqual(await b.emitWithAck('joinRoom', { roomId, name: 'Ana' }), {})
})
