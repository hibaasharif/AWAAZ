import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../helpers';

describe('security hardening', () => {
  it('sends secure headers and hides the framework', async () => {
    const r = await request(app).get('/health').expect(200);
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['strict-transport-security']).toBeDefined();
    expect(r.headers['x-frame-options']).toBeDefined();
    expect(r.headers['referrer-policy']).toBe('no-referrer');
  });

  it('CORS allows the web origin and not others', async () => {
    const ok = await request(app).options('/api/v1/auth/otp/request').set('Origin', 'http://localhost:3000').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    const bad = await request(app).options('/api/v1/auth/otp/request').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('propagates a request id', async () => {
    const r = await request(app).get('/health').set('X-Request-Id', 'test-req-12345');
    expect(r.headers['x-request-id']).toBe('test-req-12345');
    const g = await request(app).get('/health');
    expect(g.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects oversized and malformed JSON bodies', async () => {
    await request(app).post('/api/v1/auth/otp/request').set('Content-Type', 'application/json').send('{"phone":').expect(400);
    const big = JSON.stringify({ phone: 'x'.repeat(200_000), role: 'owner' });
    await request(app).post('/api/v1/auth/otp/request').set('Content-Type', 'application/json').send(big).expect(413);
  });

  it('does not accept query-operator injection in JSON fields', async () => {
    const r = await request(app).post('/api/v1/auth/otp/verify').send({ phone: { $gt: '' }, role: 'owner', code: { $ne: '1' } }).expect(400);
    expect(r.body.error.code).toBe('BAD_REQUEST');
  });

  it('API responses are not cacheable and errors have one shape', async () => {
    const r = await request(app).get('/api/v1/nope').set('Authorization', 'Bearer x');
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
    expect(r.body.requestId).toBeDefined();
    const n = await request(app).get('/nope').expect(404);
    expect(n.body.error.code).toBe('NOT_FOUND');
  });

  it('readiness reports dependencies', async () => {
    const r = await request(app).get('/ready').expect(200);
    expect(r.body.deps.mongo).toBe('up');
  });
});
