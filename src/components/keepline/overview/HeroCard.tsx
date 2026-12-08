import React from 'react';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { CardContent } from './CardContent';
import { FloatingCard } from './FloatingCard';

interface HeroCardProps {
  displayName: string;
  onOpenTradingDesk: () => void;
  onExploreKeepline: () => void;
}

export const HeroCard: React.FC<HeroCardProps> = ({
  displayName,
  onOpenTradingDesk,
  onExploreKeepline,
}) => {
  return (
    <FloatingCard id="hero">
      <CardContent
        eyebrow={`KEEPLINE · ${displayName}`}
        accent="amber"
        rightSlot={
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#A5A5A5]">
            Workspace Overview
          </span>
        }
      >
        <div className="my-auto max-w-2xl">
          <h1 className="font-display text-4xl font-semibold leading-[1.04] tracking-[-0.03em] text-[#F5F5F5] sm:text-[3.1rem] text-balance">
            <span className="block">Markets move fast.</span>
            <span className="mt-1 block text-[#D9D9D9]">
              Discipline compounds.
            </span>
          </h1>

          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#A5A5A5]">
            Real-time market intelligence, disciplined paper trading, and
            structured trading development in one workspace.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={onOpenTradingDesk}
              className="group inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F5F5F5] px-6 py-2.5 text-sm font-semibold text-[#080808] shadow-[0_14px_34px_-12px_rgba(255,255,255,0.28)] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
            >
              <span>Open Trading Desk</span>
              <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </button>

            <button
              type="button"
              onClick={onExploreKeepline}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/[0.12] bg-[#202020] px-6 py-2.5 text-sm font-medium text-[#F5F5F5] transition-colors hover:border-white/30 hover:bg-[#2a2a2a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
            >
              <span>Explore Keepline</span>
              <ArrowDown className="h-4 w-4 text-[#D9D9D9]" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.12] pt-4 font-mono text-[11px] text-[#A5A5A5]">
          <span>Scroll or click cards to orbit</span>
          <span>Live Feeds · Account Ledger · Workspace</span>
        </div>
      </CardContent>
    </FloatingCard>
  );
};
