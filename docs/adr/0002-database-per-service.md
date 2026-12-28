# Each service owns its database

Each of the three services (User Management, Gym Management, Session Reservation) owns a separate SQLite database; there is no shared database.

Considered Options:

- A single shared database (rejected: would couple the bounded contexts).

Consequences:

- Each service is independently deployable.
- Cross-service data is exchanged only through integration events (see [ADR-0001](./0001-event-only-integration.md)).
