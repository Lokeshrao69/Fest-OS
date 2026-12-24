import { can } from '@festos/shared';
import { Server } from 'socket.io';
import type { Server as HttpServer } from 'node:http';
import { env } from '../config/env.ts';
import { log } from '../utilities/logger.ts';
import { cookieValue, loadActor, SESSION_COOKIE } from '../security/session.ts';

/**
 * Socket messages are hints, not data: { topic } tells a client which queries to refetch over REST, where normal
 * authorisation applies. A missed message therefore costs freshness, never correctness, and nothing private is broadcast.
 */
let io: Server | undefined;
export const rooms = {
  user: (id: string) => `user:${id}`, everyone: (f: string) => `fest:${f}`, ops: (f: string) => `fest:${f}:admin`,
  security: (f: string) => `fest:${f}:security`, vendor: (id: string) => `vendor:${id}`, club: (id: string) => `club:${id}`,
};
export function emit(room: string | string[], topic: string, extra: Record<string, string | number> = {}) {
  io?.to(room).emit('change', { topic, ...extra });
}
export function startRealtime(server: HttpServer) {
  io = new Server(server, { path: '/socket.io', cors: { origin: env.WEB_ORIGINS, credentials: true }, maxHttpBufferSize: 10_000, serveClient: false });
  io.use(async (socket, next) => {
    try {
      // WebSocket upgrades are not covered by CORS, so the origin is checked explicitly.
      const origin = socket.handshake.headers.origin;
      if (origin && !env.WEB_ORIGINS.includes(origin) && new URL(origin).host !== socket.handshake.headers.host) return next(new Error('origin'));
      const actor = await loadActor(cookieValue(socket.handshake.headers.cookie, SESSION_COOKIE), socket.handshake.auth?.festivalId);
      if (!actor) return next(new Error('unauthorised'));
      socket.data.sessionId = actor.sessionId;
      // Rooms come from server-side membership. Clients cannot ask to join anything.
      const r = [rooms.user(actor.userId), rooms.everyone(actor.festivalId)];
      if (can(actor.role, 'overview')) r.push(rooms.ops(actor.festivalId));
      if (actor.role === 'security' || can(actor.role, 'fest')) r.push(rooms.security(actor.festivalId));
      actor.vendorIds.forEach((v) => r.push(rooms.vendor(v)));
      actor.clubIds.forEach((c) => r.push(rooms.club(c)));
      await socket.join(r);
      next();
    } catch (e) { log.warn({ err: e }, 'socket handshake failed'); next(new Error('unauthorised')); }
  });
  return io;
}
export function disconnectUser(userId: string) { io?.in(rooms.user(userId)).disconnectSockets(true); }
export function disconnectSession(sessionId: string) { for (const s of io?.sockets.sockets.values() ?? []) if (s.data.sessionId === sessionId) s.disconnect(true); }
export const connectedClients = () => io?.engine.clientsCount ?? 0;
export async function stopRealtime() { await io?.close(); io = undefined; }
