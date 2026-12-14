import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { api, ApiError, setUnauthorizedHandler } from '../src/api.js';

/** Builds a minimal fetch Response stub. */
const response = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  json: body === undefined ? () => Promise.reject(new SyntaxError('no body')) : () => Promise.resolve(body),
});

let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
});

describe('ApiError', () => {
  test('translates a known error code into a Russian message', () => {
    const err = new ApiError(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(401);
    expect(err.code).toBe('INVALID_CREDENTIALS');
    expect(err.message).toBe('Неверный email или пароль');
  });

  test('falls back to the server message for an unknown code, then to "Ошибка <status>"', () => {
    expect(new ApiError(418, { error: { code: 'TEAPOT', message: 'I am a teapot' } }).message).toBe('I am a teapot');
    const bare = new ApiError(502, null);
    expect(bare.code).toBe('UNKNOWN');
    expect(bare.message).toBe('Ошибка 502');
  });

  test('keeps validation details and the current version for conflicts', () => {
    const details = [{ path: 'title', message: 'Required' }];
    const err = new ApiError(409, { error: { code: 'VERSION_CONFLICT', details, current: { id: 1, version: 3 } } });
    expect(err.details).toEqual(details);
    expect(err.current).toEqual({ id: 1, version: 3 });
  });
});

describe('api()', () => {
  test('sends JSON body to /api<path> and returns parsed JSON', async () => {
    fetchMock.mockResolvedValue(response(201, { task: { id: 7 } }));
    const data = await api('/projects/1/tasks', { method: 'POST', body: { title: 'X' } });
    expect(data).toEqual({ task: { id: 7 } });
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/1/tasks', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'X' }),
    });
  });

  test('204 No Content resolves to null', async () => {
    fetchMock.mockResolvedValue(response(204));
    await expect(api('/columns/1', { method: 'DELETE' })).resolves.toBeNull();
  });

  test('network failure becomes ApiError with code NETWORK', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await api('/projects').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.code).toBe('NETWORK');
    expect(err.message).toBe('Нет связи с сервером');
  });

  test('error response is thrown as ApiError with a translated message', async () => {
    fetchMock.mockResolvedValue(response(403, { error: { code: 'FORBIDDEN', message: 'nope' } }));
    await expect(api('/projects/1', { method: 'DELETE' })).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Недостаточно прав для этого действия',
    });
  });

  test('401 outside /auth/ calls the unauthorized handler, inside /auth/ does not', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(response(401, { error: { code: 'UNAUTHENTICATED' } }));
    await expect(api('/auth/login', { method: 'POST', body: {} })).rejects.toBeInstanceOf(ApiError);
    expect(handler).not.toHaveBeenCalled();
    await expect(api('/projects')).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
