import { io, type Socket } from 'socket.io-client'
import type { BrowserToServer, ServerToBrowser } from './messages.ts'

export const socket: Socket<ServerToBrowser, BrowserToServer> = io()
