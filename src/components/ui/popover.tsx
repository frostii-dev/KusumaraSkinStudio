import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { shouldAllowNativeContextMenu } from '@/src/engine/contextMenuRegistry';
import { cn } from '../../lib/utils';

const Popover = PopoverPrimitive.Root;
const PopoverTrigger = PopoverPrimitive.Trigger;
const PopoverAnchor = PopoverPrimitive.Anchor;

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = 'center', sideOffset = 8, onContextMenu, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      onContextMenu={(e) => {
        if (!shouldAllowNativeContextMenu(e.target)) {
          e.preventDefault();
        }
        onContextMenu?.(e);
      }}
      className={cn(
        'z-50 rounded-none border border-[#343b48] bg-[#16191e]/98 text-[#e8ecf2] shadow-2xl shadow-black/50 outline-none backdrop-blur-sm',
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
