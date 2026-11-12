import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'

import { cn } from '@/lib/utils'

// The design's button, in its sizes: touch targets 44px and up.
const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 font-semibold whitespace-nowrap transition-[color,background-color,opacity] outline-none focus-visible:ring-[3px] focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-30 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        primary: 'bg-accent text-ink hover:bg-accent/90',
        dark: 'bg-ink text-white hover:bg-ink-2',
        outline: 'border-2 border-ink bg-card text-ink hover:bg-surface',
        quiet: 'border border-line-strong bg-card text-ink hover:bg-surface',
        ghost: 'bg-transparent text-ink hover:bg-surface',
        danger: 'bg-bad text-white hover:bg-bad-ink',
      },
      size: {
        lg: 'h-14 rounded-md px-5 text-base',
        md: 'h-12 rounded-md px-4 text-[15px]',
        sm: 'h-11 rounded-sm px-3.5 text-sm font-medium',
        icon: 'size-11 rounded-sm',
      },
    },
    defaultVariants: { variant: 'quiet', size: 'md' },
  }
)

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : (props.type ?? 'button')}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

// eslint-disable-next-line react-refresh/only-export-components -- the variants style links as buttons
export { Button, buttonVariants }
