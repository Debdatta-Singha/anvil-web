import { describe, expect, it } from 'vitest'

import type { Schemas } from '@/api/client'

import { archiveUrl } from './archive'

const episode = (session: string, index: number) => ({ session, index }) as Schemas['Episode']

describe('archiveUrl', () => {
  it('names a session picked whole as the session, and a session picked in part by its episodes', () => {
    const listed = [episode('folds', 1), episode('folds', 2), episode('cube picks', 1), episode('cube picks', 3)]
    const params = new URL(archiveUrl(new Set(['folds/1', 'folds/2', 'cube picks/3']), listed), 'http://box')
      .searchParams
    expect(params.getAll('session')).toEqual(['folds'])
    expect(params.getAll('episode')).toEqual(['cube picks/3'])
  })
})
