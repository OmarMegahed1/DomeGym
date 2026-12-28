export const SUBSCRIPTION_TYPES = ['Free', 'Starter', 'Pro'] as const;

export type SubscriptionType = (typeof SUBSCRIPTION_TYPES)[number];

// The categories the Session service accepts (SessionCategory enum names).
export const SESSION_CATEGORIES = ['Kickboxing', 'Functional', 'Zoomba', 'Pilates', 'Yoga'] as const;

export type SessionCategory = (typeof SESSION_CATEGORIES)[number];

export function isValidSessionCategory(category: string): boolean {
  return (SESSION_CATEGORIES as readonly string[]).includes(category);
}

export interface AuthResponse {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  token: string;
}

export interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

export interface StoredAuth extends AuthResponse {}

export interface ProfileResponse {
  id: string;
}

export interface ProfileIds {
  adminId?: string;
  participantId?: string;
  trainerId?: string;
}

export interface SubscriptionResponse {
  id: string;
  subscriptionType: SubscriptionType;
}

export interface GymResponse {
  id: string;
  name: string;
}

export interface RoomResponse {
  id: string;
  name: string;
}

export interface SessionResponse {
  id: string;
  name: string;
  description: string;
  numParticipants: number;
  maxParticipants: number;
  startDateTime: string;
  endDateTime: string;
  categories: string[];
}

export interface RegisterRequest {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface CreateSubscriptionRequest {
  subscriptionType: SubscriptionType;
  adminId: string;
}

export interface CreateGymRequest {
  name: string;
}

export interface AddTrainerRequest {
  trainerId: string;
}

export interface CreateRoomRequest {
  name: string;
}

export interface CreateSessionRequest {
  name: string;
  description: string;
  maxParticipants: number;
  startDateTime: string;
  endDateTime: string;
  trainerId: string;
  categories: string[];
}

export interface CreateReservationRequest {
  participantId: string;
}

export interface SessionQuery {
  startDateTime?: string;
  endDateTime?: string;
  categories?: string[];
}
