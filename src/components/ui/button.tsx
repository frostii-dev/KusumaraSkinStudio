import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-md text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16] focus-visible:ring-offset-1 focus-visible:ring-offset-[#121417] disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        default: 'bg-[#84cc16] text-[#0f1606] hover:bg-[#a3e635] font-semibold',
        secondary: 'bg-[#21252c] text-[#e8ecf2] border border-[#2b303a] hover:bg-[#2a2f38] hover:border-[#3a414e]',
        ghost: 'text-[#98a2b1] hover:bg-[#242931] hover:text-[#e8ecf2]',
        outline: 'border border-[#2b303a] bg-transparent text-[#e8ecf2] hover:bg-[#21252c] hover:border-[#3a414e]',
        destructive: 'bg-[#3b1c1c] text-[#fca5a5] border border-[#5c2626] hover:bg-[#4e2222]',
        tool: 'text-[#98a2b1] hover:bg-[#242931] hover:text-[#e8ecf2]',
        toolActive: 'bg-[#84cc16]/16 text-[#a3e635] border border-[#84cc16]/45',
      },
      size: {
        default: 'h-8 px-3',
        sm: 'h-7 px-2.5 text-[11px]',
        lg: 'h-9 px-4 text-sm',
        icon: 'h-8 w-8 p-0',
        iconSm: 'h-7 w-7 p-0',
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
