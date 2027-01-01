import * as React from 'react';
import { cn } from '@/src/lib/utils';

export const SegmentedGroup = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'flex items-center gap-0.5 rounded-none border border-[#2b303a] bg-[#121417] p-0.5',
      className,
    )}
    {...props}
  />
));
SegmentedGroup.displayName = 'SegmentedGroup';

export interface SegmentedButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  tone?: 'lime' | 'neutral';
  size?: 'xs' | 'sm' | 'md';
}

export const SegmentedButton = React.forwardRef<
  HTMLButtonElement,
  SegmentedButtonProps
>(({ className, selected = false, tone = 'lime', size = 'xs', ...props }, ref) => (
  <button
    ref={ref}
    type="button"
    className={cn(
      'inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] disabled:pointer-events-none disabled:opacity-40',
      size === 'xs' && 'h-5 px-1.5 text-[10px]',
      size === 'sm' && 'h-6 px-2 text-[11px]',
      size === 'md' && 'h-7 px-2.5 text-[11px]',
      selected
        ? tone === 'lime'
          ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
          : 'border-[#4a5568] bg-[#262c36] text-[#e8ecf2] font-semibold shadow-[inset_0_-2px_0_0_#98a2b1]'
        : 'border-transparent bg-transparent font-medium text-[#8f98a6] hover:border-[#2f3642] hover:bg-[#1e232b] hover:text-[#e8ecf2]',
      className,
    )}
    {...props}
  />
));
SegmentedButton.displayName = 'SegmentedButton';
