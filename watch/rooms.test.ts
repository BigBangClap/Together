import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { Server } from 'socket.io'
import { io as connect, type Socket } from 'socket.io-client'
import type { BrowserToServer, Playback, QueueItem, ServerToBrowser } from '../shared/messages.ts'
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

/** A room with a host (Ana) and a guest (Ben), and the last people list each has heard. */
async function hostAndGuest() {
  const [host, guest] = [browser(), browser()]
  const { roomId, hostKey } = await host.emitWithAck('createRoom')
  const both = Promise.all([untilPeople(host, 2), untilPeople(guest, 2)])
  await host.emitWithAck('joinRoom', { roomId, name: 'Ana', hostKey })
  await guest.emitWithAck('joinRoom', { roomId, name: 'Ben' })
  await both
  return { host, guest, roomId, hostKey }
}
const untilHost = (b: Socket<ServerToBrowser, BrowserToServer>, name: string) =>
  new Promise<void>((done) => b.on('people', (people) => people.filter((p) => p.isHost).map((p) => p.name).join() === name && done()))
const film = 'https://example.com/film.mp4'

test('the host can hand over, and the old key stops working', async () => {
  const { host, guest, roomId, hostKey } = await hostAndGuest()
  guest.emit('makeHost', guest.id!)
  guest.emit('takeOver')
  assert.ok((await guest.emitWithAck('setVideo', film)).error, 'a guest cannot make themselves host')

  const newKey = new Promise<string>((done) => guest.once('hostKey', done))
  const changed = untilHost(host, 'Ben')
  host.emit('makeHost', guest.id!)
  await changed
  assert.ok((await host.emitWithAck('setVideo', film)).error)
  assert.deepEqual(await guest.emitWithAck('setVideo', film), {})

  const [oldHost, newHost] = [browser(), browser()]
  const seen = untilPeople(newHost, 4)
  await oldHost.emitWithAck('joinRoom', { roomId, name: 'Old key', hostKey })
  await newHost.emitWithAck('joinRoom', { roomId, name: 'New key', hostKey: await newKey })
  assert.deepEqual((await seen).filter((p) => p.isHost).map((p) => p.name), ['Ben', 'New key'])
})

test('someone can take over only after the host has left', async () => {
  const { host, guest } = await hostAndGuest()
  const alone = untilPeople(guest, 1)
  host.close()
  await alone
  const became = untilHost(guest, 'Ben')
  guest.emit('takeOver')
  await became
  assert.deepEqual(await guest.emitWithAck('setVideo', film), {})
})

test('a removed person is out for good, and everyone else stays', async () => {
  const { host, guest, roomId, hostKey } = await hostAndGuest()
  const third = browser()
  const three = untilPeople(host, 3)
  await third.emitWithAck('joinRoom', { roomId, name: 'Cy' })
  await three
  await host.emitWithAck('setVideo', film)

  guest.emit('removePerson', host.id!)
  host.emit('removePerson', host.id!)
  let leaked = false
  guest.on('roomMoved', () => (leaked = true))
  const removed = new Promise<void>((done) => guest.once('removed', done))
  const moved = new Promise<string>((done) => third.once('roomMoved', done))
  const left = untilPeople(third, 2)
  host.emit('removePerson', guest.id!)
  await removed
  assert.deepEqual((await left).map((p) => p.name), ['Ana', 'Cy'])
  assert.match((await guest.emitWithAck('joinRoom', { roomId, name: 'Ben' })).error!, /link is wrong/)
  assert.equal(leaked, false)

  // The host still controls the moved room, its key still works, and the film is still there.
  const newId = await moved
  const paused = nextVideo(third)
  host.emit('setPlayback', { playing: false, position: 5 })
  assert.equal((await paused)?.position, 5)
  const back = browser()
  const video = nextVideo(back)
  const hosts = untilPeople(back, 3)
  await back.emitWithAck('joinRoom', { roomId: newId, name: 'Ana again', hostKey })
  assert.equal((await video)?.link, film)
  assert.equal((await hosts).filter((p) => p.isHost).length, 2)
})

const untilQueue = (b: Socket<ServerToBrowser, BrowserToServer>, titles: string) =>
  new Promise<QueueItem[]>((done) => b.on('queue', (queue) => queue.map((item) => item.title).join() === titles && done(queue)))

test('anyone can add to the queue, only the host can use it, and the next video follows', async () => {
  const { host, guest } = await hostAndGuest()
  const link = (name: string) => `https://example.com/${name}.mp4`
  assert.ok((await guest.emitWithAck('addToQueue', 'https://example.com/')).error)
  assert.ok((await browser().emitWithAck('addToQueue', film)).error, 'not in a room')
  const all = untilQueue(guest, 'a b.mp4,b.mp4,c.mp4')
  await guest.emitWithAck('addToQueue', link('a%20b'))
  await host.emitWithAck('addToQueue', link('b'))
  await guest.emitWithAck('addToQueue', link('c'))
  const [first, second] = await all
  assert.deepEqual([first.addedBy, second.addedBy], ['Ben', 'Ana'])

  // None of these may change anything.
  guest.emit('playFromQueue', first.id)
  guest.emit('removeFromQueue', first.id)
  guest.emit('videoEnded', film)
  for (const bad of [null, {}, 'x', 1.5, 999999]) {
    ;(host as unknown as Socket).emit('playFromQueue', bad)
    ;(host as unknown as Socket).emit('removeFromQueue', bad)
  }
  await host.emitWithAck('setVideo', film)

  const afterRemove = untilQueue(guest, 'a b.mp4,c.mp4')
  host.emit('removeFromQueue', second.id)
  await afterRemove

  const next = nextVideo(guest)
  host.emit('videoEnded', film)
  host.emit('videoEnded', film) // a second tab saying the same must not skip one
  assert.deepEqual(await next, { link: link('a%20b'), playing: false, position: 0, autoplay: true })
  const empty = untilQueue(guest, '')
  const last = nextVideo(guest)
  await host.emitWithAck('addToQueue', 'bad')
  host.emit('playFromQueue', first.id + 2)
  assert.equal((await last)?.link, link('c'))
  await empty
})

test('only the host can start a countdown, and everyone in the room gets it', async () => {
  const [{ host, guest }, other] = [await hostAndGuest(), await hostAndGuest()]
  const heard: string[] = []
  guest.on('countdown', () => heard.push('guest'))
  host.on('countdown', () => heard.push('host'))
  other.guest.on('countdown', () => heard.push('other room'))
  guest.emit('startCountdown')
  await guest.emitWithAck('addToQueue', 'bad')
  assert.deepEqual(heard, [])
  const both = Promise.all([host, guest].map((b) => new Promise<void>((done) => b.once('countdown', done))))
  host.emit('startCountdown')
  await both
  await other.guest.emitWithAck('addToQueue', 'bad')
  assert.deepEqual(heard.sort(), ['guest', 'host'])
})

test('the queue moves with the room and goes when the room ends', async () => {
  const { host, guest } = await hostAndGuest()
  await host.emitWithAck('addToQueue', film)
  const moved = new Promise<string>((done) => host.once('roomMoved', done))
  host.emit('removePerson', guest.id!)
  const roomId = await moved
  const late = browser()
  const queue = untilQueue(late, 'film.mp4')
  await late.emitWithAck('joinRoom', { roomId, name: 'Cy' })
  await queue
  db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId)
  assert.equal(db.prepare('SELECT count(*) AS n FROM queue WHERE room_id = ?').get(roomId)!.n, 0)
  assert.match((await host.emitWithAck('addToQueue', film)).error!, /ended/)
})

test('nobody can touch people in another room', async () => {
  const [one, two] = [await hostAndGuest(), await hostAndGuest()]
  let removed = false
  two.guest.on('removed', () => (removed = true))
  one.host.emit('removePerson', two.guest.id!)
  one.host.emit('makeHost', two.guest.id!)
  for (const bad of [null, {}, 5]) {
    ;(one.host as unknown as Socket).emit('removePerson', bad)
    ;(one.host as unknown as Socket).emit('makeHost', bad)
  }
  assert.deepEqual(await one.host.emitWithAck('setVideo', film), {})
  assert.ok((await two.guest.emitWithAck('setVideo', film)).error)
  assert.equal(removed, false)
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
