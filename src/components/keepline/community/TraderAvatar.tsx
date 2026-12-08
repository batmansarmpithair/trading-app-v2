import React, { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import type { UserRole } from '../../../server/types';

interface TraderAvatarProps {
  displayName?: string;
  handle?: string;
  avatarUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<TraderAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-14 w-14 text-base',
};

export const TraderAvatar: React.FC<TraderAvatarProps> = ({
  displayName,
  handle,
  avatarUrl,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const label = (displayName || handle || 'TR').trim();
  const initials = label.slice(0, 2).toUpperCase();

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={`${label} avatar`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full border border-white/[0.14] bg-[#202020] object-cover`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} flex shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-[#202020] font-semibold tracking-tight text-[#F5F5F5]`}
    >
      {initials}
    </div>
  );
};

export const TraderIdentityMeta: React.FC<{
  displayName: string;
  handle: string;
  verified?: boolean;
  role?: UserRole;
  onClick?: () => void;
}> = ({ displayName, handle, verified, role, onClick }) => {
  const isStaff =
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'community_moderator' ||
    role === 'moderator';

  const content = (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="truncate font-semibold text-[#F5F5F5] group-hover:underline">
        {displayName || handle}
      </span>
      {verified && (
        <BadgeCheck
          className="h-3.5 w-3.5 shrink-0 text-[#D9D9D9]"
          aria-label="Verified Keepline account"
        />
      )}
      {isStaff && (
        <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[#A5A5A5]">
          · {role === 'community_moderator' || role === 'moderator' ? 'MOD' : 'STAFF'}
        </span>
      )}
      <span className="truncate font-mono text-xs text-[#A5A5A5]">@{handle}</span>
    </span>
  );

  if (!onClick) {
    return content;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex min-w-0 max-w-full items-center text-left focus-visible:outline-none focus-visible:underline"
    >
      {content}
    </button>
  );
};

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}
