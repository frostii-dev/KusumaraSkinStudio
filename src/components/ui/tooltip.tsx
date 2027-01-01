import * as React from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import {
  createTooltipState,
  tooltipActivatePending,
  tooltipBlur,
  tooltipDismissAll,
  tooltipFocus,
  tooltipPointerEnter,
  tooltipPointerLeave,
  type TooltipState,
} from '@/src/engine/tooltipController';
import { cn } from '@/src/lib/utils';

interface TooltipActionsValue {
  handleEnter: (id: string) => void;
  handleLeave: (id: string) => void;
  handleFocus: (id: string) => void;
  handleBlur: (id: string) => void;
  dismissAll: () => void;
}

const TooltipActiveContext = React.createContext<string | null>(null);
const TooltipActionsContext = React.createContext<TooltipActionsValue | null>(null);

interface TooltipItemContextValue {
  id: string;
  isOpen: boolean;
}

const TooltipItemContext = React.createContext<TooltipItemContextValue | null>(null);

export interface TooltipProviderProps {
  children: React.ReactNode;
  delayDuration?: number;
  skipDelayDuration?: number;
  disableHoverableContent?: boolean;
}

/**
 * Deterministic singleton tooltip coordinator.
 * Enforces a single active or pending owner ID so moving rapidly between adjacent
 * buttons immediately cancels stale timers and never displays another control's tooltip.
 */
export const TooltipProvider: React.FC<TooltipProviderProps> = ({
  children,
  delayDuration = 350,
}) => {
  const [state, setState] = React.useState<TooltipState>(() => createTooltipState());
  const stateRef = React.useRef<TooltipState>(state);
  const timerRef = React.useRef<number | null>(null);

  const commitState = React.useCallback((next: TooltipState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissAll = React.useCallback(() => {
    clearTimer();
    if (stateRef.current.activeId !== null || stateRef.current.pendingId !== null) {
      commitState(tooltipDismissAll());
    }
  }, [clearTimer, commitState]);

  const handleEnter = React.useCallback(
    (id: string) => {
      clearTimer();
      const { next, scheduleDelayFor } = tooltipPointerEnter(stateRef.current, id);
      commitState(next);
      if (scheduleDelayFor) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          commitState(tooltipActivatePending(stateRef.current, scheduleDelayFor));
        }, delayDuration);
      }
    },
    [clearTimer, commitState, delayDuration],
  );

  const handleLeave = React.useCallback(
    (id: string) => {
      if (stateRef.current.pendingId === id) {
        clearTimer();
      }
      const next = tooltipPointerLeave(stateRef.current, id);
      if (next !== stateRef.current) {
        commitState(next);
      }
    },
    [clearTimer, commitState],
  );

  const handleFocus = React.useCallback(
    (id: string) => {
      clearTimer();
      commitState(tooltipFocus(id));
    },
    [clearTimer, commitState],
  );

  const handleBlur = React.useCallback(
    (id: string) => {
      if (stateRef.current.pendingId === id) {
        clearTimer();
      }
      const next = tooltipBlur(stateRef.current, id);
      if (next !== stateRef.current) {
        commitState(next);
      }
    },
    [clearTimer, commitState],
  );

  React.useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissAll();
    };
    const onWindowDismiss = () => dismissAll();

    window.addEventListener('scroll', onWindowDismiss, true);
    window.addEventListener('resize', onWindowDismiss);
    window.addEventListener('blur', onWindowDismiss);
    window.addEventListener('pointerdown', onWindowDismiss, true);
    window.addEventListener('keydown', onEscape);

    return () => {
      clearTimer();
      window.removeEventListener('scroll', onWindowDismiss, true);
      window.removeEventListener('resize', onWindowDismiss);
      window.removeEventListener('blur', onWindowDismiss);
      window.removeEventListener('pointerdown', onWindowDismiss, true);
      window.removeEventListener('keydown', onEscape);
    };
  }, [clearTimer, dismissAll]);

  const actions = React.useMemo<TooltipActionsValue>(
    () => ({
      handleEnter,
      handleLeave,
      handleFocus,
      handleBlur,
      dismissAll,
    }),
    [handleEnter, handleLeave, handleFocus, handleBlur, dismissAll],
  );

  return (
    <TooltipActionsContext.Provider value={actions}>
      <TooltipActiveContext.Provider value={state.activeId}>
        <TooltipPrimitive.Provider
          delayDuration={delayDuration}
          skipDelayDuration={0}
          disableHoverableContent
        >
          {children}
        </TooltipPrimitive.Provider>
      </TooltipActiveContext.Provider>
    </TooltipActionsContext.Provider>
  );
};

export interface TooltipProps {
  children: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  delayDuration?: number;
  disableHoverableContent?: boolean;
}

export const Tooltip: React.FC<TooltipProps> = ({
  children,
  open: controlledOpen,
  disableHoverableContent = true,
}) => {
  const id = React.useId();
  const activeId = React.useContext(TooltipActiveContext);
  const actions = React.useContext(TooltipActionsContext);
  const isOpen = controlledOpen ?? activeId === id;

  React.useEffect(() => {
    return () => {
      // Ensure unmounted dynamic/conditional triggers never leave stale tooltip state
      actions?.handleLeave(id);
    };
  }, [id, actions]);

  const itemValue = React.useMemo<TooltipItemContextValue>(
    () => ({ id, isOpen }),
    [id, isOpen],
  );

  return (
    <TooltipItemContext.Provider value={itemValue}>
      <TooltipPrimitive.Root
        open={isOpen}
        disableHoverableContent={disableHoverableContent}
      >
        {children}
      </TooltipPrimitive.Root>
    </TooltipItemContext.Provider>
  );
};

export const TooltipTrigger = React.forwardRef<
  React.ComponentRef<typeof TooltipPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Trigger>
>(({ onPointerEnter, onPointerLeave, onFocus, onBlur, onPointerDown, ...props }, ref) => {
  const actions = React.useContext(TooltipActionsContext);
  const item = React.useContext(TooltipItemContext);

  return (
    <TooltipPrimitive.Trigger
      ref={ref}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        if (item && actions && e.pointerType !== 'touch') {
          actions.handleEnter(item.id);
        }
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        if (item && actions) {
          actions.handleLeave(item.id);
        }
      }}
      onFocus={(e) => {
        onFocus?.(e);
        if (item && actions && e.currentTarget.matches(':focus-visible')) {
          actions.handleFocus(item.id);
        }
      }}
      onBlur={(e) => {
        onBlur?.(e);
        if (item && actions) {
          actions.handleBlur(item.id);
        }
      }}
      onPointerDown={(e) => {
        onPointerDown?.(e);
        actions?.dismissAll();
      }}
      {...props}
    />
  );
});
TooltipTrigger.displayName = TooltipPrimitive.Trigger.displayName;

export const TooltipContent = React.forwardRef<
  React.ComponentRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(
  (
    {
      className,
      sideOffset = 6,
      collisionPadding = 8,
      avoidCollisions = true,
      updatePositionStrategy = 'always',
      sticky = 'always',
      ...props
    },
    ref,
  ) => (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        ref={ref}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        avoidCollisions={avoidCollisions}
        updatePositionStrategy={updatePositionStrategy}
        sticky={sticky}
        className={cn(
          'pointer-events-none z-[80] max-w-[240px] select-none rounded-none border border-[#343b48] bg-[#14171b]/98 px-2 py-1 text-[11px] font-medium leading-snug text-[#e8ecf2] shadow-xl shadow-black/50',
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  ),
);
TooltipContent.displayName = TooltipPrimitive.Content.displayName;

export const TooltipLabel: React.FC<{
  label: string;
  shortcut?: string;
  description?: string;
}> = ({ label, shortcut, description }) => (
  <span className="flex flex-col gap-0.5">
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span>{label}</span>
      {shortcut && (
        <kbd className="rounded-none border border-[#384152] bg-[#1e232b] px-1 py-px font-[var(--font-mono)] text-[9px] font-normal text-[#9fb0c8]">
          {shortcut}
        </kbd>
      )}
    </span>
    {description && (
      <span className="text-[10px] font-normal text-[#8f98a6]">{description}</span>
    )}
  </span>
);
