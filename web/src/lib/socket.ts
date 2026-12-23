'use client';
// One Socket.IO connection per session. The server puts it in the right room from the token;
// the client never names a room or a tenant.
import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, loadSession, onSession } from './api';

let socket: Socket | null = null;
let token: string | null = null;

function connect() {
  const s = loadSession();
  if (!s) { socket?.close(); socket = null; token = null; return null; }
  if (socket && token === s.accessToken) return socket;
  socket?.close();
  token = s.accessToken;
  socket = io(API_URL, { auth: { token: s.accessToken }, transports: ['websocket'], reconnectionDelayMax: 5000 });
  return socket;
}
if (typeof window !== 'undefined') onSession(() => connect());

export function useSocketEvent<T = unknown>(event: string, handler: (data: T) => void) {
  useEffect(() => {
    const s = connect();
    if (!s) return;
    s.on(event, handler);
    return () => { s.off(event, handler); };
  }, [event, handler]);
}

export function useSocketConnected(): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const s = connect();
    if (!s) { setConnected(false); return; }
    setConnected(s.connected);
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    return () => { s.off('connect', onConnect); s.off('disconnect', onDisconnect); };
  }, []);
  return connected;
}

export function socketConnected() { return Boolean(socket?.connected); }
