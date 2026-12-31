import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PeopleArea } from '../people/PeopleArea'
import { MovieArea } from '../watch/MovieArea'
import './theme.css'
import './room.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main className="room">
      <MovieArea />
      <PeopleArea />
    </main>
  </StrictMode>,
)
