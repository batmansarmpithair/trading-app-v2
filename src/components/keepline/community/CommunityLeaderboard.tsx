import React, { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { TraderAvatar, TraderIdentityMeta } from './TraderAvatar';
import type { UserRole } from '../../../server/types';

interface LeaderboardRow {
  isSelf: boolean;
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  verified?: boolean;
  role?: UserRole;
  accountType?: string;
  tradesCount: number;
  winRate: number;
  realizedPnl: number;
  returnPct: number;
  maxDrawdownPct: number;
  slDisciplinePct: number;
  riskAdjustedScore: number;
  consistencyScore: number;
  disqualifiedReset: boolean;
}

export const CommunityLeaderboard: React.FC<{
  leaderboardSignal?: number;
  onOpenProfile?: (handle: string) => void;
}> = ({ leaderboardSignal = 0, onOpenProfile }) => {
  const [category, setCategory] = useState<
    'risk_adjusted' | 'profit' | 'return' | 'consistency'
  >('risk_adjusted');
  const [period, setPeriod] = useState<'today' | 'week' | 'month' | 'all'>('all');
  const [data, setData] = useState<{
    accountType?: string;
    selfHiddenByPrivacy?: boolean;
    selfInsufficientTrades?: boolean;
    eligibilityNote: string;
    entries: LeaderboardRow[];
  } | null>(null);

  useEffect(() => {
    void apiRequest<typeof data>(
      `/api/leaderboards?category=${category}&period=${period}`
    ).then(setData);
  }, [category, period, leaderboardSignal]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.1] pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="h-4 w-4 text-[#F5F5F5]" />
            <h3 className="text-base font-semibold text-[#F5F5F5]">
              Paper Trading Leaderboard
            </h3>
            <span className="font-mono text-xs text-[#A5A5A5]">
              · {data?.accountType ?? 'Paper Trading'} · Closed P&amp;L Only
            </span>
          </div>
          <p className="mt-1 text-xs text-[#A5A5A5]">
            {data?.eligibilityNote ??
              'Closed simulated paper trades only (unrealized P&L excluded).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#151515] p-1">
            {(
              [
                { id: 'today', label: 'Daily' },
                { id: 'week', label: 'Weekly' },
                { id: 'month', label: 'Monthly' },
                { id: 'all', label: 'All-Time' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  period === p.id
                    ? 'bg-[#202020] text-[#F5F5F5]'
                    : 'text-[#A5A5A5] hover:text-[#F5F5F5]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.1] bg-[#151515] p-1">
            {[
              { id: 'risk_adjusted' as const, label: 'Risk-Adjusted' },
              { id: 'profit' as const, label: 'Realized Profit' },
              { id: 'return' as const, label: '% Return' },
              { id: 'consistency' as const, label: 'Consistency' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  category === tab.id
                    ? 'bg-[#202020] text-[#F5F5F5]'
                    : 'text-[#A5A5A5] hover:text-[#F5F5F5]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {data?.selfHiddenByPrivacy && (
        <div className="rounded-xl border border-white/[0.14] bg-[#151515] px-4 py-3 text-xs text-[#D9D9D9]">
          Your account is excluded from public leaderboard rankings per Settings → Privacy.
        </div>
      )}

      {!data?.selfHiddenByPrivacy && data?.selfInsufficientTrades && (
        <div className="rounded-xl border border-white/[0.1] bg-[#151515] px-4 py-3 text-xs text-[#A5A5A5]">
          You have no closed paper trades in this period yet. Complete at least one closed trade in the Trading Desk to qualify.
        </div>
      )}

      <div className="rounded-xl border border-white/[0.12] bg-[#151515] p-5">
        {!data || data.entries.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#A5A5A5]">
            No eligible paper-trading accounts yet for this period.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.1] text-[#A5A5A5]">
                  <th className="py-2.5">Rank</th>
                  <th className="py-2.5">Trader</th>
                  <th className="py-2.5 text-right">Closed</th>
                  <th className="py-2.5 text-right">Realized P&amp;L</th>
                  <th className="py-2.5 text-right">Return</th>
                  <th className="py-2.5 text-right">Max DD</th>
                  <th className="py-2.5 text-right">Win Rate</th>
                  <th className="py-2.5 text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.entries.map((row, idx) => (
                  <tr
                    key={`${row.handle}-${idx}`}
                    className={
                      row.isSelf
                        ? 'bg-white/[0.05]'
                        : 'transition-colors hover:bg-white/[0.02]'
                    }
                  >
                    <td className="py-3 font-mono text-[#A5A5A5] tabular-nums">
                      #{idx + 1}
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(row.handle)}
                          className="shrink-0"
                        >
                          <TraderAvatar
                            displayName={row.displayName}
                            handle={row.handle}
                            avatarUrl={row.avatarUrl}
                            size="sm"
                          />
                        </button>
                        <div className="min-w-0">
                          <TraderIdentityMeta
                            displayName={row.displayName || row.handle}
                            handle={row.handle}
                            verified={row.verified}
                            role={row.role}
                            onClick={() => onOpenProfile?.(row.handle)}
                          />
                          {row.isSelf && (
                            <span className="ml-2 font-mono text-[10px] text-[#D9D9D9]">
                              (You)
                            </span>
                          )}
                          {row.disqualifiedReset && (
                            <span className="ml-2 font-mono text-[10px] text-red-400">
                              Reset Ineligible
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 text-right font-mono text-[#D9D9D9] tabular-nums">
                      {row.tradesCount}
                    </td>
                    <td
                      className={`py-3 text-right font-mono tabular-nums ${
                        row.realizedPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {row.realizedPnl >= 0 ? '+' : ''}${row.realizedPnl.toFixed(2)}
                    </td>
                    <td
                      className={`py-3 text-right font-mono tabular-nums ${
                        row.returnPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {row.returnPct >= 0 ? '+' : ''}
                      {row.returnPct}%
                    </td>
                    <td className="py-3 text-right font-mono text-[#D9D9D9] tabular-nums">
                      {row.maxDrawdownPct}%
                    </td>
                    <td className="py-3 text-right font-mono text-[#D9D9D9] tabular-nums">
                      {row.winRate}%
                    </td>
                    <td className="py-3 text-right font-mono font-semibold text-[#F5F5F5] tabular-nums">
                      {category === 'profit'
                        ? `$${row.realizedPnl.toFixed(2)}`
                        : category === 'return'
                          ? `${row.returnPct}%`
                          : category === 'consistency'
                            ? row.consistencyScore
                            : row.riskAdjustedScore}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
