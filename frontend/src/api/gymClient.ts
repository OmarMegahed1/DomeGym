import { httpRequest } from './http';
import type {
  AddTrainerRequest,
  CreateGymRequest,
  CreateReservationRequest,
  CreateRoomRequest,
  CreateSessionRequest,
  CreateSubscriptionRequest,
  GymResponse,
  RoomResponse,
  SessionQuery,
  SessionResponse,
  SubscriptionResponse,
} from './types';

const GYM_BASE = 'http://localhost:5100';
const SESSION_BASE = 'http://localhost:5101';

export interface GymApi {
  createSubscription(request: CreateSubscriptionRequest): Promise<SubscriptionResponse | undefined>;
  listSubscriptions(): Promise<SubscriptionResponse[] | undefined>;
  createGym(subscriptionId: string, request: CreateGymRequest): Promise<GymResponse | undefined>;
  listGyms(subscriptionId: string): Promise<GymResponse[] | undefined>;
  addTrainer(subscriptionId: string, gymId: string, request: AddTrainerRequest): Promise<void | undefined>;
  createRoom(gymId: string, request: CreateRoomRequest): Promise<RoomResponse | undefined>;
  deleteRoom(gymId: string, roomId: string): Promise<void | undefined>;
}

export interface SessionApi {
  listRooms(gymId: string): Promise<RoomResponse[] | undefined>;
  listSessions(gymId: string, query?: SessionQuery): Promise<SessionResponse[] | undefined>;
  getSession(roomId: string, sessionId: string): Promise<SessionResponse | undefined>;
  createSession(roomId: string, request: CreateSessionRequest): Promise<SessionResponse | undefined>;
  createReservation(sessionId: string, request: CreateReservationRequest): Promise<void | undefined>;
  createParticipantReservation(participantId: string, sessionId: string): Promise<void | undefined>;
  cancelReservation(participantId: string, sessionId: string): Promise<void | undefined>;
  listParticipantSessions(participantId: string, query?: SessionQuery): Promise<SessionResponse[] | undefined>;
  listTrainerIds(): Promise<string[] | undefined>;
  listParticipantIds(): Promise<string[] | undefined>;
}

export const gymClient: GymApi = {
  createSubscription: (request) =>
    httpRequest<SubscriptionResponse>({
      method: 'POST',
      baseUrl: GYM_BASE,
      path: '/subscriptions',
      body: request,
    }),
  listSubscriptions: () =>
    httpRequest<SubscriptionResponse[]>({
      method: 'GET',
      baseUrl: GYM_BASE,
      path: '/subscriptions',
    }),
  createGym: (subscriptionId, request) =>
    httpRequest<GymResponse>({
      method: 'POST',
      baseUrl: GYM_BASE,
      path: `/subscriptions/${subscriptionId}/gyms`,
      body: request,
    }),
  listGyms: (subscriptionId) =>
    httpRequest<GymResponse[]>({
      method: 'GET',
      baseUrl: GYM_BASE,
      path: `/subscriptions/${subscriptionId}/gyms`,
    }),
  addTrainer: (subscriptionId, gymId, request) =>
    httpRequest<void>({
      method: 'POST',
      baseUrl: GYM_BASE,
      path: `/subscriptions/${subscriptionId}/gyms/${gymId}/trainers`,
      body: request,
    }),
  createRoom: (gymId, request) =>
    httpRequest<RoomResponse>({
      method: 'POST',
      baseUrl: GYM_BASE,
      path: `/gyms/${gymId}/rooms`,
      body: request,
    }),
  deleteRoom: (gymId, roomId) =>
    httpRequest<void>({
      method: 'DELETE',
      baseUrl: GYM_BASE,
      path: `/gyms/${gymId}/rooms/${roomId}`,
    }),
};

function buildQueryPath(path: string, query?: SessionQuery, includeCategories = true): string {
  if (!query) {
    return path;
  }
  const params = new URLSearchParams();
  if (query.startDateTime) params.set('startDateTime', query.startDateTime);
  if (query.endDateTime) params.set('endDateTime', query.endDateTime);
  if (includeCategories && query.categories && query.categories.length > 0) {
    params.set('categories', query.categories.join(','));
  }
  return params.size > 0 ? `${path}?${params.toString()}` : path;
}

// DELETE /participants/{participantId}/sessions/{sessionId}/reservation
// and its POST twin share the same route template.
function participantReservationPath(participantId: string, sessionId: string): string {
  return `/participants/${participantId}/sessions/${sessionId}/reservation`;
}

export const sessionClient: SessionApi = {
  listRooms: (gymId) =>
    httpRequest<RoomResponse[]>({
      method: 'GET',
      baseUrl: SESSION_BASE,
      path: `/gyms/${gymId}/rooms`,
    }),
  listSessions: (gymId, query) =>
    httpRequest<SessionResponse[]>({
      method: 'GET',
      baseUrl: SESSION_BASE,
      path: buildQueryPath(`/gyms/${gymId}/sessions`, query),
    }),
  getSession: (roomId, sessionId) =>
    httpRequest<SessionResponse>({
      method: 'GET',
      baseUrl: SESSION_BASE,
      path: `/rooms/${roomId}/sessions/${sessionId}`,
    }),
  createSession: (roomId, request) =>
    httpRequest<SessionResponse>({
      method: 'POST',
      baseUrl: SESSION_BASE,
      path: `/rooms/${roomId}/sessions`,
      body: request,
    }),
  createReservation: (sessionId, request) =>
    httpRequest<void>({
      method: 'POST',
      baseUrl: SESSION_BASE,
      path: `/sessions/${sessionId}/reservations`,
      body: request,
    }),
  // POST /participants/{participantId}/sessions/{sessionId}/reservation
  // takes no request body.
  createParticipantReservation: (participantId, sessionId) =>
    httpRequest<void>({
      method: 'POST',
      baseUrl: SESSION_BASE,
      path: participantReservationPath(participantId, sessionId),
    }),
  cancelReservation: (participantId, sessionId) =>
    httpRequest<void>({
      method: 'DELETE',
      baseUrl: SESSION_BASE,
      path: participantReservationPath(participantId, sessionId),
    }),
  listParticipantSessions: (participantId, query) =>
    httpRequest<SessionResponse[]>({
      method: 'GET',
      baseUrl: SESSION_BASE,
      path: buildQueryPath(`/participants/${participantId}/sessions`, query, false),
    }),
  // The Session Reservation service does not expose these projections yet.
  // They are part of the frontend seam so the wizard can wait for the
  // profile-propagation integration events (AdminProfileCreated,
  // TrainerProfileCreated, ParticipantProfileCreated).
  listTrainerIds: () =>
    httpRequest<string[]>({
      method: 'GET',
      baseUrl: SESSION_BASE,
      path: '/trainers',
    }),
  listParticipantIds: () =>
    httpRequest<string[]>({
      method: 'GET',
      baseUrl: SESSION_BASE,
      path: '/participants',
    }),
};
