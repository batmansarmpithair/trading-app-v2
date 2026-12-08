import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/apiClient';
import type { CandlePoint, Watchlist } from '../../server/types';
import type { KeeplinePage } from '../layout/KeeplineShell';
import { FinalCard } from './overview/FinalCard';
import { HeroCard } from './overview/HeroCard';
import { MarketCard } from './overview/MarketCard';
import { PerformanceCards } from './overview/PerformanceCard';
import { ScrollController } from './overview/ScrollController';
import { WorkspaceCards } from './overview/WorkspaceCard';
import type {
  CommunityPostRow,
  CourseCatalogRow,
  JournalSummaryPayload,
  LeaderboardEntryRow,
  LiveInstrumentRow,
  OverviewCardId,
  PortfolioPayload,
  SceneCheckpoint,
  UnreviewedTradeRow,
} from './overview/overviewTypes';

export type { LiveInstrumentRow };

interface DashboardViewProps {
  instruments: LiveInstrumentRow[];
  wsConnected?: boolean;
  onNavigate: (page: KeeplinePage) => void;
  onOpenLeaderboard?: () => void;
  onSelectSymbolForDesk: (symbol: string) => void;
}

interface CandleState {
  candles: CandlePoint[];
  loading: boolean;
  error: string | null;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  instruments,
  wsConnected = false,
  onNavigate,
  onOpenLeaderboard,
  onSelectSymbolForDesk,
}) => {
  const { session, logout } = useAuth();
  const osReducedMotion = useReducedMotion();
  const reducedMotion =
    Boolean(osReducedMotion) ||
    Boolean(session?.settings.reducedMotion) ||
    session?.settings.animationsEnabled === false;

  const [portfolio, setPortfolio] = useState<PortfolioPayload | null>(null);
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [portfolioLoading, setPortfolioLoading] = useState(true);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);

  const [courses, setCourses] = useState<CourseCatalogRow[]>([]);
  const [coursesLoaded, setCoursesLoaded] = useState(false);
  const [journal, setJournal] = useState<JournalSummaryPayload | null>(null);
  const [unreviewedTrades, setUnreviewedTrades] = useState<UnreviewedTradeRow[]>([]);
  const [communityPosts, setCommunityPosts] = useState<CommunityPostRow[]>([]);
  const [leaderboardEntries, setLeaderboardEntries] = useState<
    LeaderboardEntryRow[]
  >([]);

  const [candlesBySymbol, setCandlesBySymbol] = useState<
    Record<string, CandleState>
  >({});

  const jumpFnRef = useRef<((id: SceneCheckpoint['id']) => void) | null>(null);
  const handleBindJump = useCallback(
    (fn: (id: SceneCheckpoint['id']) => void) => {
      jumpFnRef.current = fn;
    },
    []
  );

  // Load authenticated portfolio, watchlists, courses, journal, community & leaderboard
  useEffect(() => {
    let active = true;

    const loadPrimary = async () => {
      try {
        const [p, w] = await Promise.all([
          apiRequest<PortfolioPayload>('/api/trading/portfolio'),
          apiRequest<{ watchlists: Watchlist[] }>('/api/trading/watchlists'),
        ]);
        if (!active) return;
        setPortfolio(p);
        setWatchlists(w.watchlists);
      } catch (err) {
        if (active) {
          setPortfolioError(
            err instanceof Error ? err.message : 'Unable to load portfolio.'
          );
        }
      } finally {
        if (active) setPortfolioLoading(false);
      }
    };

    const loadWorkspaceData = async () => {
      const [coursesRes, journalRes, unreviewedRes, communityRes, leaderRes] =
        await Promise.allSettled([
          apiRequest<{ courses: CourseCatalogRow[] }>('/api/courses'),
          apiRequest<JournalSummaryPayload>('/api/journal'),
          apiRequest<{ unreviewedTrades: UnreviewedTradeRow[] }>(
            '/api/journal/unreviewed-trades'
          ),
          apiRequest<{ posts: CommunityPostRow[] }>(
            '/api/community?limit=3&sort=recent'
          ),
          apiRequest<{ entries: LeaderboardEntryRow[] }>(
            '/api/leaderboards?category=risk_adjusted&period=all'
          ),
        ]);

      if (!active) return;
      if (coursesRes.status === 'fulfilled') {
        setCourses(coursesRes.value.courses);
      }
      setCoursesLoaded(true);

      if (journalRes.status === 'fulfilled') {
        setJournal(journalRes.value);
      }
      if (unreviewedRes.status === 'fulfilled') {
        setUnreviewedTrades(unreviewedRes.value.unreviewedTrades);
      }
      if (communityRes.status === 'fulfilled') {
        setCommunityPosts(communityRes.value.posts);
      }
      if (leaderRes.status === 'fulfilled') {
        setLeaderboardEntries(leaderRes.value.entries);
      }
    };

    void loadPrimary();
    void loadWorkspaceData();

    return () => {
      active = false;
    };
  }, []);

  // Select up to 4 watchlist instruments (user pinned first, fallback to verified live catalog)
  const marketSlots: (LiveInstrumentRow | null)[] = useMemo(() => {
    const map = new Map(instruments.map((i) => [i.symbol, i]));
    const pinned = (watchlists[0]?.items ?? [])
      .map((item) => map.get(item.symbol))
      .filter((x): x is LiveInstrumentRow => Boolean(x));

    const combined: LiveInstrumentRow[] = [...pinned];
    for (const inst of instruments) {
      if (combined.length >= 4) break;
      if (!combined.some((c) => c.symbol === inst.symbol)) {
        combined.push(inst);
      }
    }

    return [
      combined[0] ?? null,
      combined[1] ?? null,
      combined[2] ?? null,
      combined[3] ?? null,
    ];
  }, [instruments, watchlists]);

  const marketSymbolsKey = marketSlots
    .map((m) => m?.symbol ?? '')
    .filter(Boolean)
    .join(',');

  // Fetch verified 15M OHLC candles for each of the 4 Market Cards
  useEffect(() => {
    const symbols = marketSymbolsKey ? marketSymbolsKey.split(',') : [];
    if (symbols.length === 0) return;

    let active = true;
    setCandlesBySymbol((prev) => {
      const next = { ...prev };
      symbols.forEach((sym) => {
        if (!next[sym]) {
          next[sym] = { candles: [], loading: true, error: null };
        }
      });
      return next;
    });

    void Promise.allSettled(
      symbols.map((sym) =>
        apiRequest<{
          instrument: LiveInstrumentRow;
          candles: CandlePoint[];
          error?: string;
        }>(`/api/trading/market/candles/${encodeURIComponent(sym)}?timeframe=15M`)
      )
    ).then((results) => {
      if (!active) return;
      setCandlesBySymbol((prev) => {
        const next = { ...prev };
        results.forEach((res, idx) => {
          const sym = symbols[idx];
          if (res.status === 'fulfilled') {
            next[sym] = {
              candles: res.value.candles,
              loading: false,
              error: res.value.error ?? null,
            };
          } else {
            next[sym] = {
              candles: [],
              loading: false,
              error:
                res.reason instanceof Error
                  ? res.reason.message
                  : 'Unable to fetch OHLC bars.',
            };
          }
        });
        return next;
      });
    });

    return () => {
      active = false;
    };
  }, [marketSymbolsKey]);

  if (!session) return null;

  const handleOpenDesk = (symbol?: string) => {
    if (symbol) {
      onSelectSymbolForDesk(symbol);
    }
    onNavigate('trading');
  };

  const primaryMarket = marketSlots[0];
  const primaryCandleState = primaryMarket
    ? candlesBySymbol[primaryMarket.symbol]
    : undefined;

  return (
    <div className="relative w-full bg-[#080808] text-[#F5F5F5]">
      <ScrollController
        reducedMotion={reducedMotion}
        onBindJump={handleBindJump}
      >
        {/* SCENE 01 — Dominant Hero Card */}
        <HeroCard
          displayName={session.profile.displayName}
          onOpenTradingDesk={() => handleOpenDesk(primaryMarket?.symbol || 'BTC-USD')}
          onExploreKeepline={() => jumpFnRef.current?.('scene-02')}
        />

        {/* SCENE 02 — Curved Market Cards (real watchlist instruments + real OHLC bars) */}
        {marketSlots.map((inst, idx) => {
          const cardId = `market-${idx}` as OverviewCardId;
          const cState = inst ? candlesBySymbol[inst.symbol] : undefined;
          return (
            <MarketCard
              key={cardId}
              cardId={cardId}
              instrument={inst}
              candles={cState?.candles ?? []}
              candlesLoading={cState?.loading ?? false}
              candlesError={cState?.error ?? null}
              wsConnected={wsConnected}
              onOpenDeskForSymbol={(sym) => handleOpenDesk(sym)}
            />
          );
        })}

        {/* SCENE 03 — Trading Performance Trio */}
        <PerformanceCards
          portfolio={portfolio}
          loading={portfolioLoading}
          error={portfolioError}
          onOpenPortfolio={() => onNavigate('portfolio')}
          onOpenTradingDesk={() => handleOpenDesk()}
        />

        {/* SCENE 04 — Explore Keepline Workspace Cards A–E */}
        <WorkspaceCards
          primaryInstrument={primaryMarket}
          primaryCandles={primaryCandleState?.candles ?? []}
          candlesLoading={primaryCandleState?.loading ?? false}
          portfolio={portfolio}
          courses={courses}
          coursesLoaded={coursesLoaded}
          journal={journal}
          unreviewedTrades={unreviewedTrades}
          communityPosts={communityPosts}
          leaderboardEntries={leaderboardEntries}
          onNavigate={onNavigate}
          onOpenTradingDesk={(sym) => handleOpenDesk(sym)}
          onOpenLeaderboard={() =>
            onOpenLeaderboard ? onOpenLeaderboard() : onNavigate('community')
          }
        />

        {/* SCENE 05 — Final Composition Card */}
        <FinalCard
          displayName={session.profile.displayName}
          handle={session.profile.handle}
          onNavigate={onNavigate}
          onSignOut={() => void logout()}
        />
      </ScrollController>
    </div>
  );
};
