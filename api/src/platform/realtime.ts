// Socket.IO: live command status and owner updates, and customer notifications.
//
// Rooms are decided by the SERVER from the verified access token, never by the client:
//   owner    -> `tenant:<tid>`     (tid claim of the JWT)
//   customer -> `customer:<phone>` (verified phone claim)
// There is no "join" event at all, so a client cannot ask to enter another business's room.
// A connection without a valid token is refused during the handshake.
import type http from 'node:http';
import { Server } from 'socket.io';
import { config } from '../config';
import { logger, maskPhone } from './logger';
import { verifyAccess, type AccessClaims } from '../modules/auth/auth.service';

let io: Server | null = null;

export const tenantRoom = (tenantId: string) => `tenant:${tenantId}`;
export const customerRoom = (phone: string) => `customer:${phone}`;

export function initRealtime(server: http.Server): Server {
  io = new Server(server, {
    path: '/socket.io',
    cors: { origin: config.corsOrigins, credentials: false },
    maxHttpBufferSize: 10_000,     // clients only receive; nothing large is ever sent up
    serveClient: false,
  });
  io.use((socket, next) => {
    try {
      const token = (socket.handshake.auth as { token?: unknown })?.token;
      if (typeof token !== 'string') throw new Error('missing token');
      socket.data.claims = verifyAccess(token);
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });
  io.on('connection', (socket) => {
    const c = socket.data.claims as AccessClaims;
    if (c.role === 'owner' && c.tid) void socket.join(tenantRoom(c.tid));
    else if (c.role === 'customer' && c.phone) void socket.join(customerRoom(c.phone));
    else { socket.disconnect(true); return; }
    logger.debug({ role: c.role, room: c.role === 'owner' ? tenantRoom(c.tid!) : customerRoom(maskPhone(c.phone!)) }, 'socket joined');
  });
  return io;
}

export function emitToTenant(tenantId: string, event: string, data: unknown) {
  io?.to(tenantRoom(tenantId)).emit(event, data);
}

export function emitToCustomer(phone: string, event: string, data: unknown) {
  io?.to(customerRoom(phone)).emit(event, data);
}

export async function closeRealtime() {
  if (io) { await io.close(); io = null; }
}
