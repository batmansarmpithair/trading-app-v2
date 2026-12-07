import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { apiRequest, setApiToken, setCsrfToken } from '../lib/apiClient';
import type {
  Notification,
  PaperAccount,
  UserProfile,
  UserRole,
  UserSettings,
} from '../server/types';

export interface AuthUserSummary {
  id: string;
  email: string;
  role: UserRole;
  status: string;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  mfaEnabled?: boolean;
  mutedUntil?: string;
  createdAt: string;
}

export interface ActiveSessionInfo {
  id: string;
  userAgent: string;
  rememberMe: boolean;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string;
}

export interface AuthSessionState {
  user: AuthUserSummary;
  profile: UserProfile;
  settings: UserSettings;
  account: PaperAccount;
  sessions: ActiveSessionInfo[];
  notifications: Notification[];
  wsTicket?: string;
  canClaimFirstAdmin: boolean;
  adminPasscodeConfigured: boolean;
}

interface AuthContextValue {
  session: AuthSessionState | null;
  hydrating: boolean;
  refreshMe: () => Promise<void>;
  rotateSession: () => Promise<void>;
  applyAuthResponse: (
    data: AuthSessionState & {
      token?: string;
      csrfToken?: string;
    }
  ) => void;
  pushIncomingNotifications: (items: Notification[]) => void;
  markNotificationLocal: (
    id: string | 'all',
    patch: Partial<Notification>
  ) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [session, setSession] = useState<AuthSessionState | null>(null);
  const [hydrating, setHydrating] = useState(true);

  const applyAuthResponse = useCallback(
    (
      data: AuthSessionState & {
        token?: string;
        csrfToken?: string;
        wsTicket?: string;
      }
    ) => {
      if (data.token) {
        setApiToken(data.token);
      }
      if (data.csrfToken) {
        setCsrfToken(data.csrfToken);
      }
      setSession({
        user: data.user,
        profile: data.profile,
        settings: data.settings,
        account: data.account,
        sessions: data.sessions,
        notifications: data.notifications,
        wsTicket: data.wsTicket,
        canClaimFirstAdmin: data.canClaimFirstAdmin,
        adminPasscodeConfigured: data.adminPasscodeConfigured,
      });
    },
    []
  );

  const refreshMe = useCallback(async () => {
    const data = await apiRequest<
      AuthSessionState & { csrfToken?: string; wsTicket?: string }
    >('/api/auth/me');
    if (data.csrfToken) {
      setCsrfToken(data.csrfToken);
    }
    setSession({
      user: data.user,
      profile: data.profile,
      settings: data.settings,
      account: data.account,
      sessions: data.sessions,
      notifications: data.notifications,
      wsTicket: data.wsTicket,
      canClaimFirstAdmin: data.canClaimFirstAdmin,
      adminPasscodeConfigured: data.adminPasscodeConfigured,
    });
  }, []);

  const rotateSession = useCallback(async () => {
    const data = await apiRequest<
      AuthSessionState & { token?: string; csrfToken?: string }
    >('/api/auth/rotate', { method: 'POST' });
    applyAuthResponse(data);
  }, [applyAuthResponse]);

  const pushIncomingNotifications = useCallback((items: Notification[]) => {
    if (!Array.isArray(items) || items.length === 0) return;
    setSession((prev) => {
      if (!prev) return prev;
      const existingIds = new Set(prev.notifications.map((n) => n.id));
      const fresh = items.filter((n) => n && n.id && !existingIds.has(n.id));
      if (fresh.length === 0) return prev;
      return {
        ...prev,
        notifications: [...fresh, ...prev.notifications].slice(0, 35),
      };
    });
  }, []);

  const markNotificationLocal = useCallback(
    (id: string | 'all', patch: Partial<Notification>) => {
      setSession((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          notifications: prev.notifications.map((n) =>
            id === 'all' || n.id === id ? { ...n, ...patch } : n
          ),
        };
      });
    },
    []
  );

  useEffect(() => {
    let active = true;
    void apiRequest<AuthSessionState & { csrfToken?: string }>('/api/auth/me')
      .then((data) => {
        if (!active) return;
        applyAuthResponse(data);
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
      })
      .finally(() => {
        if (active) setHydrating(false);
      });
    return () => {
      active = false;
    };
  }, [applyAuthResponse]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    setApiToken(null);
    setCsrfToken(null);
    setSession(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        hydrating,
        refreshMe,
        rotateSession,
        applyAuthResponse,
        pushIncomingNotifications,
        markNotificationLocal,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
