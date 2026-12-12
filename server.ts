import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

type RoomStatus = 'waiting' | 'countdown' | 'playing' | 'finished';

interface RacerLiveState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  driftSlip: number;
  speed: number;
  steerAngle: number;
  braking: boolean;
  boosting: boolean;
  totalProgress: number;
  lap: number;
}

interface RoomPlayer {
  id: string;
  slot: number;
  label: string;
  carId: string;
  ws: WebSocket;
  state: RacerLiveState;
  finished: boolean;
  finishRank: number | null;
  totalTimeMs: number | null;
  bestLapMs: number | null;
}

interface Room {
  code: string;
  hostId: string;
  status: RoomStatus;
  players: Map<string, RoomPlayer>;
  createdAt: number;
  nextFinishRank: number;
  broadcastTimer: ReturnType<typeof setInterval> | null;
}

const rooms = new Map<string, Room>();

function generateUniqueCode(): string {
  for (let i = 0; i < 200; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Math.floor(10000 + Math.random() * 90000));
}

function makePlayerId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function defaultLiveState(): RacerLiveState {
  return {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    driftSlip: 0,
    speed: 0,
    steerAngle: 0,
    braking: false,
    boosting: false,
    totalProgress: -0.03,
    lap: 1,
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoomPlayers(room: Room) {
  return Array.from(room.players.values())
    .sort((a, b) => a.slot - b.slot)
    .map((p) => ({
      id: p.id,
      slot: p.slot,
      label: p.label,
      carId: p.carId,
      isHost: p.id === room.hostId,
      finished: p.finished,
      finishRank: p.finishRank,
    }));
}

function broadcastRoomUpdate(room: Room): void {
  const payload = {
    type: 'room:update',
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    players: serializeRoomPlayers(room),
  };
  for (const player of room.players.values()) {
    sendJson(player.ws, payload);
  }
}

function stopRoomBroadcast(room: Room): void {
  if (room.broadcastTimer) {
    clearInterval(room.broadcastTimer);
    room.broadcastTimer = null;
  }
}

function startRoomBroadcast(room: Room): void {
  stopRoomBroadcast(room);
  room.broadcastTimer = setInterval(() => {
    if (room.status !== 'playing' && room.status !== 'countdown') return;
    const states = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      slot: p.slot,
      carId: p.carId,
      ...p.state,
      finished: p.finished,
      finishRank: p.finishRank,
    }));
    const msg = JSON.stringify({ type: 'race:states', states });
    for (const player of room.players.values()) {
      if (player.ws.readyState === WebSocket.OPEN) {
        player.ws.send(msg);
      }
    }
  }, 40); // 25Hz authoritative state broadcast
}

function reassignSlots(room: Room): void {
  let idx = 0;
  for (const player of room.players.values()) {
    player.slot = idx;
    player.label = `اللاعب ${idx + 1}`;
    idx++;
  }
}

function removePlayerFromRoom(playerId: string, roomCode: string | null): void {
  if (!roomCode) return;
  const room = rooms.get(roomCode);
  if (!room) return;

  room.players.delete(playerId);
  if (room.players.size === 0) {
    stopRoomBroadcast(room);
    rooms.delete(roomCode);
    return;
  }

  if (room.hostId === playerId) {
    const firstRemaining = room.players.values().next().value as RoomPlayer | undefined;
    if (firstRemaining) {
      room.hostId = firstRemaining.id;
    }
  }
  if (room.status === 'waiting') {
    reassignSlots(room);
  }
  broadcastRoomUpdate(room);
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use('/api', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, game: 'Remix Turbo 3D Car Racing', rooms: rooms.size });
  });

  app.get('/api/lan-info', (_req, res) => {
    const nets = os.networkInterfaces();
    const addresses: string[] = [];
    for (const entries of Object.values(nets)) {
      if (!entries) continue;
      for (const info of entries) {
        if (info.family === 'IPv4' && !info.internal) {
          addresses.push(info.address);
        }
      }
    }
    res.json({ port: PORT, addresses });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (IS_PROD) {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const clientId = makePlayerId();
    let activeRoomCode: string | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'room:create') {
        if (activeRoomCode) {
          removePlayerFromRoom(clientId, activeRoomCode);
        }
        const carId = typeof msg.carId === 'string' ? msg.carId : 'falcon';
        const code = generateUniqueCode();
        const player: RoomPlayer = {
          id: clientId,
          slot: 0,
          label: 'اللاعب 1',
          carId,
          ws,
          state: defaultLiveState(),
          finished: false,
          finishRank: null,
          totalTimeMs: null,
          bestLapMs: null,
        };
        const room: Room = {
          code,
          hostId: clientId,
          status: 'waiting',
          players: new Map([[clientId, player]]),
          createdAt: Date.now(),
          nextFinishRank: 1,
          broadcastTimer: null,
        };
        rooms.set(code, room);
        activeRoomCode = code;

        sendJson(ws, {
          type: 'room:created',
          code,
          playerId: clientId,
          hostId: room.hostId,
          status: room.status,
          players: serializeRoomPlayers(room),
        });
        return;
      }

      if (type === 'room:join') {
        const rawCode = String(msg.code || '').trim();
        const carId = typeof msg.carId === 'string' ? msg.carId : 'lightning';
        const room = rooms.get(rawCode);

        if (!room) {
          sendJson(ws, { type: 'room:error', message: 'الكود غير صحيح أو الغرفة غير موجودة' });
          return;
        }
        if (room.status !== 'waiting') {
          sendJson(ws, { type: 'room:error', message: 'السباق قد بدأ بالفعل في هذه الغرفة' });
          return;
        }
        if (room.players.size >= 4) {
          sendJson(ws, { type: 'room:error', message: 'الغرفة ممتلئة (الحد الأقصى 4 لاعبين)' });
          return;
        }

        if (activeRoomCode && activeRoomCode !== rawCode) {
          removePlayerFromRoom(clientId, activeRoomCode);
        }

        const slot = room.players.size;
        const player: RoomPlayer = {
          id: clientId,
          slot,
          label: `اللاعب ${slot + 1}`,
          carId,
          ws,
          state: defaultLiveState(),
          finished: false,
          finishRank: null,
          totalTimeMs: null,
          bestLapMs: null,
        };
        room.players.set(clientId, player);
        activeRoomCode = rawCode;

        sendJson(ws, {
          type: 'room:joined',
          code: room.code,
          playerId: clientId,
          hostId: room.hostId,
          status: room.status,
          players: serializeRoomPlayers(room),
        });
        broadcastRoomUpdate(room);
        return;
      }

      if (type === 'room:select_car' && activeRoomCode) {
        const room = rooms.get(activeRoomCode);
        const player = room?.players.get(clientId);
        if (!room || !player || room.status !== 'waiting') return;
        if (typeof msg.carId === 'string') {
          player.carId = msg.carId;
          broadcastRoomUpdate(room);
        }
        return;
      }

      if (type === 'room:start' && activeRoomCode) {
        const room = rooms.get(activeRoomCode);
        if (!room || room.hostId !== clientId) return;
        if (room.players.size < 2) {
          sendJson(ws, { type: 'room:error', message: 'يجب انضمام لاعب ثانٍ على الأقل لبدء السباق' });
          return;
        }
        room.status = 'playing';
        room.nextFinishRank = 1;
        for (const p of room.players.values()) {
          p.finished = false;
          p.finishRank = null;
          p.totalTimeMs = null;
          p.bestLapMs = null;
          p.state = defaultLiveState();
        }
        const payload = {
          type: 'race:start',
          code: room.code,
          players: serializeRoomPlayers(room),
        };
        for (const p of room.players.values()) {
          sendJson(p.ws, payload);
        }
        startRoomBroadcast(room);
        return;
      }

      if (type === 'room:rematch' && activeRoomCode) {
        const room = rooms.get(activeRoomCode);
        if (!room || room.hostId !== clientId) return;
        stopRoomBroadcast(room);
        room.status = 'waiting';
        room.nextFinishRank = 1;
        for (const p of room.players.values()) {
          p.finished = false;
          p.finishRank = null;
        }
        broadcastRoomUpdate(room);
        return;
      }

      if (type === 'room:leave' && activeRoomCode) {
        removePlayerFromRoom(clientId, activeRoomCode);
        activeRoomCode = null;
        return;
      }

      if (type === 'race:state' && activeRoomCode) {
        const room = rooms.get(activeRoomCode);
        const player = room?.players.get(clientId);
        if (!room || !player || room.status !== 'playing') return;

        player.state = {
          x: Number(msg.x) || 0,
          y: Number(msg.y) || 0,
          z: Number(msg.z) || 0,
          yaw: Number(msg.yaw) || 0,
          driftSlip: Number(msg.driftSlip) || 0,
          speed: Number(msg.speed) || 0,
          steerAngle: Number(msg.steerAngle) || 0,
          braking: Boolean(msg.braking),
          boosting: Boolean(msg.boosting),
          totalProgress: Number(msg.totalProgress) || 0,
          lap: Number(msg.lap) || 1,
        };
        return;
      }

      if (type === 'race:finish' && activeRoomCode) {
        const room = rooms.get(activeRoomCode);
        const player = room?.players.get(clientId);
        if (!room || !player) return;

        if (!player.finished) {
          player.finished = true;
          player.finishRank = room.nextFinishRank;
          room.nextFinishRank += 1;
          player.totalTimeMs = typeof msg.totalTimeMs === 'number' ? msg.totalTimeMs : null;
          player.bestLapMs = typeof msg.bestLapMs === 'number' ? msg.bestLapMs : null;
        }

        const allFinished = Array.from(room.players.values()).every((p) => p.finished);
        if (allFinished) {
          room.status = 'finished';
          stopRoomBroadcast(room);
        }

        const payload = {
          type: 'race:player_finished',
          playerId: clientId,
          finishRank: player.finishRank,
          players: serializeRoomPlayers(room),
          allFinished,
        };
        for (const p of room.players.values()) {
          sendJson(p.ws, payload);
        }
      }
    });

    ws.on('close', () => {
      removePlayerFromRoom(clientId, activeRoomCode);
      activeRoomCode = null;
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server, path: '/vite-hmr' },
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const url = req.originalUrl;
        const templatePath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(templatePath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
