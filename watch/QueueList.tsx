import type { QueueItem } from '../shared/messages.ts'
import { socket } from '../shared/socket.ts'

export function QueueList({ queue, isHost }: { queue: QueueItem[]; isHost: boolean }) {
  if (queue.length === 0) return null
  return (
    <div className="queue">
      <h2>Up next</h2>
      <ol>
        {queue.map((item) => (
          <li key={item.id}>
            <span className="title" title={item.title}>
              {item.title}
            </span>
            <span>added by {item.addedBy}</span>
            {isHost && (
              <>
                <button className="quiet" aria-label={`Play ${item.title}`} onClick={() => socket.emit('playFromQueue', item.id)}>
                  Play
                </button>
                <button className="quiet" aria-label={`Remove ${item.title}`} onClick={() => socket.emit('removeFromQueue', item.id)}>
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
