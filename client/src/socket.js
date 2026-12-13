import { reactive } from 'vue';
import { io } from 'socket.io-client';

// One shared Socket.IO connection. It is authenticated by the same httpOnly
// cookie as the REST API, so we connect only after login.
export const socket = io({ autoConnect: false, withCredentials: true });

export const connection = reactive({ connected: false });

socket.on('connect', () => (connection.connected = true));
socket.on('disconnect', () => (connection.connected = false));
socket.on('connect_error', () => (connection.connected = false));

export function connectSocket() {
  if (socket.connected) socket.disconnect();
  socket.connect();
}

export function disconnectSocket() {
  socket.disconnect();
}
