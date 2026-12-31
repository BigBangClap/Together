import type { Person } from '../shared/person.ts'
import { HostButtons } from '../watch/HostButtons.tsx'

export function PeopleArea({ people, isHost }: { people: Person[]; isHost: boolean }) {
  return (
    <section aria-labelledby="people-title">
      <h2 id="people-title">People</h2>
      <ul>
        {people.map((person) => (
          <li key={person.id}>
            {person.name}
            {person.isHost && ' (host)'}
            {isHost && !person.isHost && <HostButtons person={person} />}
          </li>
        ))}
      </ul>
    </section>
  )
}
