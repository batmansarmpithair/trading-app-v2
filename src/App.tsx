import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { apiRequest, getApiToken } from './lib/apiClient';
import { AuthScreen } from './components/auth/AuthScreen';
import { LandingPage } from './components/landing/LandingPage';
import { KeeplinePage, KeeplineShell } from './components/layout/KeeplineShell';
import { DashboardView, type LiveInstrumentRow } from './components/keepline/DashboardView';
import { TradingDeskView } from './components/keepline/TradingDeskView';
import { PortfolioView } from './components/keepline/PortfolioView';
import { WatchlistView } from './components/keepline/WatchlistView';
import { CoursesView } from './components/keepline/CoursesView';
import { AdminPortalView } from './components/keepline/AdminPortalView';
import { ChartDrillsView } from './components/keepline/ChartDrillsView';
import {
  BacktestingView,
  StrategyLabView,
} from './components/keepline/StrategyBacktestView';
import { JournalView } from './components/keepline/JournalView';
import {
  CommunityView,
  GlobalChatView,
  ProfileView,
  type LiveChatWsEvent,
} from './components/keepline/ProgressionSocialView';
import { SettingsView } from './components/keepline/SettingsView';
import { EmailVerificationModal } from './components/keepline/EmailVerificationModal';
import { ParticleSystem } from './components/particles/ParticleSystem';
import type { MarketFeedStatus } from './server/types';

const PATH_TO_PAGE: Record<string, KeeplinePage> = {
  '/': 'dashboard',
  '/overview': 'dashboard',
  '/desk': 'trading',
  '/trading': 'trading',
  '/portfolio': 'portfolio',
  '/watchlist': 'watchlist',
  '/courses': 'courses',
  '/drills': 'drills',
  '/strategies': 'strategies',
  '/backtesting': 'backtesting',
  '/journal': 'journal',
  '/community': 'community',
  '/chat': 'chat',
  '/profile': 'profile',
  '/settings': 'settings',
  '/admin': 'admin',
};

const PAGE_TO_PATH: Record<KeeplinePage, string> = {
  dashboard: '/',
  trading: '/desk',
  portfolio: '/portfolio',
  watchlist: '/watchlist',
  courses: '/courses',
  drills: '/drills',
  strategies: '/strategies',
  backtesting: '/backtesting',
  journal: '/journal',
  community: '/community',
  chat: '/chat',
  profile: '/profile',
  settings: '/settings',
  admin: '/admin',
};

const KeeplineAuthenticatedApp: React.FC = () => {
  const { session, hydrating, pushIncomingNotifications } = useAuth();
  const [communityInitialTab, setCommunityInitialTab] = useState<
    'feed' | 'live_chat' | 'leaderboard'
  >(() => {
    if (
      typeof window !== 'undefined' &&
      window.location.pathname.toLowerCase() === '/leaderboards'
    ) {
      return 'leaderboard';
    }
    return 'feed';
  });
  const [activePage, setActivePage] = useState<KeeplinePage>(() => {
    if (typeof window !== 'undefined') {
      const normalized = window.location.pathname.toLowerCase();
      if (normalized === '/leaderboards') {
        window.history.replaceState(null, '', '/community');
        return 'community';
      }
      if (
        normalized === '/academy' ||
        normalized === '/achievements' ||
        normalized === '/missions'
      ) {
        window.history.replaceState(null, '', '/');
        return 'dashboard';
      }
      if (PATH_TO_PAGE[normalized]) {
        return PATH_TO_PAGE[normalized];
      }
      if (window.location.hash === '#settings') {
        return 'settings';
      }
    }
    return 'dashboard';
  });
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string>('BTC-USD');
  const [instruments, setInstruments] = useState<LiveInstrumentRow[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsAuthenticated, setWsAuthenticated] = useState(false);
  const [lastChatWsEvent, setLastChatWsEvent] = useState<LiveChatWsEvent | null>(null);
  const [leaderboardSignal, setLeaderboardSignal] = useState(0);
  const [unauthRoute, setUnauthRoute] = useState<'landing' | 'auth'>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash;
      const path = window.location.pathname;
      if (hash === '#login' || hash === '#register' || path === '/login') {
        return 'auth';
      }
    }
    return 'landing';
  });
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#register') {
      return 'register';
    }
    return 'login';
  });
  const wsRef = useRef<WebSocket | null>(null);

  const navigateToPage = useCallback((page: KeeplinePage) => {
    setActivePage(page);
    if (typeof window !== 'undefined') {
      const targetPath = PAGE_TO_PATH[page] ?? '/';
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const prevUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    const currUserId = session?.user.id ?? null;
    if (currUserId && prevUserIdRef.current !== currUserId) {
      if (
        typeof window !== 'undefined' &&
        (window.location.pathname === '/login' ||
          window.location.hash === '#login' ||
          window.location.hash === '#register')
      ) {
        setActivePage('dashboard');
        window.history.replaceState(null, '', '/');
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    }
    prevUserIdRef.current = currUserId;
  }, [session?.user.id]);

  useEffect(() => {
    if (!session || typeof document === 'undefined') return;
    const root = document.documentElement;
    const theme = session.settings.theme ?? 'dark';
    const accent = session.settings.accentColor ?? 'gold';
    const reduced =
      Boolean(session.settings.reducedMotion) ||
      session.settings.animationsEnabled === false;

    root.dataset.theme = theme;
    root.dataset.accent = accent;
    root.classList.toggle('keepline-light', theme === 'light');
    root.classList.toggle('keepline-reduced-motion', reduced);
  }, [
    session?.settings.theme,
    session?.settings.accentColor,
    session?.settings.reducedMotion,
    session?.settings.animationsEnabled,
  ]);

  const navigateToAuth = useCallback((initialMode: 'login' | 'register') => {
    setAuthInitialMode(initialMode);
    setUnauthRoute('auth');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', initialMode === 'register' ? '#register' : '#login');
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const navigateToLanding = useCallback(() => {
    setUnauthRoute('landing');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/');
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const sendWs = useCallback((payload: unknown): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  useEffect(() => {
    if (!session) return;

    void apiRequest<{ instruments: LiveInstrumentRow[] }>(
      '/api/trading/market/instruments'
    ).then((res) => setInstruments(res.instruments));

    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connectWs = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        setWsConnected(true);
        const token = getApiToken();
        if (token || session.wsTicket) {
          ws.send(
            JSON.stringify({
              type: 'chat_auth',
              token: token || undefined,
              wsTicket: session.wsTicket,
            })
          );
        }
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'chat_ping' }));
          }
        }, 25_000);
      };

      ws.onclose = () => {
        setWsConnected(false);
        setWsAuthenticated(false);
        if (wsRef.current === ws) wsRef.current = null;
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!disposed) {
          reconnectTimer = setTimeout(connectWs, 2500);
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (
            (msg.type === 'market_tick' || msg.type === 'market_health') &&
            Array.isArray(msg.quotes)
          ) {
            const quoteMap = new Map<string, Partial<LiveInstrumentRow>>(
              msg.quotes.map((q: LiveInstrumentRow) => [q.symbol, q])
            );
            setInstruments((prev) =>
              prev.map((inst) => {
                const next = quoteMap.get(inst.symbol);
                return next ? { ...inst, ...next } : inst;
              })
            );
          } else if (msg.type === 'connected') {
            if (msg.authenticated) {
              setWsAuthenticated(true);
            }
          } else if (msg.type === 'chat:auth_ok') {
            setWsAuthenticated(true);
            if (msg.presence) {
              setLastChatWsEvent({
                seq: Date.now() + Math.random(),
                type: 'chat:presence',
                payload: msg.presence,
              });
            }
          } else if (
            typeof msg.type === 'string' &&
            (msg.type.startsWith('chat:') || msg.type.startsWith('community:'))
          ) {
            setLastChatWsEvent({
              seq: Date.now() + Math.random(),
              type: msg.type,
              payload: msg,
            });
          } else if (msg.type === 'leaderboard:updated') {
            setLeaderboardSignal((n) => n + 1);
          } else if (
            msg.type === 'notification:new' &&
            Array.isArray(msg.notifications)
          ) {
            pushIncomingNotifications(msg.notifications);
          }
        } catch {
          // Ignore malformed frame
        }
      };
    };

    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      wsRef.current?.close();
    };
  }, [session?.user.id, session?.wsTicket]);

  const feedSummaryStatus: MarketFeedStatus = useMemo(() => {
    if (!wsConnected && instruments.length === 0) return 'RECONNECTING';
    if (instruments.some((i) => i.feedStatus === 'LIVE')) return 'LIVE';
    if (instruments.some((i) => i.feedStatus === 'RECONNECTING')) return 'RECONNECTING';
    if (instruments.some((i) => i.feedStatus === 'DELAYED')) return 'DELAYED';
    if (instruments.some((i) => i.feedStatus === 'STALE DATA')) return 'STALE DATA';
    if (instruments.some((i) => i.feedStatus === 'MARKET CLOSED')) return 'MARKET CLOSED';
    return wsConnected ? 'DATA UNAVAILABLE' : 'DISCONNECTED';
  }, [instruments, wsConnected]);

  if (hydrating) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#05080E] font-mono text-xs text-slate-400">
        Restoring encrypted Keepline session...
      </div>
    );
  }

  if (!session) {
    if (unauthRoute === 'auth') {
      return (
        <AuthScreen
          initialMode={authInitialMode}
          onBackToLanding={navigateToLanding}
        />
      );
    }
    return <LandingPage onNavigateAuth={navigateToAuth} />;
  }

  const isStaff = [
    'super_admin',
    'admin',
    'course_manager',
    'community_moderator',
    'support_staff',
    'moderator',
  ].includes(session.user.role);

  const particlesActive =
    activePage !== 'trading' &&
    activePage !== 'dashboard' &&
    !session.settings.reducedMotion &&
    session.settings.animationsEnabled !== false;

  return (
    <ParticleSystem
      colors={{
        gold: '#D4AF37',
        blue: '#5B8DEF',
        profit: '#10B981',
        loss: '#EF4444',
      }}
      density={session.settings.particleDensity}
      speed={0.9}
      interactionIntensity={0.8}
      ambientEnabled={particlesActive && session.settings.ambientParticles}
      cursorEffectEnabled={particlesActive && session.settings.cursorParticles}
    >
      <KeeplineShell
        activePage={activePage}
        onNavigate={navigateToPage}
        onOpenVerifyEmail={() => setVerifyModalOpen(true)}
        wsConnected={wsConnected}
        feedSummaryStatus={feedSummaryStatus}
      >
        {activePage === 'dashboard' && (
          <DashboardView
            instruments={instruments}
            wsConnected={wsConnected}
            onNavigate={navigateToPage}
            onOpenLeaderboard={() => {
              setCommunityInitialTab('leaderboard');
              navigateToPage('community');
            }}
            onSelectSymbolForDesk={(sym) => setSelectedSymbol(sym)}
          />
        )}
        {activePage === 'trading' && (
          <TradingDeskView
            selectedSymbol={selectedSymbol}
            onSelectSymbol={setSelectedSymbol}
            instruments={instruments}
          />
        )}
        {activePage === 'portfolio' && (
          <PortfolioView
            instruments={instruments}
            onOpenVerifyEmail={() => setVerifyModalOpen(true)}
          />
        )}
        {activePage === 'watchlist' && (
          <WatchlistView
            instruments={instruments}
            onOpenInDesk={(sym) => {
              setSelectedSymbol(sym);
              navigateToPage('trading');
            }}
          />
        )}
        {activePage === 'courses' && <CoursesView />}
        {activePage === 'drills' && <ChartDrillsView />}
        {activePage === 'strategies' && (
          <StrategyLabView
            instruments={instruments}
            onGoToBacktest={() => navigateToPage('backtesting')}
          />
        )}
        {activePage === 'backtesting' && (
          <BacktestingView instruments={instruments} />
        )}
        {activePage === 'journal' && <JournalView instruments={instruments} />}
        {activePage === 'community' && (
          <CommunityView
            initialTab={communityInitialTab}
            leaderboardSignal={leaderboardSignal}
            wsConnected={wsConnected}
            wsAuthenticated={wsAuthenticated}
            lastWsEvent={lastChatWsEvent}
            sendWs={sendWs}
          />
        )}
        {activePage === 'chat' && (
          <GlobalChatView
            wsConnected={wsConnected}
            wsAuthenticated={wsAuthenticated}
            lastWsEvent={lastChatWsEvent}
            sendWs={sendWs}
          />
        )}
        {activePage === 'profile' && <ProfileView />}
        {activePage === 'settings' && (
          <SettingsView onOpenVerifyEmail={() => setVerifyModalOpen(true)} />
        )}
        {activePage === 'admin' && isStaff && <AdminPortalView />}
      </KeeplineShell>

      <EmailVerificationModal
        open={verifyModalOpen}
        onClose={() => setVerifyModalOpen(false)}
      />
    </ParticleSystem>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <KeeplineAuthenticatedApp />
    </AuthProvider>
  );
}

