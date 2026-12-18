import { useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, session } from '../../lib/api';
import { AuthMeSchema } from '../../contracts/api';
import { Brand } from '../../components/ui';
import { AuthContext } from './useAuth';

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(() => Boolean(session.get()));

  useEffect(() => {
    const controller = new AbortController();
    if (session.get()) {
      api('/auth/me', { signal: controller.signal, schema: AuthMeSchema })
        .then(data => setUser(data.user))
        .catch(error => {
          if (error.name !== 'AbortError') {
            session.clear();
            qc.clear();
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setChecking(false);
        });
    }
    const expire = () => {
      session.clear();
      setUser(null);
      qc.clear();
    };
    window.addEventListener('helix:expired', expire);
    return () => {
      controller.abort();
      window.removeEventListener('helix:expired', expire);
    };
  }, [qc]);

  const authenticate = useCallback(
    ({ user: nextUser, token }) => {
      qc.clear();
      session.set(token);
      setUser(nextUser);
    },
    [qc],
  );

  const logout = useCallback(() => {
    session.clear();
    setUser(null);
    qc.clear();
  }, [qc]);

  if (checking) {
    return (
      <div className="boot-screen">
        <Brand />
        <span className="loading-line" />
        <p>Opening your workspace…</p>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, checking, authenticate, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
