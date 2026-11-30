import { RotateCw, TriangleAlert } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'

import { reportError } from '@/api/errors'
import { Button } from '@/components/ui/Button'

/**
 * What the page shows when it breaks while drawing, in place of a blank screen: that something went wrong, what, and a
 * reload, which draws it again from what the box says now. What it caught is reported.
 */
export class PageError extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    reportError(error, 'react', info.componentStack ?? null)
  }

  render() {
    if (this.state.error === null) return this.props.children
    const message = this.state.error instanceof Error ? this.state.error.message : String(this.state.error)
    return (
      <main
        role="alert"
        className="flex min-h-svh flex-col items-center justify-center gap-4 bg-surface px-4 text-center"
      >
        <TriangleAlert className="size-8 text-bad" />
        <h1 className="text-lg font-semibold">Something went wrong drawing this page</h1>
        <p className="max-w-prose text-sm text-muted">
          The robot is not affected: this is the page alone. Reloading draws it again from what the robot&apos;s
          computer says now.
        </p>
        <pre className="max-w-full overflow-x-auto rounded-md bg-surface-2 px-3 py-2 text-left text-xs">{message}</pre>
        <Button onClick={() => window.location.reload()}>
          <RotateCw className="size-4" />
          Reload
        </Button>
      </main>
    )
  }
}
