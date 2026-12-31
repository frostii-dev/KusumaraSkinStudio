import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

interface CollapsibleSectionProps {
  id?: string;
  title: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  className?: string;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  icon,
  badge,
  open,
  onToggle,
  children,
  className,
}) => {
  return (
    <section
      id={id}
      aria-label={title}
      className={cn('border-b border-[#2b303a] last:border-b-0', className)}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex h-9 w-full items-center justify-between gap-2 px-3 text-left transition-colors hover:bg-[#1f232a] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#84cc16]"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#687382]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#687382]" />
          )}
          {icon && <span className="shrink-0 text-[#8f98a6]">{icon}</span>}
          <span className="truncate text-[11px] font-semibold text-[#e8ecf2]">
            {title}
          </span>
        </span>
        {badge && <span className="shrink-0">{badge}</span>}
      </button>
      {open && <div className="px-3 pb-3 pt-1">{children}</div>}
    </section>
  );
};
