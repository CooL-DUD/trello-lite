// Unit tests for auth helpers: no HTTP server, plain function calls.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.CLIENT_ORIGIN = 'http://localhost:5173,http://localhost:3000';

const { parseCookieHeader, originCheck } = await import('../src/auth.js');

describe('parseCookieHeader', () => {
  test('parses several cookies and trims spaces', () => {
    assert.deepEqual(parseCookieHeader('token=abc; theme=dark;lang=ru'), { token: 'abc', theme: 'dark', lang: 'ru' });
  });

  test('decodes URI-encoded values and keeps "=" inside the value', () => {
    assert.deepEqual(parseCookieHeader('name=%D0%90%D0%BB%D0%B8%D1%81; jwt=a.b=c=='), { name: 'Алис', jwt: 'a.b=c==' });
  });

  test('returns an empty object for an empty or missing header', () => {
    assert.deepEqual(parseCookieHeader(''), {});
    assert.deepEqual(parseCookieHeader(), {});
  });

  test('skips malformed parts without a value', () => {
    assert.deepEqual(parseCookieHeader('broken; token=1; =x; empty='), { token: '1' });
  });
});

/** Minimal fake of an Express request for originCheck. */
const fakeReq = (method, origin) => ({ method, get: (h) => (h.toLowerCase() === 'origin' ? origin : undefined) });

/** Calls the middleware and returns whatever was passed to next(). */
function runOriginCheck(method, origin) {
  let called = false;
  let arg;
  originCheck(fakeReq(method, origin), {}, (err) => {
    called = true;
    arg = err;
  });
  assert.ok(called, 'next() must be called');
  return arg;
}

describe('originCheck', () => {
  test('safe methods pass even with a foreign origin', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      assert.equal(runOriginCheck(method, 'https://evil.example'), undefined);
    }
  });

  test('state-changing request from an allowed origin passes', () => {
    assert.equal(runOriginCheck('POST', 'http://localhost:5173'), undefined);
    assert.equal(runOriginCheck('DELETE', 'http://localhost:3000'), undefined);
  });

  test('state-changing request without Origin header passes (non-browser clients)', () => {
    assert.equal(runOriginCheck('PATCH', undefined), undefined);
  });

  test('state-changing request from a foreign origin is rejected with 403 BAD_ORIGIN', () => {
    const err = runOriginCheck('POST', 'https://evil.example');
    assert.equal(err.status, 403);
    assert.equal(err.code, 'BAD_ORIGIN');
  });
});
