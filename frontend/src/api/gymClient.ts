import { httpRequest } from './http';
import type {
  AddTrainerRequest,
  CreateGymRequest,
  CreateRoomRequest,
  CreateSubscriptionRequest,
  GymResponse,
  RoomResponse,
  SubscriptionResponse,
} from './types';

const GYM_BASE = 'http://localhost:5100';

export interface GymApi {
  createSubscription(request: CreateSubscriptionRequest): Promise<SubscriptionResponse | undefined>;
  listSubscriptions(): Promise<SubscriptionResponse[] | undefined>;
  createGym(subscriptionId: string, request: CreateGymRequest): Promise<GymResponse | undefined>;
  listGyms(subscriptionId: string): Promise<GymResponse[] | undefined>;
  addTrainer(subscriptionId: string, gymId: string, request: AddTrainerRequest): Promise<void | undefined>;
  createRoom(gymId: string, request: CreateRoomRequest): Promise<RoomResponse | undefined>;
  deleteRoom(gymId: string, roomId: string): Promise<void | undefined>;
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
