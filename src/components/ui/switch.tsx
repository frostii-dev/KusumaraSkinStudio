import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/src/lib/utils';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    className={cn(
      'peer inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-none border border-[#323844] bg-[#181b21] transition-colors duration-150 hover:border-[#465063] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16] disabled:cursor-not-allowed disabled:opacity-40 data-[state=checked]:border-[#a3e635] data-[state=checked]:bg-[#84cc16]',
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitive.Thumb
      className={cn(
        'pointer-events-none block h-3 w-3 rounded-none bg-[#98a2b1] transition-transform duration-150 data-[state=checked]:translate-x-[15px] data-[state=unchecked]:translate-x-[2px] data-[state=checked]:bg-[#0f1606]',
      )}
    />
  </SwitchPrimitive.Root>
));
Switch.displayName = SwitchPrimitive.Root.displayName;
