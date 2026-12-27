import { describe, it, expect, vi, beforeEach } from 'vitest';
import { httpRequest, storeToken, clearStoredToken, ApiError } from './http';

function jsonResponse(payload: unknown, status: number) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof payload === 'string' ? payload : JSON.stringify(payload)),
  };
}

describe('httpRequest', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('injects the stored JWT as a bearer token and sets JSON content type for bodies', async () => {
    storeToken('token-123');
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'x' }, 200));
    vi.stubGlobal('fetch', fetchMock);

    const result = await httpRequest({
      method: 'POST',
      baseUrl: 'http://localhost:5102',
      path: '/authentication/register',
      body: { firstName: 'A' },
    });

    expect(result).toEqual({ id: 'x' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:5102/authentication/register',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer token-123',
          'Content-Type': 'application/json',
        }),
      }),
    );
  });

  it('does not send an Authorization header when no token is stored', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, 200));
    vi.stubGlobal('fetch', fetchMock);

    await httpRequest({ baseUrl: 'http://localhost:5100', path: '/subscriptions' });

    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('normalizes ProblemDetails title into the error message', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ status: 404, title: 'Subscription not found' }, 404));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      httpRequest({ baseUrl: 'http://localhost:5100', path: '/subscriptions/1/gyms' }),
    ).rejects.toThrow('Subscription not found');
  });

  it('normalizes validation errors (errors dictionary)', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ status: 400, errors: { 'Categories.InvalidCategory': "Invalid category 'Zoomba'" } }, 400),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      httpRequest({ baseUrl: 'http://localhost:5101', path: '/gyms/g/sessions' }),
    ).rejects.toThrow("Invalid category 'Zoomba'");
  });

  it('resolves to undefined for a 204 no-content response', async () => {
    const fetchMock = vi.fn(async () => jsonResponse('', 204));
    vi.stubGlobal('fetch', fetchMock);

    const result = await httpRequest({ baseUrl: 'http://localhost:5101', path: '/sessions/s1/reservations' });
    expect(result).toBeUndefined();
  });

  it('throws an ApiError with the status', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ status: 401, detail: 'Invalid credentials' }, 401));
    vi.stubGlobal('fetch', fetchMock);

    const promise = httpRequest({ baseUrl: 'http://localhost:5102', path: '/authentication/login' });
    await expect(promise).rejects.toMatchObject({ status: 401 });
    await expect(promise).rejects.toThrow('Invalid credentials');
  });
});
