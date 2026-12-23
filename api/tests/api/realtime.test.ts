// Socket.IO: rooms come from the verified token only. Owners get live command status and business
// updates for their own tenant; customers get their notifications; nobody can join another room.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';
import { app, login, onboardedOwner, newPhone } from '../helpers';
import { memoryTransport } from '../../src/platform/bus';
import { initRealtime, closeRealtime, tenantRoom } from '../../src/platform/realtime';
import { registerConsumers } from '../../src/modules/events/consumers';
import { voiceEvents } from '../../src/modules/voice/pipeline';

registerConsumers();
let server: http.Server, url: string;
const sockets: Socket[] = [];
type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let A: Owner, B: Owner, tidA: string, tidB: string, phone: string;

function open(token?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = connect(url, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });
}
function collect(s: Socket, event: string) {
  const got: any[] = [];
  s.on(event, (d) => got.push(d));
  return got;
}
const settle = () => new Promise((r) => setTimeout(r, 300));

beforeAll(async () => {
  server = http.createServer(app);
  initRealtime(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  A = await onboardedOwner('Live Shop A');
  B = await onboardedOwner('Live Shop B');
  tidA = String((await request(app).get('/api/v1/me').set(A.auth)).body.business.id);
  tidB = String((await request(app).get('/api/v1/me').set(B.auth)).body.business.id);
  phone = newPhone();
});

afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeRealtime();
  await new Promise((r) => server.close(r));
});

describe('Socket.IO rooms', () => {
  it('refuses a connection without a valid token', async () => {
    await expect(open()).rejects.toMatchObject({ message: 'UNAUTHORIZED' });
    await expect(open('not-a-jwt')).rejects.toMatchObject({ message: 'UNAUTHORIZED' });
  });

  it("sends live command status only to the owner's own business", async () => {
    const [a, b] = await Promise.all([open(A.accessToken), open(B.accessToken)]);
    const gotA = collect(a, 'command.status'), gotB = collect(b, 'command.status');
    voiceEvents.emit('update', { tenantId: tidA, userId: 'u', command: { id: 'c1', status: 'processing' } });
    await settle();
    expect(gotA).toEqual([{ id: 'c1', status: 'processing' }]);
    expect(gotB).toEqual([]);
  });

  it("ignores a client that asks to join another business's room", async () => {
    const b = await open(B.accessToken);
    const got = collect(b, 'command.status');
    b.emit('join', tenantRoom(tidA));            // there is no such handler on the server
    b.emit('subscribe', { tenantId: tidA });
    await settle();
    voiceEvents.emit('update', { tenantId: tidA, userId: 'u', command: { id: 'c2', status: 'answered' } });
    await settle();
    expect(got).toEqual([]);
  });

  it('pushes business updates to the owner and the notification to the customer, in real time', async () => {
    const c = await login('customer', phone);
    const [a, b, cust] = await Promise.all([open(A.accessToken), open(B.accessToken), open(c.accessToken)]);
    const updA = collect(a, 'business.updated'), updB = collect(b, 'business.updated'), notes = collect(cust, 'notification');
    const customerId = (await request(app).post('/api/v1/customers').set(A.auth).send({ name: 'Zara', phone }).expect(201)).body._id;
    await request(app).post('/api/v1/invoices').set(A.auth).send({ customerId, items: [{ name: 'Shawl', qty: 1, unitPrice: 2500 }] }).expect(201);
    await memoryTransport.drain();
    await settle();
    expect(updA.map((u) => u.type)).toContain('invoice.created');
    expect(updB).toEqual([]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: 'invoice.created', businessName: 'Live Shop A', amount: 2500, read: false });
  });
});
