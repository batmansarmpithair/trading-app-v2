import React from 'react';
import { ArrowUpRight, Briefcase, ShieldCheck } from 'lucide-react';
import { formatCurrency, formatPct } from '../../../utils/format';
import { CardContent, MiniEquityCurveChart } from './CardContent';
import { FloatingCard } from './FloatingCard';
import type { PortfolioPayload } from './overviewTypes';

interface PerformanceCardsProps {
  portfolio: PortfolioPayload | null;
  loading: boolean;
  error: string | null;
  onOpenPortfolio: () => void;
  onOpenTradingDesk: () => void;
}

export const PerformanceCards: React.FC<PerformanceCardsProps> = ({
  portfolio,
  loading,
  error,
  onOpenPortfolio,
  onOpenTradingDesk,
}) => {
  const snapshot = portfolio?.snapshot;
  const hasTrades = Boolean(
    portfolio &&
      (portfolio.trades.length > 0 || (snapshot?.closedTradesCount ?? 0) > 0)
  );

  const equity = snapshot?.equity ?? 10000;
  const initialBalance = snapshot?.account.initialBalance ?? 10000;
  const cashBalance = snapshot?.account.cashBalance ?? 10000;
  const buyingPower = snapshot?.buyingPower ?? cashBalance;
  const realizedPnl = snapshot?.account.realizedPnl ?? 0;
  const unrealizedPnl = snapshot?.unrealizedPnl ?? 0;
  const feesPaid = snapshot?.account.totalFeesPaid ?? 0;
  const winRate = snapshot?.winRate ?? 0;
  const closedTradesCount = snapshot?.closedTradesCount ?? 0;
  const openPositionsCount = snapshot?.openPositionsCount ?? 0;
  const returnPct =
    initialBalance > 0
      ? ((equity - initialBalance) / initialBalance) * 100
      : 0;

  return (
    <>
      {/* Execution Discipline Metrics */}
      <FloatingCard id="perf-stats">
        <CardContent eyebrow="Execution Ledger" accent="blue">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#F5F5F5]">
              Discipline Metrics
            </h3>
            <p className="mt-1 text-xs text-[#A5A5A5]">
              Calculated strictly from settled paper positions.
            </p>

            <div className="mt-6 space-y-4">
              <div className="flex items-baseline justify-between border-b border-white/[0.12] pb-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Win Rate
                </span>
                <span className="font-mono text-2xl font-semibold tabular-nums text-[#F5F5F5]">
                  {loading
                    ? '—'
                    : closedTradesCount > 0
                      ? `${winRate.toFixed(1)}%`
                      : '—'}
                </span>
              </div>

              <div className="flex items-baseline justify-between border-b border-white/[0.12] pb-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Closed Trades
                </span>
                <span className="font-mono text-2xl font-semibold tabular-nums text-[#F5F5F5]">
                  {loading ? '—' : closedTradesCount}
                </span>
              </div>

              <div className="flex items-baseline justify-between border-b border-white/[0.12] pb-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Open Positions
                </span>
                <span className="font-mono text-xl font-semibold tabular-nums text-[#D9D9D9]">
                  {loading ? '—' : openPositionsCount}
                </span>
              </div>

              <div className="flex items-baseline justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Total Fees
                </span>
                <span className="font-mono text-sm tabular-nums text-[#D9D9D9]">
                  {loading ? '—' : formatCurrency(feesPaid)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-white/[0.12] pt-3.5 text-[11px] text-[#A5A5A5]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#D9D9D9]" />
            <span>
              {snapshot?.hasStaleMarks
                ? 'One or more open marks delayed'
                : 'Verified mark-to-market integrity'}
            </span>
          </div>
        </CardContent>
      </FloatingCard>

      {/* Primary Trading Performance & Equity Curve */}
      <FloatingCard id="perf-main">
        <CardContent
          eyebrow="Authenticated Performance"
          accent="amber"
          rightSlot={
            <span className="font-mono text-xs tabular-nums text-[#D9D9D9]">
              {loading ? '—' : formatPct(returnPct)}
            </span>
          }
        >
          <div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A5A5A5]">
                  Portfolio Equity
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F5F5F5]">
                  {loading ? '—' : formatCurrency(equity)}
                </div>
              </div>

              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A5A5A5]">
                  Realized P&amp;L
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F5F5F5]">
                  {loading ? '—' : formatCurrency(realizedPnl, true)}
                </div>
              </div>

              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A5A5A5]">
                  Available Cash
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#D9D9D9]">
                  {loading ? '—' : formatCurrency(buyingPower)}
                </div>
              </div>
            </div>

            <div className="mt-5">
              {loading ? (
                <div className="flex h-[156px] items-center justify-center rounded-xl border border-white/[0.12] bg-[#080808] font-mono text-xs text-[#A5A5A5]">
                  Loading authenticated account ledger...
                </div>
              ) : error ? (
                <div className="flex h-[156px] items-center justify-center rounded-xl border border-white/[0.12] bg-[#202020] px-4 text-center text-xs text-[#F5F5F5]">
                  {error}
                </div>
              ) : hasTrades && (portfolio?.equityCurve.length ?? 0) >= 2 ? (
                <MiniEquityCurveChart
                  points={portfolio!.equityCurve}
                  height={156}
                />
              ) : (
                <div className="flex h-[156px] flex-col items-center justify-center rounded-xl border border-white/[0.12] bg-[#080808] px-6 text-center">
                  <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#D9D9D9]">
                    Starting Balance · {formatCurrency(initialBalance)}
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-[#F5F5F5]">
                    No trading history recorded yet.
                  </p>
                  <p className="mt-1 text-xs text-[#A5A5A5]">
                    Execute your first paper order to build a verified equity
                    curve.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.12] pt-4">
            <div className="font-mono text-[11px] tabular-nums text-[#A5A5A5]">
              Win rate:{' '}
              <span className="text-[#D9D9D9]">
                {closedTradesCount > 0 ? `${winRate.toFixed(1)}%` : '—'}
              </span>{' '}
              · {closedTradesCount} closed
            </div>

            <div className="flex items-center gap-2.5">
              {!hasTrades && (
                <button
                  type="button"
                  onClick={onOpenTradingDesk}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F5F5F5] px-4 py-1.5 text-xs font-semibold text-[#080808] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
                >
                  <span>Place First Trade</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onOpenPortfolio}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#202020] px-4 py-1.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-white/30 hover:bg-[#2a2a2a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
              >
                <Briefcase className="h-3.5 w-3.5 text-[#D9D9D9]" />
                <span>Explore Portfolio</span>
              </button>
            </div>
          </div>
        </CardContent>
      </FloatingCard>

      {/* Capital & Exposure */}
      <FloatingCard id="perf-cash">
        <CardContent eyebrow="Capital Allocation" accent="violet">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#F5F5F5]">
              Account Capital
            </h3>
            <p className="mt-1 text-xs text-[#A5A5A5]">
              Live buying power and open mark-to-market delta.
            </p>

            <div className="mt-6 space-y-4">
              <div className="flex items-baseline justify-between border-b border-white/[0.12] pb-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Available Cash
                </span>
                <span className="font-mono text-2xl font-semibold tabular-nums text-[#F5F5F5]">
                  {loading ? '—' : formatCurrency(buyingPower)}
                </span>
              </div>

              <div className="flex items-baseline justify-between border-b border-white/[0.12] pb-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Cash Balance
                </span>
                <span className="font-mono text-xl font-semibold tabular-nums text-[#D9D9D9]">
                  {loading ? '—' : formatCurrency(cashBalance)}
                </span>
              </div>

              <div className="flex items-baseline justify-between border-b border-white/[0.12] pb-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Unrealized P&amp;L
                </span>
                <span className="font-mono text-lg font-semibold tabular-nums text-[#D9D9D9]">
                  {loading ? '—' : formatCurrency(unrealizedPnl, true)}
                </span>
              </div>

              <div className="flex items-baseline justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#A5A5A5]">
                  Initial Balance
                </span>
                <span className="font-mono text-sm tabular-nums text-[#D9D9D9]">
                  {loading ? '—' : formatCurrency(initialBalance)}
                </span>
              </div>
            </div>
          </div>

          <div className="border-t border-white/[0.12] pt-3.5 font-mono text-[11px] text-[#A5A5A5]">
            Paper simulation ledger · Zero real funds
          </div>
        </CardContent>
      </FloatingCard>
    </>
  );
};
