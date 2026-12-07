import React, { useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  Info,
  Layers,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import type {
  DeskWorkspacePreferences,
  OrderSide,
  PriceAlert,
  Trade,
  Watchlist,
} from '../../../server/types';
import { formatDataTimestamp, formatPct, formatPrice } from '../../../utils/format';
import type { LiveInstrumentRow } from '../DashboardView';
import { FeedStatusBadge } from '../FeedStatusBadge';

interface MarketDepthLevel {
  price: number;
  size: number;
  total: number;
}

interface MarketDepthSnapshot {
  symbol: string;
  supported: boolean;
  providerName: string;
  reason?: string;
  timestamp: string | null;
  bids: MarketDepthLevel[];
  asks: MarketDepthLevel[];
}

interface OptionalInfoDrawerProps {
  open: boolean;
  activeTab: DeskWorkspacePreferences['sidePanelTab'];
  onChangeTab: (tab: DeskWorkspacePreferences['sidePanelTab']) => void;
  onToggleRailTab: (tab: DeskWorkspacePreferences['sidePanelTab']) => void;
  onToggleExecutionPanel: () => void;
  executionPanelActive: boolean;
  onQuickTradeSide?: (side: OrderSide) => void;
  onClose: () => void;
  selectedSymbol: string;
  activeInst?: LiveInstrumentRow;
  instruments: LiveInstrumentRow[];
  onSelectSymbol: (symbol: string) => void;
  watchlists: Watchlist[];
  onToggleWatchlistSymbol: (watchlistId: string, symbol: string, inList: boolean) => Promise<void>;
  alerts: PriceAlert[];
  onCreateAlert: (condition: 'above' | 'below', targetPrice: number) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
  symbolTrades: Trade[];
  isFullscreen?: boolean;
}

export const OptionalInfoDrawer: React.FC<OptionalInfoDrawerProps> = ({
  open,
  activeTab,
  onChangeTab,
  onToggleRailTab,
  onToggleExecutionPanel,
  executionPanelActive,
  onQuickTradeSide,
  onClose,
  selectedSymbol,
  activeInst,
  instruments,
  onSelectSymbol,
  watchlists,
  onToggleWatchlistSymbol,
  alerts,
  onCreateAlert,
  onDeleteAlert,
  symbolTrades,
  isFullscreen = false,
}) => {
  const [search, setSearch] = useState('');
  const [depth, setDepth] = useState<MarketDepthSnapshot | null>(null);
  const [depthLoading, setDepthLoading] = useState(false);
  const [alertCond, setAlertCond] = useState<'above' | 'below'>('above');
  const [alertPrice, setAlertPrice] = useState('');

  const primaryWatchlist = watchlists[0];
  const wlSymbols = new Set(primaryWatchlist?.items.map((i) => i.symbol) ?? []);

  useEffect(() => {
    if (!open || activeTab !== 'depth') return;
    let cancelled = false;

    const loadDepth = async () => {
      setDepthLoading(true);
      try {
        const res = await apiRequest<MarketDepthSnapshot>(
          `/api/trading/market/depth/${encodeURIComponent(selectedSymbol)}`
        );
        if (!cancelled) setDepth(res);
      } catch {
        if (!cancelled) setDepth(null);
      } finally {
        if (!cancelled) setDepthLoading(false);
      }
    };

    void loadDepth();
    const timer = setInterval(loadDepth, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [open, activeTab, selectedSymbol]);

  const filteredInstruments = instruments.filter((inst) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      inst.symbol.toLowerCase().includes(q) ||
      inst.name.toLowerCase().includes(q)
    );
  });

  const maxBidTotal = Math.max(
    1,
    ...(depth?.bids.map((b) => b.total) ?? [1])
  );
  const maxAskTotal = Math.max(
    1,
    ...(depth?.asks.map((a) => a.total) ?? [1])
  );

  const rangeLow = activeInst?.low24h ?? null;
  const rangeHigh = activeInst?.high24h ?? null;
  const rangePct =
    rangeLow !== null &&
    rangeHigh !== null &&
    activeInst?.price !== null &&
    activeInst?.price !== undefined &&
    rangeHigh > rangeLow
      ? Math.max(
          0,
          Math.min(100, ((activeInst.price - rangeLow) / (rangeHigh - rangeLow)) * 100)
        )
      : null;

  const railTabs = [
    { id: 'watchlist', label: 'Watchlist & Details', icon: BookOpen },
    { id: 'depth', label: 'Orderbook Depth', icon: Layers },
    { id: 'alerts', label: 'Price Alerts', icon: Bell },
    { id: 'info', label: 'Symbol Info & Fills', icon: Info },
  ] as const;

  return (
    <>
      {/* Far-Right TradingView Utility Icon Rail (Desktop) */}
      <aside
        aria-label="Desk utility panels"
        className={`glass-panel pointer-events-auto fixed right-3 z-25 hidden w-10 flex-col items-center gap-1 rounded-xl py-1.5 lg:flex transition-all duration-150 ${
          isFullscreen ? 'top-[58px]' : 'top-[106px]'
        }`}
      >
        {railTabs.map((item) => {
          const Icon = item.icon;
          const isActive = open && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              onClick={() => onToggleRailTab(item.id)}
              className={`relative flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                isActive
                  ? 'border-[#D4AF37]/50 bg-[#D4AF37]/18 text-[#D4AF37]'
                  : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.id === 'alerts' && alerts.filter((a) => !a.triggered).length > 0 && (
                <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#D4AF37]" />
              )}
            </button>
          );
        })}

        <div className="my-0.5 h-px w-5 bg-white/[0.1]" />

        <button
          type="button"
          title="Toggle Order Execution Ticket"
          aria-label="Toggle Order Execution Ticket"
          onClick={onToggleExecutionPanel}
          className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
            executionPanelActive
              ? 'border-[#D4AF37]/50 bg-[#D4AF37]/18 text-[#D4AF37]'
              : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
      </aside>

      {open && (
        <aside
          className={`glass-panel pointer-events-auto fixed right-3 lg:right-[62px] z-25 flex w-[304px] max-w-[calc(100vw-24px)] flex-col rounded-xl ${
            isFullscreen
              ? 'top-[58px] max-h-[calc(100vh-120px)]'
              : 'top-[106px] max-h-[calc(100vh-168px)]'
          }`}
        >
          {/* Header + Tabs */}
          <div className="flex items-center justify-between border-b border-white/[0.08] px-3 py-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'watchlist', label: 'Watch', icon: BookOpen },
                  { id: 'depth', label: 'Depth', icon: Layers },
                  { id: 'alerts', label: 'Alerts', icon: Bell },
                  { id: 'info', label: 'Info', icon: Info },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onChangeTab(t.id)}
                    className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      activeTab === t.id
                        ? 'bg-[#D4AF37]/15 text-[#D4AF37]'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onClose}
              title="Close info drawer"
              className="rounded p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 text-xs">
            {activeTab === 'watchlist' && (
              <div className="space-y-2.5">
                <div className="glass-input flex items-center gap-2 rounded-lg px-2 py-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter instruments..."
                    className="w-full bg-transparent text-xs text-slate-100 outline-none"
                  />
                </div>

                {primaryWatchlist && (
                  <div className="flex items-center justify-between text-[10px] text-slate-300/80">
                    <span>Watchlist: {primaryWatchlist.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        void onToggleWatchlistSymbol(
                          primaryWatchlist.id,
                          selectedSymbol,
                          wlSymbols.has(selectedSymbol)
                        )
                      }
                      className="inline-flex items-center gap-1 text-[#D4AF37] hover:underline"
                    >
                      <Star
                        className={`h-3 w-3 ${
                          wlSymbols.has(selectedSymbol) ? 'fill-[#D4AF37]' : ''
                        }`}
                      />
                      <span>
                        {wlSymbols.has(selectedSymbol) ? 'Saved' : 'Add active'}
                      </span>
                    </button>
                  </div>
                )}

                {/* TradingView Table Header */}
                <div className="grid grid-cols-[1fr_auto_auto] gap-2 px-2 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Symbol</span>
                  <span className="text-right">Last</span>
                  <span className="w-14 text-right">Chg%</span>
                </div>

                <div className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
                  {filteredInstruments.map((inst) => {
                    const starred = wlSymbols.has(inst.symbol);
                    return (
                      <div
                        key={inst.symbol}
                        onClick={() => onSelectSymbol(inst.symbol)}
                        className={`grid cursor-pointer grid-cols-[1fr_auto_auto] items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors ${
                          inst.symbol === selectedSymbol
                            ? 'border-[#D4AF37]/45 bg-[#D4AF37]/15'
                            : 'glass-panel-subtle hover:border-white/[0.18] hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {primaryWatchlist && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onToggleWatchlistSymbol(
                                    primaryWatchlist.id,
                                    inst.symbol,
                                    starred
                                  );
                                }}
                                className="text-slate-500 hover:text-[#D4AF37]"
                              >
                                <Star
                                  className={`h-3 w-3 ${
                                    starred ? 'fill-[#D4AF37] text-[#D4AF37]' : ''
                                  }`}
                                />
                              </button>
                            )}
                            <span className="font-mono text-[11px] font-semibold text-white truncate">
                              {inst.symbol}
                            </span>
                          </div>
                          <div className="truncate pl-4 text-[10px] text-slate-400">
                            {inst.name}
                          </div>
                        </div>
                        <div className="text-right font-mono text-[11px] text-slate-100 tabular-nums">
                          {inst.price !== null ? `$${formatPrice(inst.price)}` : '—'}
                        </div>
                        <div
                          className={`w-14 text-right font-mono text-[10px] tabular-nums ${
                            inst.changePct === null
                              ? 'text-slate-500'
                              : inst.changePct >= 0
                                ? 'text-emerald-400'
                                : 'text-red-400'
                          }`}
                        >
                          {inst.changePct !== null
                            ? formatPct(inst.changePct)
                            : inst.feedStatus}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Split Quote & Key Stats Inspector Card (TradingView-style bottom half) */}
                {activeInst && (
                  <div className="glass-panel-subtle space-y-2.5 rounded-xl p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-white">
                            {activeInst.symbol}
                          </span>
                          <FeedStatusBadge status={activeInst.feedStatus} compact />
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          {activeInst.name} · {activeInst.assetClass}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-lg font-semibold text-white">
                        {activeInst.price !== null ? `$${formatPrice(activeInst.price)}` : '—'}
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          activeInst.changePct === null
                            ? 'text-slate-500'
                            : activeInst.changePct >= 0
                              ? 'text-emerald-400'
                              : 'text-red-400'
                        }`}
                      >
                        {activeInst.changePct !== null ? formatPct(activeInst.changePct) : '—'}
                      </span>
                    </div>

                    {rangePct !== null && rangeLow !== null && rangeHigh !== null && (
                      <div className="space-y-1">
                        <div className="flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                          <span>L ${formatPrice(rangeLow)}</span>
                          <span>24h Range</span>
                          <span>H ${formatPrice(rangeHigh)}</span>
                        </div>
                        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            style={{ width: `${rangePct}%` }}
                            className="h-full rounded-full bg-[#D4AF37]/80"
                          />
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 border-t border-white/[0.08] pt-2 font-mono text-[10px] tabular-nums">
                      <div className="text-slate-400">Volume</div>
                      <div className="text-right text-slate-200">{activeInst.volume ?? '—'}</div>
                      <div className="text-slate-400">Session</div>
                      <div className="truncate text-right text-slate-300">
                        {activeInst.providerName}
                      </div>
                    </div>

                    {onQuickTradeSide && (
                      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onQuickTradeSide('buy')}
                          className="rounded-lg border border-emerald-500/45 bg-emerald-500/18 py-1.5 font-mono text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/28"
                        >
                          Buy {selectedSymbol}
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickTradeSide('sell')}
                          className="rounded-lg border border-red-500/45 bg-red-500/18 py-1.5 font-mono text-[11px] font-semibold text-red-300 hover:bg-red-500/28"
                        >
                          Sell {selectedSymbol}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

        {activeTab === 'depth' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono font-semibold text-white">
                {selectedSymbol} Orderbook
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {depth?.providerName ?? (depthLoading ? 'Loading...' : 'Unavailable')}
              </span>
            </div>

            {!depth || !depth.supported ? (
              <div className="glass-panel-subtle rounded-lg p-3 text-[11px] leading-relaxed text-slate-300">
                {depth?.reason ||
                  'Real-time Level-2 orderbook depth is available for supported 24/7 Coinbase crypto spot markets.'}
              </div>
            ) : (
              <div className="space-y-2 font-mono text-[11px] tabular-nums">
                <div className="grid grid-cols-3 text-[10px] uppercase text-slate-400">
                  <span>Price</span>
                  <span className="text-right">Size</span>
                  <span className="text-right">Cum</span>
                </div>
                <div className="space-y-0.5">
                  {[...depth.asks].reverse().slice(0, 8).map((lvl, idx) => (
                    <div
                      key={`ask-${idx}`}
                      className="relative grid grid-cols-3 items-center px-1 py-0.5"
                    >
                      <div
                        style={{
                          width: `${Math.min(100, (lvl.total / maxAskTotal) * 100)}%`,
                        }}
                        className="absolute inset-y-0 right-0 bg-red-500/15"
                      />
                      <span className="relative text-red-400">
                        {formatPrice(lvl.price)}
                      </span>
                      <span className="relative text-right text-slate-200">
                        {lvl.size.toFixed(4)}
                      </span>
                      <span className="relative text-right text-slate-400">
                        {lvl.total.toFixed(3)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="border-y border-white/[0.1] py-1 text-center text-[11px] font-semibold text-[#D4AF37]">
                  Mid ${formatPrice(activeInst?.price)}
                </div>
                <div className="space-y-0.5">
                  {depth.bids.slice(0, 8).map((lvl, idx) => (
                    <div
                      key={`bid-${idx}`}
                      className="relative grid grid-cols-3 items-center px-1 py-0.5"
                    >
                      <div
                        style={{
                          width: `${Math.min(100, (lvl.total / maxBidTotal) * 100)}%`,
                        }}
                        className="absolute inset-y-0 right-0 bg-emerald-500/15"
                      />
                      <span className="relative text-emerald-400">
                        {formatPrice(lvl.price)}
                      </span>
                      <span className="relative text-right text-slate-200">
                        {lvl.size.toFixed(4)}
                      </span>
                      <span className="relative text-right text-slate-400">
                        {lvl.total.toFixed(3)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'alerts' && (
          <div className="space-y-3">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const p = Number(alertPrice);
                if (!Number.isFinite(p) || p <= 0) return;
                await onCreateAlert(alertCond, p);
                setAlertPrice('');
              }}
              className="glass-panel-subtle space-y-2 rounded-lg p-2.5"
            >
              <div className="font-semibold text-white">
                New Alert ({selectedSymbol})
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={alertCond}
                  onChange={(e) => setAlertCond(e.target.value as 'above' | 'below')}
                  className="glass-input rounded px-2 py-1 text-xs text-slate-200 outline-none focus:border-[#D4AF37]"
                >
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
                <input
                  type="number"
                  step="any"
                  required
                  value={alertPrice}
                  onChange={(e) => setAlertPrice(e.target.value)}
                  placeholder={
                    activeInst?.price ? formatPrice(activeInst.price) : 'Price'
                  }
                  className="glass-input rounded px-2 py-1 font-mono text-xs text-white outline-none focus:border-[#D4AF37]"
                />
              </div>
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-1 rounded-lg bg-[#D4AF37] py-1.5 text-xs font-semibold text-[#06090F]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Price Alert</span>
              </button>
            </form>

            <div className="space-y-1.5">
              {alerts.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-slate-400">
                  No price alerts armed.
                </div>
              ) : (
                alerts.map((al) => (
                  <div
                    key={al.id}
                    className="glass-panel-subtle flex items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-[11px]"
                  >
                    <div>
                      <div className="font-semibold text-white">
                        {al.symbol} {al.condition === 'above' ? '≥' : '≤'} $
                        {formatPrice(al.targetPrice)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {al.triggered ? 'Triggered' : 'Armed'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteAlert(al.id)}
                      className="rounded p-1 text-slate-400 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'info' && (
          <div className="space-y-3">
            <div className="glass-panel-subtle space-y-2 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-semibold text-white">
                  {selectedSymbol}
                </span>
                <FeedStatusBadge
                  status={activeInst?.feedStatus ?? 'DATA UNAVAILABLE'}
                  compact
                />
              </div>
              <div className="text-[11px] text-slate-300/80">
                {activeInst?.name} · {activeInst?.assetClass}
              </div>
              <div className="space-y-1 border-t border-white/[0.08] pt-2 font-mono text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-400">24h High</span>
                  <span className="text-slate-100">
                    {activeInst?.high24h !== null && activeInst?.high24h !== undefined
                      ? `$${formatPrice(activeInst.high24h)}`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">24h Low</span>
                  <span className="text-slate-100">
                    {activeInst?.low24h !== null && activeInst?.low24h !== undefined
                      ? `$${formatPrice(activeInst.low24h)}`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">24h Volume</span>
                  <span className="text-slate-100">{activeInst?.volume ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Feed Tier</span>
                  <span className="text-slate-100">{activeInst?.feedTier ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Provider</span>
                  <span className="text-slate-200">
                    {activeInst?.providerName ?? 'Unconfigured'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Timestamp</span>
                  <span className="text-slate-300">
                    {formatDataTimestamp(activeInst?.dataTimestamp)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Your Recent Fills ({selectedSymbol})
              </div>
              {symbolTrades.length === 0 ? (
                <div className="glass-panel-subtle rounded-lg p-2.5 text-[11px] text-slate-400">
                  No personal fills on {selectedSymbol} yet.
                </div>
              ) : (
                <div className="space-y-1 font-mono text-[11px] tabular-nums">
                  {symbolTrades.slice(0, 8).map((tr) => (
                    <div
                      key={tr.id}
                      className="glass-panel-subtle flex items-center justify-between rounded-lg px-2 py-1"
                    >
                      <span
                        className={
                          tr.side === 'buy' ? 'text-emerald-400' : 'text-red-400'
                        }
                      >
                        {tr.side.toUpperCase()} {tr.qty}
                      </span>
                      <span className="text-slate-100">${formatPrice(tr.price)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
          </div>
        </aside>
      )}
    </>
  );
};
