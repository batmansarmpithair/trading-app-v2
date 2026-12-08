import React from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Briefcase,
  CandlestickChart,
  Compass,
  GraduationCap,
  MessageSquare,
} from 'lucide-react';
import type { CandlePoint } from '../../../server/types';
import { formatCurrency, formatPrice } from '../../../utils/format';
import type { KeeplinePage } from '../../layout/KeeplineShell';
import { CardContent, MiniCandleChart } from './CardContent';
import { FloatingCard } from './FloatingCard';
import type {
  CommunityPostRow,
  CourseCatalogRow,
  JournalSummaryPayload,
  LeaderboardEntryRow,
  LiveInstrumentRow,
  PortfolioPayload,
  UnreviewedTradeRow,
} from './overviewTypes';

interface WorkspaceCardsProps {
  primaryInstrument: LiveInstrumentRow | null;
  primaryCandles: CandlePoint[];
  candlesLoading: boolean;
  portfolio: PortfolioPayload | null;
  courses: CourseCatalogRow[];
  coursesLoaded: boolean;
  journal: JournalSummaryPayload | null;
  unreviewedTrades: UnreviewedTradeRow[];
  communityPosts: CommunityPostRow[];
  leaderboardEntries: LeaderboardEntryRow[];
  onNavigate: (page: KeeplinePage) => void;
  onOpenTradingDesk: (symbol?: string) => void;
  onOpenLeaderboard: () => void;
}

export const WorkspaceCards: React.FC<WorkspaceCardsProps> = ({
  primaryInstrument,
  primaryCandles,
  candlesLoading,
  portfolio,
  courses,
  coursesLoaded,
  journal,
  unreviewedTrades,
  communityPosts,
  leaderboardEntries,
  onNavigate,
  onOpenTradingDesk,
  onOpenLeaderboard,
}) => {
  const equity = portfolio?.snapshot.equity ?? 10000;
  const risk1Pct = equity * 0.01;
  const openPositions = portfolio?.openPositions ?? [];

  const publishedCourses = courses.filter((c) => c.status === 'published');

  return (
    <>
      {/* CARD A — TRADING DESK */}
      <FloatingCard id="ws-desk">
        <CardContent
          eyebrow="Trading Desk"
          accent="amber"
          rightSlot={<CandlestickChart className="h-4 w-4 text-[#D9D9D9]" />}
        >
          <div>
            <h3 className="font-display text-2xl font-semibold leading-tight text-[#F5F5F5]">
              Precision begins with the chart.
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#A5A5A5]">
              Execute paper orders with live multi-timeframe bars, drawing tools,
              and deterministic position sizing.
            </p>

            <div className="mt-4 rounded-xl border border-white/[0.12] bg-[#080808] p-3">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-mono font-semibold text-[#F5F5F5]">
                  {primaryInstrument?.symbol ?? 'BTC-USD'}
                </span>
                <span className="font-mono tabular-nums text-[#D9D9D9]">
                  {primaryInstrument?.price !== null &&
                  primaryInstrument?.price !== undefined
                    ? formatPrice(primaryInstrument.price)
                    : '—'}
                </span>
              </div>
              <MiniCandleChart
                candles={primaryCandles}
                loading={candlesLoading}
                height={100}
              />
              <div className="mt-2.5 flex items-center justify-between font-mono text-[11px] text-[#A5A5A5]">
                <span>1% Risk Budget</span>
                <span className="tabular-nums text-[#D9D9D9]">
                  {formatCurrency(risk1Pct)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenTradingDesk(primaryInstrument?.symbol)}
            className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[#F5F5F5] px-5 py-2 text-xs font-semibold text-[#080808] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
          >
            <span>Open Trading Desk</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </CardContent>
      </FloatingCard>

      {/* CARD B — PORTFOLIO */}
      <FloatingCard id="ws-portfolio">
        <CardContent
          eyebrow="Portfolio & Ledger"
          accent="blue"
          rightSlot={<Briefcase className="h-4 w-4 text-[#D9D9D9]" />}
        >
          <div>
            <h3 className="font-display text-2xl font-semibold leading-tight text-[#F5F5F5]">
              Every decision leaves a footprint.
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#A5A5A5]">
              Track live exposure, full execution fills, and risk-adjusted
              account trajectory over time.
            </p>

            <div className="mt-4 space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-2.5 text-xs">
                <span className="text-[#A5A5A5]">Current Equity</span>
                <span className="font-mono font-semibold tabular-nums text-[#F5F5F5]">
                  {formatCurrency(equity)}
                </span>
              </div>

              {openPositions.length > 0 ? (
                openPositions.slice(0, 2).map((pos) => (
                  <div
                    key={pos.id}
                    className="flex items-center justify-between rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-[#F5F5F5]">
                        {pos.symbol}
                      </span>
                      <span className="ml-2 font-mono text-[10px] uppercase text-[#D9D9D9]">
                        {pos.side}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-[#D9D9D9]">
                      {pos.qty} @ {formatPrice(pos.entryPrice)}
                    </span>
                  </div>
                ))
              ) : (
                <div className="rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-4 text-center text-xs text-[#A5A5A5]">
                  No open positions right now. Closed fills and ledger history
                  remain archived.
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('portfolio')}
            className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-[#202020] px-5 py-2 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-white/35 hover:bg-[#F5F5F5] hover:text-[#080808] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
          >
            <span>Explore Portfolio</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </CardContent>
      </FloatingCard>

      {/* CARD C — COURSES */}
      <FloatingCard id="ws-courses">
        <CardContent
          eyebrow="Structured Learning"
          accent="violet"
          rightSlot={<GraduationCap className="h-4 w-4 text-[#D9D9D9]" />}
        >
          <div>
            <h3 className="font-display text-2xl font-semibold leading-tight text-[#F5F5F5]">
              Build knowledge before taking risk.
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#A5A5A5]">
              Published curriculum covering market structure, execution rules,
              and risk preservation.
            </p>

            <div className="mt-4 space-y-2.5">
              {!coursesLoaded ? (
                <div className="rounded-xl border border-white/[0.12] bg-[#080808] px-4 py-6 text-center font-mono text-xs text-[#A5A5A5]">
                  Loading published courses...
                </div>
              ) : publishedCourses.length > 0 ? (
                publishedCourses.slice(0, 3).map((course) => (
                  <div
                    key={course.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[#F5F5F5]">
                        {course.title}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#A5A5A5]">
                        {course.moduleCount} modules · {course.lessonCount}{' '}
                        lessons
                      </div>
                    </div>
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#D9D9D9]" />
                  </div>
                ))
              ) : (
                <div className="rounded-xl border border-white/[0.12] bg-[#080808] px-4 py-6 text-center">
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#D9D9D9]">
                    Curriculum Empty
                  </div>
                  <p className="mt-1.5 text-xs text-[#A5A5A5]">
                    No courses have been published yet. Visit Courses when
                    curriculum modules are uploaded.
                  </p>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('courses')}
            className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-[#202020] px-5 py-2 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-white/35 hover:bg-[#F5F5F5] hover:text-[#080808] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
          >
            <span>Explore Courses</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </CardContent>
      </FloatingCard>

      {/* CARD D — JOURNAL */}
      <FloatingCard id="ws-journal">
        <CardContent
          eyebrow="Trading Journal"
          accent="amber"
          rightSlot={<Compass className="h-4 w-4 text-[#D9D9D9]" />}
        >
          <div>
            <h3 className="font-display text-2xl font-semibold leading-tight text-[#F5F5F5]">
              Understand every decision.
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#A5A5A5]">
              Review setup conviction, emotional state, and rule adherence
              alongside your settled executions.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.12] bg-[#080808] p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Journal Entries
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F5F5F5]">
                  {journal?.entries.length ?? 0}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.12] bg-[#080808] p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Unreviewed Fills
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#D9D9D9]">
                  {unreviewedTrades.length}
                </div>
              </div>

              <div className="col-span-2 flex items-center justify-between rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-2.5 text-xs">
                <span className="text-[#A5A5A5]">Plan Adherence</span>
                <span className="font-mono font-semibold tabular-nums text-[#D9D9D9]">
                  {journal?.analytics?.followedPlanPct !== undefined
                    ? `${journal.analytics.followedPlanPct.toFixed(0)}%`
                    : 'Log first review'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('journal')}
            className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-[#202020] px-5 py-2 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-white/35 hover:bg-[#F5F5F5] hover:text-[#080808] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
          >
            <span>Open Journal</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </CardContent>
      </FloatingCard>

      {/* CARD E — COMMUNITY */}
      <FloatingCard id="ws-community">
        <CardContent
          eyebrow="Community & Leaderboard"
          accent="blue"
          rightSlot={<MessageSquare className="h-4 w-4 text-[#D9D9D9]" />}
        >
          <div>
            <h3 className="font-display text-2xl font-semibold leading-tight text-[#F5F5F5]">
              Better traders grow through better conversations.
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#A5A5A5]">
              Share annotated setups and track risk-adjusted discipline across
              verified peer accounts.
            </p>

            <div className="mt-4 space-y-2.5">
              {communityPosts.length > 0 ? (
                communityPosts.slice(0, 2).map((post) => (
                  <div
                    key={post.id}
                    className="rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-2.5"
                  >
                    <div className="truncate text-xs font-medium text-[#F5F5F5]">
                      {post.title}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-[#A5A5A5]">
                      <span>@{post.authorHandle}</span>
                      <span>{post.setupTag}</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-3 text-center text-xs text-[#A5A5A5]">
                  No recent setup threads yet.
                </div>
              )}

              {leaderboardEntries.length > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-white/[0.12] bg-[#080808] px-3.5 py-2 text-xs">
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#D9D9D9]">
                    Top Ranked
                  </span>
                  <span className="font-mono text-[#F5F5F5]">
                    @{leaderboardEntries[0].handle} ·{' '}
                    {leaderboardEntries[0].winRate.toFixed(0)}% WR
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('community')}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-[#202020] px-4 py-2 text-xs font-semibold text-[#F5F5F5] transition-colors hover:border-white/35 hover:bg-[#F5F5F5] hover:text-[#080808] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
            >
              <span>Explore Community</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-white/[0.12] bg-[#080808] px-3.5 py-2 text-xs font-medium text-[#D9D9D9] transition-colors hover:border-white/30 hover:text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
            >
              Ranks
            </button>
          </div>
        </CardContent>
      </FloatingCard>
    </>
  );
};
