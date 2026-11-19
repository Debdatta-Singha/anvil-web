import { type FormEvent, type ReactNode, useState } from 'react'

import { ApiError, errorText } from '@/api/client'

import { Button } from './ui/Button'
import { Dialog, DialogContent } from './ui/Dialog'

/**
 * Asks for the password of the user the web app runs as, for something it does as root through sudo: the backend hands
 * it to sudo and keeps it nowhere. Stays open, saying why, until `onSubmit` succeeds. `children` says what confirming
 * does; where nothing runs as root, `asksPassword` is false and confirming hands `onSubmit` an empty password.
 */
export function PasswordDialog({
  open,
  title,
  description,
  children,
  asksPassword = true,
  confirm,
  confirming = confirm,
  onSubmit,
  onClose,
}: {
  open: boolean
  title: string
  description?: string
  children?: ReactNode
  asksPassword?: boolean
  confirm: string
  confirming?: string
  onSubmit: (password: string) => Promise<unknown>
  onClose: () => void
}) {
  const [entered, setEntered] = useState('')
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const close = () => {
    setEntered('')
    setRefusal(null)
    setPending(false)
    onClose()
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setPending(true)
    onSubmit(entered).then(close, (refused: unknown) => {
      const wrong = refused instanceof ApiError && refused.code === 'wrong_password'
      setRefusal(wrong ? 'That is not the password.' : errorText(refused))
      setEntered('')
      setPending(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent title={title} description={description}>
        <form onSubmit={submit} className="flex flex-col gap-3 text-[15px]">
          {children}
          {asksPassword && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Password
              <input
                type="password"
                autoComplete="current-password"
                autoFocus
                value={entered}
                onChange={(event) => {
                  setEntered(event.target.value)
                  setRefusal(null)
                }}
                className="rounded-sm border border-line-strong bg-card px-3.5 py-3 text-base font-normal outline-none focus:border-ink"
              />
            </label>
          )}
          {refusal !== null && <span className="text-sm font-medium text-bad-ink">{refusal}</span>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="quiet" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="dark" disabled={pending || (asksPassword && entered === '')}>
              {pending ? confirming : confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
