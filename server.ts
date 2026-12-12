import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import type { ClientMessage, PublicRoomSummary } from './shared/types.ts';
import { isNightTime } from './shared/worldMath.ts';
import { GameRoom } from './server/gameRoom.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();
const server = http.createServer(app);

const rooms = new Map<string, GameRoom>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function getLanUrls(): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${PORT}`);
      }
    }
  }
  return urls;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

app.get('/api/network-info', (_req, res) => {
  res.json({ port: PORT, lanUrls: getLanUrls() });
});

app.get('/api/rooms', (_req, res) => {
  const list: PublicRoomSummary[] = Array.from(rooms.values())
    .filter((r) => !r.isEmpty() && (r.mode === 'public' || r.mode === 'lan'))
    .map((r) => ({
      code: r.code,
      roomName: r.roomName,
      hostName: r.hostName,
      mode: r.mode === 'lan' ? 'lan' : 'public',
      players: r.playerCount,
      maxPlayers: r.maxPlayers,
      dayCount: r.dayCount,
      isNight: isNightTime(r.worldTime),
      hasPassword: r.hasPassword,
    }));
  res.json({ rooms: list });
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const pathname = (request.url || '').split('?')[0];
  if (pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

wss.on('connection', (ws: WebSocket, req) => {
  let activeRoom: GameRoom | null = null;
  let activePlayerId: string | null = null;
  const forwarded = req.headers['x-forwarded-for'];
  const remoteIp =
    (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : undefined) ||
    req.socket.remoteAddress ||
    '';

  const leaveCurrentRoom = (gracefulDisconnect = false) => {
    if (activeRoom && activePlayerId) {
      if (gracefulDisconnect) {
        activeRoom.disconnectPlayer(activePlayerId);
      } else {
        activeRoom.removePlayer(activePlayerId);
      }
      if (activeRoom.isEmpty() && !activeRoom.hasPendingReconnects()) {
        rooms.delete(activeRoom.code);
      }
      activeRoom = null;
      activePlayerId = null;
    }
  };

  ws.on('message', (rawData) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawData.toString()) as ClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'room:create') {
      leaveCurrentRoom(false);
      const code = generateRoomCode();
      const room = new GameRoom(code, {
        mode: msg.mode ?? 'public',
        roomName: msg.roomName,
        hostName: msg.name,
        password: msg.password,
        worldId: msg.worldId,
        savedWorld: msg.savedWorld,
      });
      rooms.set(code, room);
      const pid = room.addPlayer(ws, msg.name, { clientId: msg.clientId, remoteIp });
      if (pid) {
        activeRoom = room;
        activePlayerId = pid;
      }
      return;
    }

    if (msg.type === 'room:reconnect') {
      leaveCurrentRoom(false);
      const normalizedCode = (msg.roomCode || '').trim().toUpperCase();
      const room = rooms.get(normalizedCode);
      if (!room) {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            code: 'NOT_FOUND',
            roomCode: normalizedCode,
            message: `Session "${normalizedCode}" expired while disconnected.`,
          })
        );
        return;
      }
      if (room.isBanned(msg.name, msg.clientId, remoteIp)) {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            code: 'BANNED',
            roomCode: normalizedCode,
            message: `You are banned from "${room.roomName}" (${normalizedCode}).`,
          })
        );
        return;
      }
      if (room.hasPassword && !room.verifyPassword(msg.password)) {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            code: 'INVALID_PASSWORD',
            roomCode: normalizedCode,
            message: `Invalid room password for "${room.roomName}" (${normalizedCode}).`,
          })
        );
        return;
      }
      const reattachedId = room.reconnectPlayer(ws, msg.clientId, msg.name, { remoteIp });
      if (reattachedId) {
        activeRoom = room;
        activePlayerId = reattachedId;
        return;
      }
      // Fallback: if grace slot expired but room still exists with space, rejoin directly
      if (room.mode !== 'solo' && !room.isFull()) {
        const pid = room.addPlayer(ws, msg.name, { clientId: msg.clientId, remoteIp });
        if (pid) {
          activeRoom = room;
          activePlayerId = pid;
          return;
        }
      }
      ws.send(
        JSON.stringify({
          type: 'room:error',
          code: 'NOT_FOUND',
          roomCode: normalizedCode,
          message: `Could not resume session "${normalizedCode}".`,
        })
      );
      return;
    }

    if (msg.type === 'room:save_and_quit') {
      const savedWorld =
        activeRoom && activePlayerId && activeRoom.mode === 'solo'
          ? activeRoom.exportSavedWorld(activePlayerId)
          : undefined;
      leaveCurrentRoom(false);
      ws.send(JSON.stringify({ type: 'room:saved_and_left', savedWorld }));
      return;
    }

    if (msg.type === 'room:join') {
      leaveCurrentRoom(false);
      const normalizedCode = (msg.roomCode || '').trim().toUpperCase();
      const room = rooms.get(normalizedCode);
      if (!room) {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            code: 'NOT_FOUND',
            roomCode: normalizedCode,
            message: `Room "${normalizedCode}" was not found. Check the code or create a new world.`,
          })
        );
        return;
      }
      if (room.mode === 'solo') {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            code: 'NOT_FOUND',
            roomCode: normalizedCode,
            message: `Room "${normalizedCode}" is a private Single Player world.`,
          })
        );
        return;
      }
      if (room.isBanned(msg.name, msg.clientId, remoteIp)) {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            code: 'BANNED',
            roomCode: normalizedCode,
            message: `You are banned from "${room.roomName}" (${normalizedCode}).`,
          })
        );
        return;
      }
      if (room.hasPassword) {
        if (!msg.password || !msg.password.trim()) {
          ws.send(
            JSON.stringify({
              type: 'room:error',
              code: 'PASSWORD_REQUIRED',
              roomCode: normalizedCode,
              message: `Room "${normalizedCode}" is password-protected.`,
            })
          );
          return;
        }
        if (!room.verifyPassword(msg.password)) {
          ws.send(
            JSON.stringify({
              type: 'room:error',
              code: 'INVALID_PASSWORD',
              roomCode: normalizedCode,
              message: 'Incorrect room password. Please try again.',
            })
          );
          return;
        }
      }
      if (room.isFull()) {
        ws.send(
          JSON.stringify({
            type: 'room:error',
            code: 'FULL',
            roomCode: normalizedCode,
            message: `Room "${normalizedCode}" already has ${room.maxPlayers}/${room.maxPlayers} survivors.`,
          })
        );
        return;
      }
      const pid = room.addPlayer(ws, msg.name, { clientId: msg.clientId, remoteIp });
      if (pid) {
        activeRoom = room;
        activePlayerId = pid;
      }
      return;
    }

    if (msg.type === 'room:quick_join') {
      leaveCurrentRoom(false);
      let targetRoom: GameRoom | undefined;
      for (const r of rooms.values()) {
        if (
          (r.mode === 'public' || r.mode === 'lan') &&
          !r.hasPassword &&
          !r.isFull() &&
          !r.isBanned(msg.name, msg.clientId, remoteIp)
        ) {
          targetRoom = r;
          break;
        }
      }
      if (!targetRoom) {
        const code = generateRoomCode();
        targetRoom = new GameRoom(code, { mode: 'public', hostName: msg.name });
        rooms.set(code, targetRoom);
      }
      const pid = targetRoom.addPlayer(ws, msg.name, { clientId: msg.clientId, remoteIp });
      if (pid) {
        activeRoom = targetRoom;
        activePlayerId = pid;
      }
      return;
    }

    if (activeRoom && activePlayerId) {
      activeRoom.handleMessage(activePlayerId, msg);
      if (activeRoom.isEmpty() && !activeRoom.hasPendingReconnects()) {
        rooms.delete(activeRoom.code);
      }
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(true);
  });
});

// 20Hz authoritative simulation loop
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  for (const [code, room] of Array.from(rooms.entries())) {
    room.pruneExpiredDisconnects(now);
    if (room.isEmpty() && !room.hasPendingReconnects()) {
      rooms.delete(code);
      continue;
    }
    room.step(dt);
  }
}, 50);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: process.env.DISABLE_HMR === 'true' ? false : { server },
        ...(process.env.DISABLE_HMR === 'true' ? { hmr: false } : {}),
      },
      appType: 'spa',
    });
    if (process.env.DISABLE_HMR === 'true') {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result) return next();
          const patched = result.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              'transport.send = async () => {}; transport.invoke = async () => undefined; /* HMR disabled via DISABLE_HMR */'
            )
            .replace(
              'this.logger.error(err);',
              'if (!(err instanceof SendBeforeConnectError)) this.logger.error(err);'
            );
          res.setHeader('Cache-Control', 'no-cache');
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Nightfall Hollow server listening on port ${PORT}`);
  });
}

startServer();
