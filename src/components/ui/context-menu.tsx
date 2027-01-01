import * as React from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check, ChevronRight } from 'lucide-react';
import { shouldAllowNativeContextMenu } from '@/src/engine/contextMenuRegistry';
import { cn } from '@/src/lib/utils';

export const ContextMenuRoot = DropdownMenuPrimitive.Root;
export const ContextMenuAnchorTrigger = DropdownMenuPrimitive.Trigger;
export const ContextMenuPortal = DropdownMenuPrimitive.Portal;
export const ContextMenuSub = DropdownMenuPrimitive.Sub;

const guardSurfaceContextMenu = (e: React.MouseEvent<HTMLElement>) => {
  if (!shouldAllowNativeContextMenu(e.target)) {
    e.preventDefault();
  }
};

export const ContextMenuContent = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>
>(
  (
    {
      className,
      sideOffset = 2,
      collisionPadding = 8,
      onContextMenu,
      ...props
    },
    ref,
  ) => (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        ref={ref}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        onContextMenu={(e) => {
          guardSurfaceContextMenu(e);
          onContextMenu?.(e);
        }}
        className={cn(
          'z-[95] min-w-[204px] max-w-[276px] max-h-[calc(100vh-16px)] overflow-y-auto overflow-x-hidden rounded-none border border-[#343b48] bg-[#16191e]/98 p-1 text-[#e8ecf2] shadow-2xl shadow-black/75 outline-none backdrop-blur-md select-none',
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  ),
);
ContextMenuContent.displayName = 'ContextMenuContent';

export const ContextMenuSubContent = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubContent>
>(({ className, sideOffset = 2, collisionPadding = 8, onContextMenu, ...props }, ref) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.SubContent
      ref={ref}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      onContextMenu={(e) => {
        guardSurfaceContextMenu(e);
        onContextMenu?.(e);
      }}
      className={cn(
        'z-[96] min-w-[184px] max-w-[260px] max-h-[calc(100vh-16px)] overflow-y-auto overflow-x-hidden rounded-none border border-[#343b48] bg-[#16191e]/98 p-1 text-[#e8ecf2] shadow-2xl shadow-black/75 outline-none backdrop-blur-md select-none',
        className,
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
));
ContextMenuSubContent.displayName = 'ContextMenuSubContent';

export const ContextMenuItem = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & {
    tone?: 'default' | 'accent' | 'destructive';
    checked?: boolean;
  }
>(({ className, tone = 'default', checked, children, ...props }, ref) => (
  <DropdownMenuPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex w-full cursor-pointer select-none items-center justify-between gap-3 rounded-none border border-transparent px-2 py-1.5 text-[11px] font-medium outline-none transition-colors',
      'data-[disabled]:pointer-events-none data-[disabled]:cursor-default data-[disabled]:opacity-40',
      tone === 'destructive'
        ? 'text-[#fca5a5] data-[highlighted]:border-[#ef4444]/45 data-[highlighted]:bg-[#2b1a1a] data-[highlighted]:text-[#fecaca]'
        : tone === 'accent'
          ? 'text-[#bef264] data-[highlighted]:border-[#84cc16]/60 data-[highlighted]:bg-[#1c2418] data-[highlighted]:text-[#d9f99d]'
          : 'text-[#d5dce6] data-[highlighted]:border-[#343b48] data-[highlighted]:bg-[#242931] data-[highlighted]:text-[#f0f4f8]',
      checked &&
        'border-[#84cc16]/55 bg-[#1c2418] font-semibold text-[#bef264] shadow-[inset_2px_0_0_0_#84cc16]',
      className,
    )}
    {...props}
  >
    {children}
  </DropdownMenuPrimitive.Item>
));
ContextMenuItem.displayName = 'ContextMenuItem';

export const ContextMenuSubTrigger = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.SubTrigger
    ref={ref}
    className={cn(
      'relative flex w-full cursor-pointer select-none items-center justify-between gap-3 rounded-none border border-transparent px-2 py-1.5 text-[11px] font-medium text-[#d5dce6] outline-none transition-colors',
      'data-[highlighted]:border-[#343b48] data-[highlighted]:bg-[#242931] data-[highlighted]:text-[#f0f4f8]',
      'data-[state=open]:border-[#84cc16]/45 data-[state=open]:bg-[#1f252e] data-[state=open]:text-[#bef264]',
      'data-[disabled]:pointer-events-none data-[disabled]:cursor-default data-[disabled]:opacity-40',
      className,
    )}
    {...props}
  >
    {children}
    <ChevronRight className="ml-auto h-3 w-3 shrink-0 text-[#8f98a6]" />
  </DropdownMenuPrimitive.SubTrigger>
));
ContextMenuSubTrigger.displayName = 'ContextMenuSubTrigger';

export const ContextMenuSeparator = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-[#262b34]', className)}
    {...props}
  />
));
ContextMenuSeparator.displayName = 'ContextMenuSeparator';

export const ContextMenuLabel = React.forwardRef<
  React.ComponentRef<typeof DropdownMenuPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Label>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Label
    ref={ref}
    className={cn(
      'truncate px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#7c8796]',
      className,
    )}
    {...props}
  />
));
ContextMenuLabel.displayName = 'ContextMenuLabel';

export const ContextMenuCheckIcon: React.FC<{ checked?: boolean }> = ({ checked }) =>
  checked ? <Check className="h-3 w-3 shrink-0 text-[#a3e635]" aria-hidden="true" /> : null;
