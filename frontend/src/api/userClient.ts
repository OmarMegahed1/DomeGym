import { httpRequest } from './http';
import type {
  AuthResponse,
  LoginRequest,
  ProfileIds,
  ProfileResponse,
  RegisterRequest,
} from './types';

const USER_BASE = 'http://localhost:5102';

export interface UserApi {
  register(request: RegisterRequest): Promise<AuthResponse | undefined>;
  login(request: LoginRequest): Promise<AuthResponse | undefined>;
  listProfiles(userId: string): Promise<ProfileIds | undefined>;
  createAdminProfile(userId: string): Promise<ProfileResponse | undefined>;
  createTrainerProfile(userId: string): Promise<ProfileResponse | undefined>;
  createParticipantProfile(userId: string): Promise<ProfileResponse | undefined>;
}

export const userClient: UserApi = {
  register: (request) =>
    httpRequest<AuthResponse>({
      method: 'POST',
      baseUrl: USER_BASE,
      path: '/authentication/register',
      body: request,
    }),
  login: (request) =>
    httpRequest<AuthResponse>({
      method: 'POST',
      baseUrl: USER_BASE,
      path: '/authentication/login',
      body: request,
    }),
  listProfiles: (userId) =>
    httpRequest<ProfileIds>({
      method: 'GET',
      baseUrl: USER_BASE,
      path: `/users/${userId}/profiles`,
    }),
  createAdminProfile: (userId) =>
    httpRequest<ProfileResponse>({
      method: 'POST',
      baseUrl: USER_BASE,
      path: `/users/${userId}/profiles/admin`,
    }),
  createTrainerProfile: (userId) =>
    httpRequest<ProfileResponse>({
      method: 'POST',
      baseUrl: USER_BASE,
      path: `/users/${userId}/profiles/Trainer`,
    }),
  createParticipantProfile: (userId) =>
    httpRequest<ProfileResponse>({
      method: 'POST',
      baseUrl: USER_BASE,
      path: `/users/${userId}/profiles/participant`,
    }),
};
