import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/lib/utils';

const inputVariants = cva(
  'w-full rounded-none border border-[#2b303a] bg-[#121417] text-[#e8ecf2] placeholder:text-[#5c6675] transition-colors hover:border-[#3e4654] focus-visible:border-[#84cc16] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      size: {
        default: 'h-8 px-2.5 text-xs',
        sm: 'h-7 px-2 text-[11px]',
        xs: 'h-6 px-1.5 text-[11px]',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
);

export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'>,
    VariantProps<typeof inputVariants> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, size, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(inputVariants({ size }), className)}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
