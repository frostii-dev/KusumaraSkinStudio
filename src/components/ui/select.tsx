import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { shouldAllowNativeContextMenu } from '@/src/engine/contextMenuRegistry';
import { cn } from '@/src/lib/utils';

export const Select = SelectPrimitive.Root;
export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

export interface SelectTriggerProps
  extends React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> {
  size?: 'xs' | 'sm' | 'default';
}

export const SelectTrigger = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Trigger>,
  SelectTriggerProps
>(({ className, size = 'xs', children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      'group inline-flex w-full items-center justify-between gap-1.5 rounded-none border border-[#2b303a] bg-[#121417] text-left font-medium text-[#e8ecf2] transition-colors',
      'hover:border-[#3e4654] hover:bg-[#1a1e24]',
      'focus-visible:border-[#84cc16] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
      'data-[state=open]:border-[#84cc16] data-[state=open]:ring-1 data-[state=open]:ring-[#84cc16]',
      'data-[placeholder]:text-[#8f98a6]',
      'disabled:cursor-not-allowed disabled:opacity-40',
      size === 'xs' && 'h-6 px-2 text-[10px]',
      size === 'sm' && 'h-7 px-2 text-[11px]',
      size === 'default' && 'h-8 px-2.5 text-xs',
      className,
    )}
    {...props}
  >
    <span className="min-w-0 flex-1 truncate">{children}</span>
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-3 w-3 shrink-0 text-[#8f98a6] transition-transform duration-150 group-data-[state=open]:rotate-180 group-data-[state=open]:text-[#a3e635]" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

export const SelectScrollUpButton = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn(
      'flex h-5 cursor-default items-center justify-center border-b border-[#262b34] bg-[#16191e] text-[#8f98a6]',
      className,
    )}
    {...props}
  >
    <ChevronUp className="h-3 w-3" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

export const SelectScrollDownButton = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn(
      'flex h-5 cursor-default items-center justify-center border-t border-[#262b34] bg-[#16191e] text-[#8f98a6]',
      className,
    )}
    {...props}
  >
    <ChevronDown className="h-3 w-3" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName;

export const SelectContent = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(
  (
    {
      className,
      children,
      position = 'popper',
      sideOffset = 4,
      collisionPadding = 8,
      onContextMenu,
      ...props
    },
    ref,
  ) => (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        ref={ref}
        position={position}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        onContextMenu={(e) => {
          if (!shouldAllowNativeContextMenu(e.target)) {
            e.preventDefault();
          }
          onContextMenu?.(e);
        }}
        className={cn(
          'relative z-[80] max-h-64 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-none border border-[#343b48] bg-[#16191e]/98 text-[#e8ecf2] shadow-2xl shadow-black/75 backdrop-blur-md',
          'data-[state=open]:animate-in data-[state=closed]:animate-out',
          className,
        )}
        {...props}
      >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          'max-h-56 overflow-y-auto p-1',
          position === 'popper' && 'w-full min-w-[var(--radix-select-trigger-width)]',
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

export const SelectItem = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex w-full cursor-pointer select-none items-center justify-between gap-2 rounded-none border border-transparent py-1.5 pl-2.5 pr-7 text-[11px] font-medium text-[#d5dce6] outline-none transition-colors',
      'data-[highlighted]:border-[#343b48] data-[highlighted]:bg-[#242931] data-[highlighted]:text-[#f0f4f8]',
      'data-[state=checked]:border-[#84cc16]/65 data-[state=checked]:bg-[#1c2418] data-[state=checked]:font-semibold data-[state=checked]:text-[#bef264] data-[state=checked]:shadow-[inset_2px_0_0_0_#84cc16]',
      'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
      className,
    )}
    {...props}
  >
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    <SelectPrimitive.ItemIndicator className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center text-[#a3e635]">
      <Check className="h-3 w-3" />
    </SelectPrimitive.ItemIndicator>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

export const SelectSeparator = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn('-mx-1 my-1 h-px bg-[#262b34]', className)}
    {...props}
  />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

export interface CustomSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface CustomSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: ReadonlyArray<CustomSelectOption>;
  placeholder?: string;
  ariaLabel: string;
  size?: 'xs' | 'sm' | 'default';
  disabled?: boolean;
  className?: string;
  contentClassName?: string;
  triggerTestId?: string;
  id?: string;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  size = 'xs',
  disabled = false,
  className,
  contentClassName,
  triggerTestId,
  id,
}) => (
  <Select value={value} onValueChange={onValueChange} disabled={disabled}>
    <SelectTrigger
      id={id}
      size={size}
      aria-label={ariaLabel}
      data-testid={triggerTestId}
      className={className}
    >
      <SelectValue placeholder={placeholder} />
    </SelectTrigger>
    <SelectContent className={contentClassName}>
      {options.map((opt) => (
        <SelectItem key={opt.value} value={opt.value} disabled={opt.disabled}>
          {opt.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
