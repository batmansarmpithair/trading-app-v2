import React from 'react';
import { ArrowUpRight, LogOut } from 'lucide-react';
import type { KeeplinePage } from '../../layout/KeeplineShell';
import { CardContent } from './CardContent';
import { FloatingCard } from './FloatingCard';

interface FinalCardProps {
  displayName: string;
  handle: string;
  onNavigate: (page: KeeplinePage) => void;
  onSignOut: () => void;
}

const SECTION_LINKS: { page: KeeplinePage; label: string }[] = [
  { page: 'portfolio', label: 'Portfolio' },
  { page: 'watchlist', label: 'Watchlists' },
  { page: 'courses', label: 'Courses' },
  { page: 'journal', label: 'Journal' },
  { page: 'community', label: 'Community' },
  { page: 'profile', label: 'Profile' },
  { page: 'settings', label: 'Settings' },
];

export const FinalCard: React.FC<FinalCardProps> = ({
  displayName,
  handle,
  onNavigate,
  onSignOut,
}) => {
  return (
    <FloatingCard id="final">
      <CardContent
        eyebrow="Final Composition"
        accent="blue"
        rightSlot={
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A5A5A5]">
            @{handle}
          </span>
        }
      >
        <div className="my-auto text-center">
          <h2 className="font-display text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-[#F5F5F5] sm:text-[2.75rem] text-balance">
            <span className="block">Trade with discipline.</span>
            <span className="mt-1 block text-[#D9D9D9]">
              Grow with evidence.
            </span>
          </h2>

          <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-[#A5A5A5]">
            Ready when you are, {displayName}. Every chart, journal reflection,
            and paper execution syncs across your Keepline workspace.
          </p>

          <div className="mt-7 flex justify-center">
            <button
              type="button"
              onClick={() => onNavigate('trading')}
              className="group inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F5F5F5] px-7 py-2.5 text-sm font-semibold text-[#080808] shadow-[0_16px_36px_-12px_rgba(255,255,255,0.28)] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
            >
              <span>Enter Trading Desk</span>
              <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.12] pt-4 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {SECTION_LINKS.map((item) => (
              <button
                key={item.page}
                type="button"
                onClick={() => onNavigate(item.page)}
                className="min-h-[32px] rounded px-1 font-medium text-[#A5A5A5] transition-colors hover:text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded px-1 font-mono text-[11px] text-[#A5A5A5] transition-colors hover:text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9D9D9]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </CardContent>
    </FloatingCard>
  );
};
