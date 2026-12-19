// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Package, Tags } from 'lucide-react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { DashboardShell, type DashboardNavItem, type DashboardShellProps } from './DashboardShell'

afterEach(cleanup)

const nav: DashboardNavItem[] = [
  { to: '/admin/products', label: 'Products', short: 'Products', icon: Package },
  { to: '/admin/categories', label: 'Categories', short: 'Categories', icon: Tags },
]

function renderShell(path: string, onLinkClick?: DashboardShellProps['onLinkClick']) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/admin"
          element={
            <DashboardShell
              audience="Admin"
              nav={nav}
              mobileNav={nav.slice(0, 1)}
              title="Products"
              subtitle="Platform catalog"
              railFoot={<p>Rail foot</p>}
              headerActions={<a href="/x">Header action</a>}
              onLinkClick={onLinkClick}
            />
          }
        >
          <Route path="products" element={<p>Products page</p>} />
          <Route path="categories" element={<p>Categories page</p>} />
        </Route>
        <Route path="/" element={<p>Home page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('DashboardShell', () => {
  it("renders the caller's navigation, title and page inside the chrome", () => {
    renderShell('/admin/products')

    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    expect(rail.getByRole('link', { name: 'Products' }).getAttribute('href')).toBe('/admin/products')
    expect(rail.getByRole('link', { name: 'Categories' }).getAttribute('href')).toBe('/admin/categories')
    expect(rail.getByText('Admin dashboard')).toBeTruthy()
    expect(rail.getByText('Rail foot')).toBeTruthy()

    const sections = within(screen.getByRole('navigation', { name: 'Admin sections' }))
    expect(sections.getAllByRole('link').map((link) => link.textContent)).toEqual(['Products'])

    const header = within(screen.getByRole('banner'))
    expect(header.getByRole('heading', { level: 1, name: 'Products' })).toBeTruthy()
    expect(header.getByText('Platform catalog')).toBeTruthy()
    expect(header.getByRole('link', { name: 'Header action' })).toBeTruthy()

    expect(screen.getByText('Products page')).toBeTruthy()
  })

  it('opens the rail as a drawer from the header menu button', () => {
    renderShell('/admin/products')

    const open = screen.getByRole('button', { name: 'Open menu' })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(open)
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(open.getAttribute('aria-controls')).toBe('admin-rail')
  })

  it.each([
    ['another page', 'Categories'],
    ['the page already open', 'Products'],
  ])('closes the drawer when a link opens %s', (_name, label) => {
    renderShell('/admin/products')
    const open = screen.getByRole('button', { name: 'Open menu' })
    fireEvent.click(open)
    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    fireEvent.click(rail.getByRole('link', { name: label }))
    expect(open.getAttribute('aria-expanded')).toBe('false')
  })

  it('follows its links when the caller does not watch them', () => {
    renderShell('/admin/products')
    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    fireEvent.click(rail.getByRole('link', { name: 'Categories' }))
    expect(screen.getByText('Categories page')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Mithra Direct home' }))
    expect(screen.getByText('Home page')).toBeTruthy()
  })

  it('lets the caller stop its brand, rail and bottom bar links', () => {
    const onLinkClick = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())
    renderShell('/admin/categories', onLinkClick)
    const rail = within(screen.getByRole('complementary', { name: 'Admin navigation' }))
    const sections = within(screen.getByRole('navigation', { name: 'Admin sections' }))
    fireEvent.click(screen.getByRole('link', { name: 'Mithra Direct home' }))
    fireEvent.click(rail.getByRole('link', { name: 'Products' }))
    fireEvent.click(sections.getByRole('link', { name: 'Products' }))
    expect(onLinkClick).toHaveBeenCalledTimes(3)
    expect(screen.getByText('Categories page')).toBeTruthy()
  })
})
