import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken, refreshAccessToken } from '../api/client';
import { useAuth } from './auth';

const SocketContext = createContext<Socket | null>(null);

export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);

  useEffect(() => {
    if (!user) return;
    // `auth` as a function re-reads the current token on every (re)connect.
    const s = io({ path: '/socket.io', auth: (cb) => cb({ token: getAccessToken() }), transports: ['websocket', 'polling'] });
    s.on('connect_error', async (err) => {
      if (err.message === 'unauthorized' && (await refreshAccessToken())) s.connect();
    });
    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [user?.id]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

/** Subscribes to a socket event for the component's lifetime, always calling the latest handler. */
export function useSocketEvent<T = unknown>(event: string, handler: (payload: T) => void) {
  const socket = useSocket();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!socket) return;
    const fn = (p: T) => ref.current(p);
    socket.on(event, fn);
    return () => {
      socket.off(event, fn);
    };
  }, [socket, event]);
}

/** Joins a room (org/project) while mounted, re-joining after reconnects. */
export function useRoom(kind: 'org' | 'project', id: string | undefined) {
  const socket = useSocket();
  useEffect(() => {
    if (!socket || !id) return;
    const join = () => socket.emit(`${kind}:join`, id);
    join();
    socket.on('connect', join);
    return () => {
      socket.off('connect', join);
      socket.emit(`${kind}:leave`, id);
    };
  }, [socket, kind, id]);
}
