import type { AuthResponse } from './types';

const TOKEN_STORAGE_KEY = 'domegym.token';
const AUTH_STORAGE_KEY = 'domegym.auth';

export { AUTH_STORAGE_KEY };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // storage unavailable; ignore
  }
}

export function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function readStoredAuth(): AuthResponse | null {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as AuthResponse;
  } catch {
    return null;
  }
}

export interface HttpRequestOptions {
  method?: string;
  baseUrl: string;
  path: string;
  body?: unknown;
}

function extractErrorMessage(payload: unknown): string {
  if (payload === null || typeof payload !== 'object') {
    return 'Request failed';
  }
  const candidate = payload as Record<string, unknown>;
  if (typeof candidate.detail === 'string' && candidate.detail.length > 0) {
    return candidate.detail;
  }
  if (typeof candidate.title === 'string' && candidate.title.length > 0) {
    return candidate.title;
  }
  if (candidate.errors && typeof candidate.errors === 'object') {
    const parts = Object.values(candidate.errors)
      .filter((value): value is string => typeof value === 'string');
    if (parts.length > 0) {
      return parts.join('; ');
    }
  }
  return 'Request failed';
}

export async function httpRequest<T>(
  options: HttpRequestOptions,
): Promise<T | undefined> {
  const { method = 'GET', baseUrl, path, body } = options;
  const headers: Record<string, string> = {};
  const token = getStoredToken();
  if (token !== null) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(baseUrl + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const text = await response.text();
      if (text.trim().length > 0) {
        const payload: unknown = JSON.parse(text);
        message = extractErrorMessage(payload);
      }
    } catch {
      // non-JSON error body; keep the default message
    }
    throw new ApiError(response.status, message);
  }

  const text = await response.text();
  if (text.trim().length === 0) {
    return undefined;
  }
  return JSON.parse(text) as T;
}
