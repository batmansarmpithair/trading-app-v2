import React from 'react';
import { ArrowDownRight, ArrowUpRight, Clock } from 'lucide-react';
import type { CandlePoint, MarketFeedStatus } from '../../../server/types';
import {
  formatDataTimestamp,
  formatPct,
  formatPrice,
} from '../../../utils/format';
import { FeedStatusBadge } from '../FeedStatusBadge';
import { CardContent, MiniCandleChart } from './CardContent';
import { FloatingCard } from './FloatingCard';
import type { LiveInstrumentRow, OverviewCardId } from './overviewTypes';

interface MarketCardProps {
  cardId: OverviewCardId;
  instrument: LiveInstrumentRow | null;
  candles: CandlePoint[];
  candlesLoading: boolean;
  candlesError?: string | null;
  wsConnected: boolean;
  onOpenDeskForSymbol: (symbol: string) => void;
}

export function getEffectiveFeedStatus(
  inst: LiveInstrumentRow | null | undefined,
  wsConnected: boolean
): MarketFeedStatus {
  if (!inst) return 'DATA UNAVAILABLE';
  if (inst.feedStatus === 'LIVE' && !wsConnected) {
    return 'RECONNECTING';
  }
  return inst.feedStatus;
}

export const MarketCard: React.FC<MarketCardProps> = ({
  cardId,
  instrument,
  candles,
  candlesLoading,
  candlesError,
  wsConnected,
  onOpenDeskForSymbol,
}) => {
  const status = getEffectiveFeedStatus(instrument, wsConnected);
  const symbol = instrument?.symbol ?? 'UNAVAILABLE';
  const name = instrument?.name ?? 'Watchlist Slot Empty';
  const price = instrument?.price ?? candles[candles.length - 1]?.close ?? null;
  const changePct = instrument?.changePct ?? null;
  const isUp = (changePct ?? 0) >= 0;

  return (
    <FloatingCard id={cardId}>
      <CardContent
        eyebrow={instrument?.assetClass || 'Watchlist'}
        accent={
          cardId === 'market-3'
            ? 'amber'
            : cardId === 'market-1'
              ? 'violet'
              : 'blue'
        }
        rightSlot={<FeedStatusBadge status={status} compact />}
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate font-display text-2xl font-semibold text-[#F5F5F5]">
                {symbol}
              </h2>
              <p className="mt-0.5 truncate text-xs text-[#A5A5A5]">{name}</p>
            </div>

            <div className="shrink-0 text-right">
              <div className="font-mono text-2xl font-semibold tabular-nums text-[#F5F5F5]">
                {price !== null ? formatPrice(price) : '—'}
              </div>
              <div
                className={`mt-0.5 inline-flex items-center gap-0.5 font-mono text-xs tabular-nums ${
                  changePct === null
                    ? 'text-[#A5A5A5]'
                    : isUp
                      ? 'text-[#D9D9D9]'
                      : 'text-[#A5A5A5]'
                }`}
              >
                {changePct !== null ? (
                  <>
                    {isUp ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    <span>{formatPct(changePct)}</span>
                  </>
                ) : (
                  <span>Unavailable</span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-4">
            <MiniCandleChart
              candles={candles}
              loading={candlesLoading}
              unavailableReason={
                candlesError ||
                instrument?.sessionNote ||
                'No verified bars available.'
              }
              height={146}
            />
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.12] pt-3.5">
          <div className="flex items-center gap-1.5 truncate font-mono text-[10px] text-[#A5A5A5]">
            <Clock className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {formatDataTimestamp(instrument?.dataTimestamp)}
            </span>
          </div>

          {instrument && (
            <button
              type="button"
              onClick={() => onOpenDeskForSymbol(instrument.symbol)}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#202020] px-3.5 py-1.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-white/35 hover:bg-[#F5F5F5] hover:text-[#080808] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
            >
              <span>Trade</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </CardContent>
    </FloatingCard>
  );
};
