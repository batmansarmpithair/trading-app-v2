import React from 'react';
import { FluidType } from '../ui/fluid-type';

interface LandingPageProps {
  onNavigateAuth: (initialMode: 'login' | 'register') => void;
}

const markCorners =
  'M-1.3 -45.5H9.4V-17.2A8.5 8.5 0 0 0 17.9 -8.7H46V2H11.7A13 13 0 0 1 -1.3 -11ZM1.3 45.5H-9.4V17.2A8.5 8.5 0 0 0 -17.9 8.7H-46V-2H-11.7A13 13 0 0 1 1.3 11Z';

const markDiagonal =
  'M-34.96 -42.04L42.04 34.96L34.96 42.04L-42.04 -34.96Z';

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigateAuth }) => {
  return (
    <main className="relative h-svh w-full overflow-hidden bg-[#000000] text-white">
      <FluidType
        lines={['KEEPLINE']}
        mark={{ paths: [markDiagonal], cut: markCorners }}
        aberration={50}
        spill={0}
        linger={1}
        swirl={1}
        scale={0.54}
        offsetY={-0.05}
        className="font-display font-bold tracking-[-0.04em]"
      />

      <div className="pointer-events-none absolute inset-x-0 top-[57svh] z-10 px-6 text-center">
        <div
          className="pointer-events-auto mx-auto inline-flex items-center justify-center gap-3"
          style={{ animation: 'kl-rise 1.1s cubic-bezier(0.22, 1, 0.36, 1) 0.4s both' }}
        >
          <style>{`@keyframes kl-rise { from { opacity: 0; transform: translateY(20px); } } @media (prefers-reduced-motion: reduce) { @keyframes kl-rise { from { opacity: 0; } } }`}</style>
          <button
            type="button"
            onClick={() => onNavigateAuth('register')}
            className="inline-flex items-center justify-center rounded-lg bg-[#F5F5F5] px-5 py-2.5 text-sm font-semibold text-[#080808] transition-colors hover:bg-white whitespace-nowrap shrink-0"
          >
            Sign Up
          </button>
          <button
            type="button"
            onClick={() => onNavigateAuth('login')}
            className="inline-flex items-center justify-center rounded-lg border border-white/20 bg-white/[0.04] px-5 py-2.5 text-sm font-medium text-white backdrop-blur-md transition-colors hover:border-white/35 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
          >
            Log In
          </button>
        </div>
      </div>
    </main>
  );
};
