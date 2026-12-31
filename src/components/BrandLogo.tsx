import React, { useId } from 'react';
import { cn } from '../lib/utils';

interface BrandLogoProps {
  /** 'mark' shows only the emblem, 'compact' shows "Kusumara", 'full' shows "Kusumara Skin Studio", 'responsive' switches between both. */
  variant?: 'mark' | 'compact' | 'full' | 'responsive';
  size?: number;
  className?: string;
}

/**
 * Custom geometric voxel-K brand mark and wordmark for Kusumara Skin Studio.
 * Uses React useId() so multiple logo instances never collide on SVG gradient IDs.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'full',
  size = 22,
  className,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `k-bg-${uid}`;
  const spineId = `k-spine-${uid}`;
  const upperId = `k-upper-${uid}`;
  const lowerId = `k-lower-${uid}`;
  const pixelId = `k-pixel-${uid}`;

  return (
    <span className={cn('inline-flex items-center gap-2 select-none', className)}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#222731" />
            <stop offset="100%" stopColor="#13161b" />
          </linearGradient>
          <linearGradient id={spineId} x1="14" y1="13" x2="25" y2="51" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#a3e635" />
            <stop offset="100%" stopColor="#65a30d" />
          </linearGradient>
          <linearGradient id={upperId} x1="27" y1="22" x2="40" y2="33" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#bef264" />
            <stop offset="100%" stopColor="#84cc16" />
          </linearGradient>
          <linearGradient id={lowerId} x1="28" y1="33" x2="50" y2="51" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#84cc16" />
            <stop offset="100%" stopColor="#4d7c0f" />
          </linearGradient>
          <linearGradient id={pixelId} x1="39" y1="12" x2="51" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ecfccb" />
            <stop offset="55%" stopColor="#bef264" />
            <stop offset="100%" stopColor="#84cc16" />
          </linearGradient>
        </defs>

        <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#${bgId})`} />
        <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="13.25" stroke="#303846" strokeWidth="1.5" />
        <rect x="13.5" y="13" width="11" height="38" rx="2.5" fill={`url(#${spineId})`} />
        <path
          d="M27 25.5 C27 24.8 27.3 24.2 27.9 23.8 L34.6 19.6 C35.8 18.8 37.3 19.7 37.3 21.1 V24.5 L34.5 29.8 C34.1 30.5 33.4 31 32.5 31 H27 V25.5 Z"
          fill={`url(#${upperId})`}
        />
        <path
          d="M27 33.5 H36.4 C37.2 33.5 38 33.9 38.5 34.5 L49.6 47.6 C50.7 48.9 49.8 51 48 51 H38.8 C38 51 37.3 50.6 36.8 50 L27 38.4 V33.5 Z"
          fill={`url(#${lowerId})`}
        />
        <rect x="39" y="12" width="12.5" height="12.5" rx="2.5" fill={`url(#${pixelId})`} />
        <rect x="41.2" y="14.2" width="4" height="4" rx="1" fill="#ffffff" fillOpacity="0.45" />
      </svg>

      {variant === 'compact' && (
        <span className="font-[var(--font-display)] text-sm font-semibold tracking-tight text-[#e8ecf2] whitespace-nowrap">
          Kusumara
        </span>
      )}

      {variant === 'full' && (
        <span className="font-[var(--font-display)] text-sm font-semibold tracking-tight text-[#e8ecf2] whitespace-nowrap">
          Kusumara <span className="font-medium text-[#98a2b1]">Skin Studio</span>
        </span>
      )}

      {variant === 'responsive' && (
        <span className="font-[var(--font-display)] text-sm font-semibold tracking-tight text-[#e8ecf2] whitespace-nowrap">
          Kusumara
          <span className="hidden lg:inline font-medium text-[#98a2b1]"> Skin Studio</span>
        </span>
      )}
    </span>
  );
};
