// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PagingFooter } from './PagingFooter'

afterEach(cleanup)

describe('PagingFooter', () => {
  it('offers rows per page only when the list can change its page size', () => {
    const { rerender } = render(<PagingFooter page={0} totalPages={3} onPage={() => {}} />)

    expect(screen.getByText('Page 1 of 3')).toBeTruthy()
    expect(screen.queryByLabelText('Rows per page')).toBeNull()

    rerender(<PagingFooter page={0} totalPages={3} onPage={() => {}} pageSize={25} onPageSize={() => {}} />)

    expect((screen.getByLabelText('Rows per page') as HTMLSelectElement).value).toBe('25')
  })
})
