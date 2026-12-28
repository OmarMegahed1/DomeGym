## Problem Statement

The Dome-Gym platform currently exposes its three microservices only through `.http` request files and a manually maintained set of Rest Client variables in the editor settings. A user who wants to exercise the platform must register, copy a token and user id into settings, create profiles, then create a Subscription, Gym, Rooms, Session, and Reservation in a strict order by hand — and must know which service to call at each step because the services never call each other over HTTP. There is no browser experience that chains these calls, manages the JWT, shows validation errors, or copes with the delay while integration events propagate between services.

## Solution

Build a single-page frontend as a step wizard that walks a User through the full end-to-end flow: register and log in (User Management), create an Admin Profile, choose a Subscription Type and create a Subscription, create a Gym, create Trainer Profile and Participant Profile, add the Trainer to the Gym, create a Room, schedule a Session, and reserve a spot in that Session (Session Reservation). The frontend calls each service API directly, stores the JWT locally, waits briefly for RabbitMQ integration events to propagate before enabling the next step, updates local state from each response (or refetches when there is no response body), and shows API errors inline next to the action that produced them.

## User Stories

1. As a new User, I want to register with my first name, last name, email, and password through the frontend, so that I can obtain a JWT without editing `.http` files.
2. As a registered User, I want to log in with my email and password, so that I can receive a JWT and my user id.
3. As a User, I want the frontend to store my JWT across page reloads, so that I do not have to log in again after a refresh.
4. As a User, I want to see my name and email once logged in, so that I know which account the wizard is operating on.
5. As a User, I want a clear "log out" action that clears the stored JWT, so that I can switch accounts.
6. As a User, I want invalid login credentials to be shown inline near the login form, so that I know why I could not sign in.
7. As a new User, I want a registration failure (such as an email already in use or a validation error) shown inline, so that I can correct my input.
8. As a User holding an Admin Profile, I want to create my Admin Profile from the wizard, so that Gym Management can mirror my Admin record.
9. As a User holding a Trainer Profile, I want to create my Trainer Profile from the wizard, so that Session Reservation can mirror my Trainer record.
10. As a User holding a Participant Profile, I want to create my Participant Profile from the wizard, so that Session Reservation can mirror my Participant record.
11. As a User who may hold an Admin Profile, a Trainer Profile, and a Participant Profile independently, I want the frontend to read the profile ids returned for my user and use them in later steps, so that I do not have to copy GUIDs by hand.
12. As a User who already has one of the three role profiles, I want the frontend to display the existing profile id instead of trying to create a duplicate, so that I avoid the conflict error.
13. As a User, I want the JWT sent as a bearer token on requests that require it, so that profile creation and subscription listing succeed.
14. As a User, I want a 403 response from profile creation explained inline, so that I understand when the token's user id does not match the profile's user id.
15. As an Admin Profile holder, I want to pick a Subscription Type of Free, Starter, or Pro and create my Subscription, so that I get the corresponding Gym, Room, and Session capacities.
16. As an Admin Profile holder, I want the available capacities for each Subscription Type explained, so that I can choose an appropriate plan.
17. As an Admin Profile holder, I want to see my Subscription created with its id and Subscription Type, so that I can use it to create Gyms.
18. As an Admin Profile holder who already has a Subscription, I want the conflict explained inline, so that I do not attempt to create a second one.
19. As an Admin Profile holder whose Admin record has not yet propagated from User Management, I want the wizard to wait and retry briefly, so that Subscription creation does not fail with "Admin not found".
20. As an Admin Profile holder, I want to create a Gym with a name under my Subscription, so that I have a facility to hold Rooms.
21. As an Admin Profile holder, I want to list the Gyms under my Subscription, so that I can choose the Gym to work with.
22. As an Admin Profile holder on a Free or Starter Subscription, I want a "too many Gyms" validation error shown inline, so that I know I have hit my Subscription capacity.
23. As a Trainer Profile holder, I want to be added to the Gym, so that the Gym tracks the Trainers who can lead Sessions there.
24. As a User, I want adding a Trainer to a Gym with an empty-body success response treated as a success, so that the wizard continues rather than reporting a failure.
25. As a User, I want a duplicate Trainer addition conflict shown inline, so that I understand the Trainer is already assigned to the Gym.
26. As an Admin Profile holder, I want to create a Room with a name inside my Gym, so that there is a space where Sessions can be held.
27. As an Admin Profile holder on a Free Subscription, I want a "too many Rooms" validation error shown inline, so that I know I have hit the room limit.
28. As an Admin Profile holder, I want to see the Rooms of my Gym, so that I can pick a Room for a Session.
29. As a User, I want the wizard to wait briefly after creating a Room until that Room appears in Session Reservation's Room list, so that I can schedule a Session in it without a not-found error.
30. As a User, I want to see a clear "waiting for the Room to sync" status while integration events propagate, so that I know the delay is expected.
31. As a Trainer Profile holder, I want the wizard to wait briefly until my Trainer Profile appears in Session Reservation, so that my trainer id is accepted when scheduling a Session.
32. As a Participant Profile holder, I want the wizard to wait briefly until my Participant Profile appears in Session Reservation, so that my participant id is accepted when reserving a spot.
33. As a Trainer Profile holder, I want to schedule a Session in a Room with a name, description, maximum participants, start and end date-times, trainer id, and categories, so that a fitness class is available for Reservations.
34. As a User scheduling a Session, I want the Room and Trainer derived from the wizard's current context, so that I do not have to fill in ids the Session response does not include.
35. As a User, I want to see the created Session's details including its participant count, so that I can confirm the schedule before reserving a spot.
36. As a User, I want an invalid Session category or date-time error shown inline, so that I can correct the Session details.
37. As a Participant Profile holder, I want to reserve a spot in a Session, so that I have a confirmed place in the fitness class.
38. As a Participant Profile holder, I want the Session's participant count refreshed after I reserve a spot (because the reservation endpoint returns no body), so that I see the updated capacity immediately.
39. As a Participant Profile holder, I want to list the Sessions I have reserved, so that I can review my schedule.
40. As a Participant Profile holder, I want to cancel my Reservation, so that I can free up my spot.
41. As a User, I want list responses refreshed after actions that create or delete resources, so that the wizard's lists stay consistent with service state.
42. As a User, I want to delete a Room from my Gym, so that I can remove a Room I no longer need.
43. As a User, I want to browse Sessions by Gym with optional date range and category filters, so that I can find a Session that fits my schedule.
44. As a User, I want every API error shown next to the form or action that caused it, so that I know exactly what failed without reading developer tools.
45. As a User, I want the wizard to keep the ids and selections I already made when I move back to an earlier step, so that I do not have to re-enter them.
46. As a User, I want a failed cross-service wait to tell me that propagation timed out and offer a retry, so that I am not stuck on a silent failure.
47. As an Admin Profile holder, I want to see my own Subscription when returning to the wizard, so that I can resume rather than create a duplicate Subscription.
48. As a User, I want the frontend to work against the locally running services on their documented ports without extra configuration, so that I can start it with a single command.

## Implementation Decisions

- **Stack and location**: a new top-level `frontend/` folder containing a React + Vite + TypeScript single-page app; plain CSS with no UI component library; served by the Vite dev server (`npm run dev`). No Docker or Compose changes (ADR-0002's independently deployable services remain untouched).
- **Single orchestrating client**: one SPA calls User Management (`:5102`), Gym Management (`:5100`), and Session Reservation (`:5101`) directly. Base URLs are hardcoded to `http://localhost:5100`, `http://localhost:5101`, `http://localhost:5102`. This follows ADR-0001 (services never call each other over HTTP; the frontend orchestrates cross-service workflows).
- **API client modules**: one central module per service exposing typed functions for that service's endpoints, backed by one shared HTTP helper responsible for base URL selection, JSON `Content-Type`, `Authorization: Bearer` injection from the stored JWT, JSON parsing, and normalized HTTP error handling (2xx success vs. `ProblemDetails` / validation errors from the services' `ErrorOr` mapping). Request and response DTOs use camelCase; `SubscriptionType` is the string enum `Free`, `Starter`, `Pro`.
- **Auth state**: the JWT and user id from register/login (`id`, `firstName`, `lastName`, `email`, `token`) are stored in `localStorage` and attached by the shared HTTP helper. Profile creation endpoints require the bearer token and the route `userId` to match the token's `id` claim; `GET /subscriptions` also requires that claim.
- **Profile ids as source of truth**: `GET /users/{userId}/profiles` returns `{ adminId?, participantId?, trainerId? }` — the ids of the profiles the User already holds, with each profile optional and at most one of each kind per User. The frontend reads these ids to drive Subscription creation, Trainer assignment, Session scheduling, and Reserving.
- **Step wizard navigation**: steps follow the documented end-to-end flow (register/login, Admin Profile, Subscription, Gym, Trainer Profile, Participant Profile, add Trainer to Gym, Room, Session, Reservation), with the accumulated ids and selections retained across steps.
- **State management**: React hooks and Context only; no external state library.
- **Refresh strategy** (ADR-0003): after each action, update local state from the response when the endpoint returns 2xx with a JSON body (register, login, profile create, subscription create, gym create, room create, session create); for 2xx responses with no body (204, or 200 with an empty body), treat the action as a success and refetch the affected lists or entities afterward. Specifically, after creating a Reservation (204), refetch the Session — its participant count is the only observable effect.
- **Uniform success rule**: any 2xx with a JSON body yields a created entity; any 2xx without a body (including `POST .../trainers` returning 200 with an empty body) is a success with no created entity, never an error.
- **Cross-service waiting**: because consumers project integration events (`AdminProfileCreated`, `TrainerProfileCreated`, `ParticipantProfileCreated`, `RoomAdded`, `RoomRemoved`) asynchronously with an outbox poll interval, the wizard waits/polls briefly for the expected record to appear in the downstream service before enabling the next step, and surfaces a timeout with a retry if propagation does not complete.
- **Session context derivation**: the Session response does not include a room id or trainer id; the frontend derives the Room from the selected Room step and the Trainer id from the wizard's Trainer Profile / selection. Listing Sessions by Gym still works with the existing query parameters (start/end date-time, categories).
- **Error display**: inline error text adjacent to the form or action that produced it, showing the service's error description.
- **Relevant API contracts**:
  - User Management: `POST /authentication/register` and `POST /authentication/login` → 200 `{ id, firstName, lastName, email, token }` (invalid credentials → 401); `POST /users/{userId}/profiles/admin|participant|trainer` → 200 `{ id }` (403 when token `id` claim mismatches, 409 on duplicate); `GET /users/{userId}/profiles` → 200 `{ adminId?, participantId?, trainerId? }`.
  - Gym Management: `POST /subscriptions` `{ subscriptionType, adminId }` → 200 `{ id, subscriptionType }` (404 admin not found, 409 already has Subscription); `GET /subscriptions` → 200 array of Subscription responses (401 without `id` claim); `POST /subscriptions/{subscriptionId}/gyms` `{ name }` → 201 with Location header and `{ id, name }` (400 capacity exceeded, 404 Subscription not found); `GET /subscriptions/{subscriptionId}/gyms` → 200 array; `POST /subscriptions/{subscriptionId}/gyms/{gymId}/trainers` `{ trainerId }` → 200 empty body (404/409); `POST /gyms/{gymId}/rooms` `{ name }` → 201 with Location header and `{ id, name }` (400 room limit, 404 Gym not found); `DELETE /gyms/{gymId}/rooms/{roomId}` → 204.
  - Session Reservation: `GET /gyms/{gymId}/rooms` → 200 array of `{ id, name }`; `GET /gyms/{gymId}/sessions` with optional `startDateTime`, `endDateTime`, `categories` → 200 array of Session responses; `POST /rooms/{roomId}/sessions` `{ name, description, maxParticipants, startDateTime, endDateTime, trainerId, categories }` → 201 with Location header and Session response `{ id, name, description, numParticipants, maxParticipants, startDateTime, endDateTime, categories }`; `POST /sessions/{sessionId}/reservations` `{ participantId }` → 204; `POST /participants/{participantId}/sessions/{sessionId}/reservation` → 204; `DELETE /participants/{participantId}/sessions/{sessionId}/reservation` → 204; `GET /participants/{participantId}/sessions` with optional date filters → 200 array of Session responses.

## Testing Decisions

- **Single seam**: the API client boundary. All HTTP calls from the frontend pass through the central per-service API client modules backed by the shared HTTP helper; tests replace that boundary (a fake API client, following the codebase's existing fake-repository style) and drive the UI through the step wizard. No component-level fetch mocks or separate server harnesses are introduced.
- **What makes a good test**: assert external behavior only — what the user sees rendered, which API calls are issued with which payloads and bearer token, how success responses and error responses are reflected in the UI, when a step becomes enabled after a cross-service wait, and what gets refetched after a no-body success. Do not assert internal component state, hook call order, or CSS class names.
- **Modules to test**: the step wizard flows (register/login, profile creation using returned profile ids, Subscription, Gym, Trainer assignment, Room, Session, Reservation, cancellation, room deletion); the shared HTTP helper's auth header injection and error normalization; the refresh behavior for body vs. no-body successes; and the cross-service wait/timeout/retry behavior.
- **Prior art**: the existing service test projects use xUnit with FluentAssertions and hand-written fakes plus factory/constant helpers to assert observable outcomes of handlers and aggregates (for example, `ListSubscriptionsQueryHandlerTests` with `FakeAdminsRepository` and `FakeSubscriptionsRepository`). The frontend equivalent is Vitest with React Testing Library and a hand-written fake API client at the single seam, asserting rendered behavior and the requests crossing that seam.

## Out of Scope

- Backend bug fixes (the inverted subscription check in `GetGymQueryHandler`, `CreateRoom`'s missing-subscription 500, `SessionScheduledEventHandler`'s gym lookup by room id, and the `RoomDeletedIntegrationEvent.cs`/`RoomRemovedIntegrationEvent` naming mismatch) — to be reported and fixed separately.
- Backend contract changes, including adding `roomId`/`trainerId` to the Session response and wiring a publisher for `SessionScheduledIntegrationEvent`.
- Dockerfiles, `docker-compose.yml`, production deployment, or a backend-for-frontend/API gateway (ADR-0001's direct-client orchestration stays).
- A UI component library, design system, or responsive/mobile-specific layout beyond plain CSS.
- Domain concepts from the drafts that are not implemented by any service endpoint: payment methods, Check-In, Cancellation Policy, Goal Tracking, feedback, reporting, and analytics.
- Full browser end-to-end tests against `docker compose` (a possible later addition behind the same seam).

## Further Notes

- This spec must respect `CONTEXT.md` (glossary: User, Admin Profile, Trainer Profile, Participant Profile, Subscription, Subscription Type, Gym, Room, Session, Reserving) and ADR-0001 (event-only integration), ADR-0002 (database per service), and ADR-0003 (frontend refresh strategy).
- Frontend work is to be done on the `frontend` branch; issues themselves live in GitHub Issues, which are not branch-scoped.
- Services publish integration events through a transactional outbox polled every 5 seconds, so downstream propagation can take several seconds; the UI's waiting behavior should tolerate that without hard-coding a fragile short timeout.
