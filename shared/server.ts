import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { Server } from 'socket.io'
import { addRooms } from '../watch/rooms.ts'

// `npm run dev` is for building on your own computer. `npm start` serves the built page to everyone.
const online = process.argv.includes('--online')
const http = createServer()

if (online) {
  const { default: sirv } = await import('sirv')
  // `single` sends the page for /room/... links too.
  http.on('request', sirv('dist', { single: true }))
} else {
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({ server: { middlewareMode: true, ws: { server: http } } })
  http.on('request', vite.middlewares)
}

// Notice a lost connection within 20 seconds, so it doesn't hold a seat for long.
// Our messages are tiny, so refuse big ones.
const io = new Server(http, { pingInterval: 10_000, pingTimeout: 10_000, maxHttpBufferSize: 10_000 })
addRooms(io, new DatabaseSync('together.db'))

const port = Number(process.env.PORT ?? 5173)
http.listen(port, online ? '0.0.0.0' : 'localhost', () => console.log(`Together is running at http://localhost:${port}`))
