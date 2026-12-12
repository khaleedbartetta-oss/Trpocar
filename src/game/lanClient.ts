import { LanLobbyState, LanPlayerInfo, RemoteRacerState } from './types';

export interface LanClientCallbacks {
  onLobbyChange: (lobby: LanLobbyState) => void;
  onRaceStart: (players: LanPlayerInfo[]) => void;
  onRemoteStates: (states: RemoteRacerState[]) => void;
  onPlayerFinished: (data: {
    playerId: string;
    finishRank: number | null;
    players: LanPlayerInfo[];
    allFinished: boolean;
  }) => void;
}

export function normalizeWsServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    const isLocalHost = /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
      candidate,
    );
    candidate = `${isLocalHost ? 'http' : 'https'}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    const wsProto = parsed.protocol === 'ws:' || parsed.protocol === 'http:' ? 'ws:' : 'wss:';
    return `${wsProto}//${parsed.host}/ws`;
  } catch {
    return null;
  }
}

export class LanClient {
  private ws: WebSocket | null = null;
  private callbacks: LanClientCallbacks;
  private pendingAction: (() => void) | null = null;
  private customWsUrl: string | null = null;

  private lobby: LanLobbyState = {
    connected: false,
    serverUrl: null,
    code: null,
    playerId: null,
    hostId: null,
    status: 'idle',
    players: [],
    error: null,
  };

  constructor(callbacks: LanClientCallbacks, initialServerUrl?: string | null) {
    this.callbacks = callbacks;
    if (initialServerUrl) {
      const normalized = normalizeWsServerUrl(initialServerUrl);
      if (normalized) {
        this.customWsUrl = normalized;
        this.lobby.serverUrl = normalized;
      }
    }
  }

  public getLobby(): LanLobbyState {
    return this.lobby;
  }

  public setServerUrl(rawUrl: string | null): boolean {
    let nextWsUrl: string | null = null;
    if (rawUrl && rawUrl.trim()) {
      nextWsUrl = normalizeWsServerUrl(rawUrl);
      if (!nextWsUrl) {
        this.emitLobby({ error: 'رابط السيرفر غير صالح. أدخل رابط اللعبة الصحيح.' });
        return false;
      }
    }

    if (this.customWsUrl === nextWsUrl && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.emitLobby({ error: null });
      return true;
    }

    if (this.lobby.code) {
      this.send({ type: 'room:leave' });
    }
    this.pendingAction = null;
    if (this.ws) {
      const oldSock = this.ws;
      this.ws = null;
      oldSock.onclose = null;
      oldSock.onerror = null;
      oldSock.close();
    }

    this.customWsUrl = nextWsUrl;
    this.emitLobby({
      connected: false,
      serverUrl: nextWsUrl,
      code: null,
      playerId: null,
      hostId: null,
      status: 'idle',
      players: [],
      error: null,
    });

    if (nextWsUrl) {
      this.ensureSocket();
    }
    return true;
  }

  public testConnection(): void {
    this.emitLobby({ error: null });
    this.ensureSocket();
  }

  private emitLobby(patch: Partial<LanLobbyState>): void {
    this.lobby = { ...this.lobby, ...patch };
    this.callbacks.onLobbyChange(this.lobby);
  }

  private resolveWsUrl(): string {
    if (this.customWsUrl) {
      return this.customWsUrl;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private ensureSocket(onOpenAction?: () => void): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      onOpenAction?.();
      return;
    }

    if (onOpenAction) {
      this.pendingAction = onOpenAction;
    }

    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }

    const wsUrl = this.resolveWsUrl();
    const sock = new WebSocket(wsUrl);
    this.ws = sock;

    sock.onopen = () => {
      if (this.ws !== sock) return;
      this.emitLobby({ connected: true, error: null });
      const act = this.pendingAction;
      this.pendingAction = null;
      act?.();
    };

    sock.onerror = () => {
      if (this.ws !== sock) return;
      this.pendingAction = null;
      this.emitLobby({
        connected: false,
        error: this.customWsUrl
          ? 'تعذر الاتصال بسيرفر Turbo 3D Car Racing. تأكد من استخدام رابط المشاركة العام (Shared App URL).'
          : 'تعذر الاتصال بخادم الغرفة. تأكد من الاتصال بالشبكة.',
      });
    };

    sock.onclose = () => {
      if (this.ws === sock) {
        this.ws = null;
      }
      this.emitLobby({ connected: false });
    };

    sock.onmessage = (ev) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(msg.type || '');

      if (type === 'room:created' || type === 'room:joined') {
        this.emitLobby({
          code: String(msg.code || ''),
          playerId: String(msg.playerId || ''),
          hostId: String(msg.hostId || ''),
          status: 'waiting',
          players: (msg.players as LanPlayerInfo[]) || [],
          error: null,
        });
      } else if (type === 'room:update') {
        const status = (msg.status as LanLobbyState['status']) || 'waiting';
        this.emitLobby({
          code: String(msg.code || ''),
          hostId: String(msg.hostId || ''),
          status,
          players: (msg.players as LanPlayerInfo[]) || [],
          error: null,
        });
      } else if (type === 'room:error') {
        this.emitLobby({ error: String(msg.message || 'حدث خطأ في الغرفة') });
      } else if (type === 'race:start') {
        const players = (msg.players as LanPlayerInfo[]) || [];
        this.emitLobby({ status: 'playing', players, error: null });
        this.callbacks.onRaceStart(players);
      } else if (type === 'race:states') {
        this.callbacks.onRemoteStates((msg.states as RemoteRacerState[]) || []);
      } else if (type === 'race:player_finished') {
        const players = (msg.players as LanPlayerInfo[]) || [];
        const allFinished = Boolean(msg.allFinished);
        this.emitLobby({
          status: allFinished ? 'finished' : this.lobby.status,
          players,
        });
        this.callbacks.onPlayerFinished({
          playerId: String(msg.playerId || ''),
          finishRank: typeof msg.finishRank === 'number' ? msg.finishRank : null,
          players,
          allFinished,
        });
      }
    };
  }

  public createRoom(carId: string): void {
    this.emitLobby({ error: null });
    this.ensureSocket(() => {
      this.send({ type: 'room:create', carId });
    });
  }

  public joinRoom(code: string, carId: string): void {
    const clean = code.trim();
    if (!clean) {
      this.emitLobby({ error: 'من فضلك أدخل الكود أولاً' });
      return;
    }
    this.emitLobby({ error: null });
    this.ensureSocket(() => {
      this.send({ type: 'room:join', code: clean, carId });
    });
  }

  public selectCar(carId: string): void {
    if (this.lobby.code) {
      this.send({ type: 'room:select_car', carId });
    }
  }

  public startRace(): void {
    if (this.lobby.code) {
      this.send({ type: 'room:start' });
    }
  }

  public requestRematch(): void {
    if (this.lobby.code) {
      this.send({ type: 'room:rematch' });
    }
  }

  public leaveRoom(): void {
    if (this.lobby.code) {
      this.send({ type: 'room:leave' });
    }
    this.emitLobby({
      code: null,
      playerId: null,
      hostId: null,
      status: 'idle',
      players: [],
      error: null,
    });
  }

  public sendRaceState(state: {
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
  }): void {
    this.send({ type: 'race:state', ...state });
  }

  public sendFinish(totalTimeMs: number, bestLapMs: number | null): void {
    this.send({ type: 'race:finish', totalTimeMs, bestLapMs });
  }

  private send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public dispose(): void {
    this.leaveRoom();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
