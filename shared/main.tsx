import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Home } from '../watch/Home.tsx'
import { Room } from '../watch/Room.tsx'
import './theme.css'
import './room.css'

const roomId = location.pathname.match(/^\/room\/([\w-]+)$/)?.[1]

createRoot(document.getElementById('root')!).render(
  <StrictMode>{roomId ? <Room roomId={roomId} /> : <Home />}</StrictMode>,
)
