# Dome-Gym

Dome-Gym is a gym management platform built as a microservices architecture using Domain-Driven Design. Gym admins manage subscriptions, gyms, and rooms; trainers schedule and lead sessions; and participants browse and reserve spots in fitness classes.

## Language

**User**:
Anyone who uses the system. A User may hold at most one Admin Profile, one Trainer Profile, and one Participant Profile, independently.
_Avoid_: Client, buyer, account.

**Admin Profile**:
A User's role with privileges to manage gym operations.

**Trainer Profile**:
A User's role qualified to teach sessions.

**Participant Profile**:
A User's role enabling them to join and participate in sessions.

**Subscription**:
A service plan offering Admin Profiles different capacities for creating gyms, rooms, and sessions.

**Subscription Type**:
The category of a Subscription that determines an Admin Profile's Gym, Room, and Session Capacities.

**Gym**:
A facility offering various fitness sessions.

**Room**:
A designated area within a gym for conducting sessions.

**Session**:
A fitness class held in a gym's room.

**Reserving**:
The action of securing a spot in a session by a participant.

**Check-In**:
The action of joining a session.

**Cancellation Policy**:
The rules governing the ability to cancel a reservation.

**Goal Tracking**:
A feature that records and monitors participant fitness goals.
