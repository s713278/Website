// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { useDeliveryAddressStore } from '@/shared/store/delivery-address-store'
import { ServiceInfoBar } from './ServiceInfoBar'

function Path() {
  const location = useLocation()
  return <p data-testid="path">{`${location.pathname}${location.search}`}</p>
}

function renderBar() {
  return render(
    <MemoryRouter initialEntries={['/stores/273']}>
      <ServiceInfoBar
        storeId="273"
        trustStrip={[{ icon: 'leaf', title: 'Local business', subtitle: 'Made nearby' }]}
        fulfillment={{ homeDeliveryAvailable: true, storePickupAvailable: false }}
      />
      <Path />
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  useDeliveryAddressStore.setState({ addresses: [], selectedId: null })
})

describe('ServiceInfoBar', () => {
  it('starts collapsed on small screens and still opens the location flow', () => {
    useDeliveryAddressStore.setState({ addresses: [], selectedId: null })
    renderBar()

    const summary = screen.getByRole('button', { name: /Show delivery details/ })
    const panel = document.getElementById(summary.getAttribute('aria-controls') ?? '')
    expect(panel?.className).toContain('max-lg:hidden')
    expect(summary.querySelector('.lucide-chevron-down')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Show less' })).toBeNull()

    fireEvent.click(summary)
    expect(panel?.className).not.toContain('max-lg:hidden')
    const collapse = screen.getByRole('button', { name: 'Show less' })
    expect(collapse.className).toContain('absolute')
    expect(collapse.className).toContain('right-3')
    expect(collapse.className).toContain('top-4')
    expect(collapse.querySelector('.lucide-chevron-up')).toBeTruthy()

    fireEvent.click(collapse)
    expect(panel?.className).toContain('max-lg:hidden')
    expect(screen.getByRole('button', { name: /Show delivery details/ }).querySelector('.lucide-chevron-down')).toBeTruthy()
    expect(screen.getByText('Home delivery')).toBeTruthy()
    expect(screen.getByText('Local business')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Add location' }))
    expect(screen.getByTestId('path').textContent).toContain('/stores/273/location')
  })
})
