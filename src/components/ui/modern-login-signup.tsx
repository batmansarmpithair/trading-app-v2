import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ParticleDistortionCanvas } from '../auth/ParticleTypographyCanvas';

export interface ModernAuthShellProps {
  title: string;
  subtitle: string;
  logo?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
}

const DefaultBrandEmblem: React.FC = () => (
  <svg
    viewBox="-52 -52 104 104"
    className="h-5 w-5 text-white"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M-34.96 -42.04L42.04 34.96L34.96 42.04L-42.04 -34.96Z" />
    <path d="M-1.3 -45.5H9.4V-17.2A8.5 8.5 0 0 0 17.9 -8.7H46V2H11.7A13 13 0 0 1 -1.3 -11ZM1.3 45.5H-9.4V17.2A8.5 8.5 0 0 0 -17.9 8.7H-46V-2H-11.7A13 13 0 0 1 1.3 11Z" />
  </svg>
);

export const ModernAuthShell: React.FC<ModernAuthShellProps> = ({
  title,
  subtitle,
  logo,
  children,
  footer,
  onBack,
  backLabel = 'Back',
}) => {
  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-black px-4 py-10 text-white">
      {/* Full-viewport interactive particle distortion canvas (no app name) */}
      <ParticleDistortionCanvas />

      {/* Soft radial vignette keeping card readable without hiding edge distortion */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.72)_0%,rgba(0,0,0,0.22)_52%,rgba(0,0,0,0.04)_100%)]"
      />

      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="fixed left-5 top-5 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#262626] bg-[#121212]/80 px-3.5 py-1.5 text-xs font-medium text-neutral-300 backdrop-blur-md transition-colors hover:border-[#444] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{backLabel}</span>
        </button>
      )}

      {/* Centered dark modal card */}
      <div className="relative z-10 flex w-full max-w-[400px] flex-col items-center rounded-xl border border-[#242424] bg-[#121212]/90 p-7 shadow-[0_14px_48px_rgba(0,0,0,0.85)] backdrop-blur-md sm:p-8">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-[#333] bg-[#111]">
          {logo ?? <DefaultBrandEmblem />}
        </div>

        <h1 className="text-center font-display text-[1.35rem] font-semibold tracking-[-0.025em] text-white">
          {title}
        </h1>
        <p className="mt-1 mb-5 text-center text-[0.84rem] leading-relaxed text-[#888]">
          {subtitle}
        </p>

        <div className="w-full">{children}</div>

        {footer && <div className="mt-5 w-full">{footer}</div>}
      </div>
    </div>
  );
};

export interface ModernLoginSignupDemoProps {
  initialMode?: 'login' | 'signup';
  onSubmitLogin?: (data: { email: string; password: string }) => void | Promise<void>;
  onSubmitSignup?: (data: {
    displayName: string;
    email: string;
    password: string;
  }) => void | Promise<void>;
}

export default function ModernLoginSignup({
  initialMode = 'login',
  onSubmitLogin,
  onSubmitSignup,
}: ModernLoginSignupDemoProps) {
  const [isLogin, setIsLogin] = useState(initialMode === 'login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLogin) {
      void onSubmitLogin?.({ email, password });
    } else {
      void onSubmitSignup?.({ displayName, email, password });
    }
  };

  return (
    <ModernAuthShell
      title={isLogin ? 'Sign in to Account' : 'Sign up for Account'}
      subtitle={
        isLogin
          ? 'Sign in to access your workspace.'
          : 'Create a new account to get started.'
      }
      footer={
        <>
          <div className="mb-4 h-px w-full bg-[#222]" />
          <div className="text-center text-sm text-[#888]">
            {isLogin ? "Don't have an account? " : 'Already have an account? '}
            <button
              type="button"
              onClick={() => setIsLogin((v) => !v)}
              className="font-medium text-white hover:underline"
            >
              {isLogin ? 'Sign Up' : 'Sign In'}
            </button>
          </div>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex w-full flex-col gap-2.5">
        {!isLogin && (
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Full Name"
            className="w-full rounded-md border border-[#333] bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-[#666] outline-none transition-colors focus:border-[#666]"
          />
        )}
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@work-email.com"
          className="w-full rounded-md border border-[#333] bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-[#666] outline-none transition-colors focus:border-[#666]"
        />
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          className="w-full rounded-md border border-[#333] bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-[#666] outline-none transition-colors focus:border-[#666]"
        />
        <button
          type="submit"
          className="mt-1 w-full rounded-md bg-[#ededed] py-2.5 text-sm font-medium text-black transition-colors hover:bg-white"
        >
          {isLogin ? 'Continue with Email' : 'Sign Up with Email'}
        </button>
      </form>
    </ModernAuthShell>
  );
}
