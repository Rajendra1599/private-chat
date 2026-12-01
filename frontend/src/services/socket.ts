import { io, Socket } from 'socket.io-client';
import { OWNER_TOKEN_KEY, RECIPIENT_TOKEN_KEY } from './api';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || '/';

export function createRoleSocket(role: 'owner' | 'recipient'): Socket {
  const token =
    role === 'owner'
      ? localStorage.getItem(OWNER_TOKEN_KEY)
      : sessionStorage.getItem(RECIPIENT_TOKEN_KEY);

  return io(SOCKET_URL, {
    withCredentials: true,
    auth: {
      role,
      ...(token ? { token } : {}),
    },
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
    transports: ['websocket', 'polling'],
  });
}
