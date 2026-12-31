import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { Server } from 'socket.io'
import { createServer as createVite } from 'vite'
import { addRooms } from '../watch/rooms.ts'

// shortcut: serves the page in development mode, on this computer only; add a production mode when we pick a host.
const http = createServer()
const vite = await createVite({ server: { middlewareMode: true, ws: { server: http } } })
http.on('request', vite.middlewares)

// Notice a lost connection within 20 seconds, so it doesn't hold a seat for long.
const io = new Server(http, { pingInterval: 10_000, pingTimeout: 10_000 })
addRooms(io, new DatabaseSync('together.db'))

http.listen(5173, 'localhost', () => console.log('Together is running at http://localhost:5173'))
