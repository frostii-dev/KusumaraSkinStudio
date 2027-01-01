import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-none border text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16] focus-visible:ring-offset-1 focus-visible:ring-offset-[#121417] disabled:pointer-events-none disabled:opacity-40 active:translate-y-px',
  {
    variants: {
      variant: {
        default:
          'border-[#a3e635] bg-[#84cc16] text-[#0f1606] font-semibold hover:border-[#bef264] hover:bg-[#a3e635] active:bg-[#65a30d]',
        secondary:
          'border-[#2b303a] bg-[#21252c] text-[#e8ecf2] hover:border-[#3e4654] hover:bg-[#2a2f38] active:bg-[#1a1e24]',
        ghost:
          'border-transparent bg-transparent text-[#98a2b1] hover:border-[#2b303a] hover:bg-[#242931] hover:text-[#e8ecf2] active:bg-[#1c2026]',
        outline:
          'border-[#2b303a] bg-[#121417] text-[#e8ecf2] hover:border-[#3e4654] hover:bg-[#21252c] active:bg-[#1a1e24]',
        destructive:
          'border-[#7f1d1d] bg-[#3b1c1c] text-[#fca5a5] hover:border-[#ef4444]/60 hover:bg-[#4e2222] active:bg-[#2b1414]',
        tool:
          'border-transparent bg-transparent text-[#8f98a6] hover:border-[#2b303a] hover:bg-[#242931] hover:text-[#e8ecf2]',
        toolActive:
          'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]',
        chip:
          'border-[#2b303a] bg-[#14171c] text-[#98a2b1] hover:border-[#3e4654] hover:bg-[#1e232b] hover:text-[#e8ecf2]',
        chipActive:
          'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]',
      },
      size: {
        default: 'h-8 px-3 text-xs',
        sm: 'h-7 px-2.5 text-[11px]',
        xs: 'h-6 px-2 text-[10px]',
        lg: 'h-9 px-4 text-sm',
        icon: 'h-8 w-8 p-0',
        iconSm: 'h-7 w-7 p-0',
        iconXs: 'h-6 w-6 p-0',
        tool: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
