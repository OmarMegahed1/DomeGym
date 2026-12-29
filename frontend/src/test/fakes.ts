import { vi } from 'vitest';
import type { Services } from '../services';
import type { UserApi } from '../api/userClient';
import type { GymApi } from '../api/gymClient';
import type { SessionApi } from '../api/sessionClient';
import type {
  AuthResponse,
  CreateGymRequest,
  CreateReservationRequest,
  CreateRoomRequest,
  CreateSessionRequest,
  CreateSubscriptionRequest,
  GymResponse,
  RegisterRequest,
  RoomResponse,
  SessionResponse,
  SubscriptionResponse,
} from '../api/types';

export interface FakeServices extends Services {}

export function createFakeServices(): FakeServices {
  const userApi: UserApi = {
    register: vi.fn(async (request: RegisterRequest) => ({
      id: 'user-1',
      firstName: request.firstName,
      lastName: request.lastName,
      email: request.email,
      token: 'token-1',
    })),
    login: vi.fn(async (request: { email: string; password: string }) => ({
      id: 'user-1',
      firstName: 'Test',
      lastName: 'User',
      email: request.email,
      token: 'token-1',
    })),
    listProfiles: vi.fn(async () => ({
      adminId: 'admin-1',
      participantId: 'participant-1',
      trainerId: 'trainer-1',
    })),
    createAdminProfile: vi.fn(async () => ({ id: 'admin-1' })),
    createTrainerProfile: vi.fn(async () => ({ id: 'trainer-1' })),
    createParticipantProfile: vi.fn(async () => ({ id: 'participant-1' })),
  };

  const gymApi: GymApi = {
    createSubscription: vi.fn(async (request: CreateSubscriptionRequest) => ({
      id: 'sub-1',
      subscriptionType: request.subscriptionType,
    })),
    listSubscriptions: vi.fn(async () => [] as SubscriptionResponse[]),
    createGym: vi.fn(async (_subscriptionId: string, request: CreateGymRequest) => ({
      id: 'gym-1',
      name: request.name,
    })),
    listGyms: vi.fn(async () => [{ id: 'gym-1', name: 'Gym A' }] as GymResponse[]),
    addTrainer: vi.fn(async () => undefined),
    createRoom: vi.fn(async (_gymId: string, request: CreateRoomRequest) => ({
      id: 'room-1',
      name: request.name,
    })),
    deleteRoom: vi.fn(async () => undefined),
  };

  const sessionApi: SessionApi = {
    listRooms: vi.fn(async () => [{ id: 'room-1', name: 'Room A' }] as RoomResponse[]),
    listSessions: vi.fn(async () => [] as SessionResponse[]),
    getSession: vi.fn(async () => ({
      id: 'session-1',
      name: 'Session A',
      description: 'desc',
      numParticipants: 0,
      maxParticipants: 10,
      startDateTime: '2026-01-01T10:00',
      endDateTime: '2026-01-01T11:00',
      categories: ['Functional'],
    } as SessionResponse)),
    createSession: vi.fn(async (_roomId: string, request: CreateSessionRequest) => ({
      id: 'session-1',
      name: request.name,
      description: request.description,
      numParticipants: 0,
      maxParticipants: request.maxParticipants,
      startDateTime: request.startDateTime,
      endDateTime: request.endDateTime,
      categories: request.categories,
    } as SessionResponse)),
    createReservation: vi.fn(async () => undefined),
    createParticipantReservation: vi.fn(async () => undefined),
    cancelReservation: vi.fn(async () => undefined),
    listParticipantSessions: vi.fn(async () => [] as SessionResponse[]),
    listTrainerIds: vi.fn(async () => ['trainer-1']),
    listParticipantIds: vi.fn(async () => ['participant-1']),
  };

  return { user: userApi, gym: gymApi, session: sessionApi } as unknown as FakeServices;
}
