import type { Person } from '../shared/person.ts'

export function PeopleArea({ people }: { people: Person[] }) {
  return (
    <section aria-labelledby="people-title">
      <h2 id="people-title">People</h2>
      <ul>
        {people.map((person) => (
          <li key={person.id}>
            {person.name}
            {person.isHost && ' (host)'}
          </li>
        ))}
      </ul>
    </section>
  )
}
