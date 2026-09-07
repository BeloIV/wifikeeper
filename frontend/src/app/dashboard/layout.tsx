'use client'

import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import {
  LayoutDashboard,
  Users,
  FolderTree,
  KeyRound,
  Wifi,
  History,
  Settings,
  Bell,
} from 'lucide-react'
import { api, logout, type User } from '@/lib/api'

const NAV = [
  { href: '/dashboard', label: 'Prehľad', short: 'Prehľad', Icon: LayoutDashboard },
  { href: '/dashboard/users', label: 'Používatelia', short: 'Ľudia', Icon: Users },
  { href: '/dashboard/groups', label: 'Skupiny', short: 'Skupiny', Icon: FolderTree },
  { href: '/dashboard/keys', label: 'Kľúče', short: 'Kľúče', Icon: KeyRound },
  { href: '/dashboard/live', label: 'Live', short: 'Live', Icon: Wifi },
  { href: '/dashboard/history', label: 'História', short: 'Hist.', Icon: History },
  { href: '/dashboard/admins', label: 'Admini', short: 'Admin', Icon: Settings, superadminOnly: true },
  { href: '/dashboard/notifications', label: 'Notifikácie', short: 'Notif.', Icon: Bell, superadminOnly: true },
]

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [user, setUser] = useState<User | null>(null)
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    api.get<User>('/admins/me/').then(setUser).catch(() => {
      router.push('/login')
    })
  }, [router])

  useEffect(() => {
    if (!user || user.role !== 'superadmin') return
    const load = () => {
      api.get<{ count: number }>('/push/notifications/unread-count/').then((d) => setUnreadCount(d.count)).catch(() => {})
    }
    load()
    const interval = setInterval(load, 60_000)
    return () => clearInterval(interval)
  }, [user, pathname])

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-muted-foreground text-sm">Načítavam...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <header className="bg-card border-b border-border sticky top-0 z-40">
        <div className="flex items-center justify-between px-4 h-14">
          <span className="font-semibold text-foreground">WiFi Manager</span>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground hidden sm:block">
              {user.first_name || user.username}
            </span>
            <button
              onClick={logout}
              className="text-sm text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg hover:bg-muted transition-colors"
            >
              Odhlásiť
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Sidebar – desktop */}
        <nav className="hidden md:flex flex-col w-56 bg-card border-r border-border p-3 gap-1">
          {NAV.filter((item) => !item.superadminOnly || user.role === 'superadmin').map((item) => {
            const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href))
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <span className="relative">
                  <item.Icon className="w-[18px] h-[18px]" strokeWidth={2} />
                  {item.href === '/dashboard/notifications' && unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-destructive" />
                  )}
                </span>
                {item.label}
              </Link>
            )
          })}
        </nav>

        {/* Hlavný obsah */}
        <main className="flex-1 p-4 md:p-6 overflow-auto">
          {children}
        </main>
      </div>

      {/* Bottom nav – mobile */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 bg-card border-t border-border flex z-40"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {NAV.filter((item) => !item.superadminOnly || user.role === 'superadmin').map((item) => {
          const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href))
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex-1 flex flex-col items-center justify-center py-1 gap-0.5 ${
                active ? 'text-primary' : 'text-muted-foreground'
              }`}
              style={{ minHeight: 52 }}
            >
              <span className="relative">
                <item.Icon className="w-5 h-5" strokeWidth={2} />
                {item.href === '/dashboard/notifications' && unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-destructive" />
                )}
              </span>
              <span style={{ fontSize: 9 }} className="leading-tight font-medium">{item.short}</span>
            </Link>
          )
        })}
      </nav>

      <div className="md:hidden" style={{ height: 'calc(52px + env(safe-area-inset-bottom))' }} />
    </div>
  )
}
