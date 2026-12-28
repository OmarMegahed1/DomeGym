# Microservices communicate only via integration events

Services never call each other over HTTP; cross-service data flows through RabbitMQ integration events (delivered via the transactional outbox pattern). The frontend orchestrates cross-service workflows by calling each service API directly.

Considered Options:

- Synchronous HTTP between services (rejected: would couple the bounded contexts and defeat the async, event-driven design).
- Shared database (rejected: each bounded context owns its data store; see [ADR-0002](./0002-database-per-service.md)).

Consequences:

- Data created in one service appears in another only after the corresponding integration event is published and consumed (eventual consistency).
- Consumers must tolerate eventual consistency (e.g., the UI waits for event propagation before relying on another service's data).
