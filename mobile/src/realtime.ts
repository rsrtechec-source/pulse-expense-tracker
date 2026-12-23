import { io, type Socket } from 'socket.io-client';
import { getApiServerOrigin } from './api';

export type RealtimeStatus = 'connected' | 'connecting' | 'disconnected';

let activeSocket: Socket | null = null;
let currentToken: string | null = null;

export function connectWorkspaceSocket(
  token: string,
  handlers: {
    onExpenseChanged: (payload: { event?: string; actorId?: string | number; actorName?: string }) => void;
    onStatusChange?: (status: RealtimeStatus) => void;
  },
): () => void {
  if (activeSocket && currentToken === token) {
    return () => {};
  }

  disconnectWorkspaceSocket();

  const origin = getApiServerOrigin();
  currentToken = token;
  handlers.onStatusChange?.('connecting');

  const socket = io(origin, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 10000,
    timeout: 15000,
  });

  socket.on('connect', () => {
    handlers.onStatusChange?.('connected');
  });

  socket.on('reconnect_attempt', () => {
    handlers.onStatusChange?.('connecting');
  });

  socket.on('disconnect', () => {
    handlers.onStatusChange?.('disconnected');
  });

  socket.on('connect_error', () => {
    handlers.onStatusChange?.('disconnected');
  });

  socket.on('expense:changed', (payload) => {
    handlers.onExpenseChanged(payload || {});
  });

  activeSocket = socket;

  return () => {
    if (activeSocket === socket) {
      disconnectWorkspaceSocket();
    }
  };
}

export function disconnectWorkspaceSocket(): void {
  if (activeSocket) {
    activeSocket.removeAllListeners();
    activeSocket.disconnect();
    activeSocket = null;
  }
  currentToken = null;
}

export function reconnectWorkspaceSocketIfNeeded(): void {
  if (activeSocket && !activeSocket.connected) {
    activeSocket.connect();
  }
}
