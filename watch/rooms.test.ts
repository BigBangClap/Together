import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { Server } from 'socket.io'
import { io as connect, type Socket } from 'socket.io-client'
import type { BrowserToServer, ServerToBrowser } from '../shared/messages.ts'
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
