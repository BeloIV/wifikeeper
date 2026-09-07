'use client'

import { useState, useEffect, useCallback } from 'react'
import { Search } from 'lucide-react'
import { api, type RadiusSession } from '@/lib/api'
import { formatDate, formatDuration } from '@/lib/utils'
import { Card, CardHeader } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'

type PaginatedResponse<T> = {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export default function HistoryPage() {
  const [data, setData] = useState<PaginatedResponse<RadiusSession> | null>(null)
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [showSearch, setShowSearch] = useState(false)
  const [filters, setFilters] = useState({
    search: '',
    date_from: '',
    date_to: '',
  })

  const load = useCallback(() => {
    setLoading(true)
    const params = new URLSearchParams({ page: String(page) })
    if (filters.search) params.set('search', filters.search)
    if (filters.date_from) params.set('date_from', filters.date_from)
    if (filters.date_to) params.set('date_to', filters.date_to)
    api.get<PaginatedResponse<RadiusSession>>(`/sessions/history/?${params}`)
      .then(setData)
      .finally(() => setLoading(false))
  }, [page, filters])

  useEffect(() => { load() }, [load])

  function applyFilters(e: React.FormEvent) {
    e.preventDefault()
    setPage(1)
    load()
  }

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-foreground">História pripojení</h1>
        <button
          onClick={() => setShowSearch(!showSearch)}
          title="Hľadať a filtrovať"
          className={`relative btn-icon border transition-colors ${
            showSearch || filters.search || filters.date_from || filters.date_to
              ? 'border-primary bg-accent text-accent-foreground'
              : 'border-border'
          }`}
        >
          <Search className="w-4 h-4" />
          {(filters.search || filters.date_from || filters.date_to) && (
            <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary" />
          )}
        </button>
      </div>

      {/* Filtre */}
      {showSearch && (
        <form onSubmit={applyFilters} className="bg-card rounded-xl border border-border p-4 space-y-2">
          <input
            type="search"
            placeholder="Hľadať – meno, login, MAC adresa, IP..."
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            className="input"
          />
          <div className="flex flex-wrap gap-2 items-center">
            <input
              type="date"
              value={filters.date_from}
              onChange={(e) => setFilters({ ...filters, date_from: e.target.value })}
              className="input flex-1"
              title="Dátum od"
            />
            <span className="text-muted-foreground text-sm flex-shrink-0">–</span>
            <input
              type="date"
              value={filters.date_to}
              onChange={(e) => setFilters({ ...filters, date_to: e.target.value })}
              className="input flex-1"
              title="Dátum do"
            />
            <Button type="submit" className="flex-shrink-0">Hľadať</Button>
          </div>
        </form>
      )}

      {/* Výsledky */}
      <Card>
        {loading ? (
          <div className="divide-y divide-border">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="px-4 py-3 flex items-start gap-3">
                <div className="skeleton w-2 h-2 rounded-full mt-2 flex-shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="skeleton h-3.5 w-40" />
                  <div className="skeleton h-3 w-64" />
                  <div className="skeleton h-3 w-48" />
                </div>
              </div>
            ))}
          </div>
        ) : !data || data.results.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">Žiadne záznamy</div>
        ) : (
          <>
            <CardHeader>{data.count} záznamov celkom</CardHeader>
            <div className="divide-y divide-border">
              {data.results.map((s) => (
                <div key={s.id} className="px-4 py-3">
                  <div className="flex items-start gap-3">
                    <div className={`w-2 h-2 rounded-full mt-2 flex-shrink-0 ${
                      s.is_active ? 'bg-success' : 'bg-muted-foreground/30'
                    }`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-foreground">{s.username}</span>
                        <span className="text-xs text-muted-foreground">{s.ssid || s.called_station_id}</span>
                        {s.is_active && <Badge variant="success">aktívny</Badge>}
                      </div>
                      <div className="mt-1 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                        <span>Začiatok: {formatDate(s.acct_start_time)}</span>
                        <span>Koniec: {s.acct_stop_time ? formatDate(s.acct_stop_time) : '–'}</span>
                        <span>Trvanie: {formatDuration(s.acct_session_time)}</span>
                        <span>IP: {s.framed_ip_address || '–'}</span>
                        <span>AP: {s.ap_name || s.nas_identifier || s.ap_mac || '–'}</span>
                        {s.device_name && <span>Zariadenie: {s.device_name}</span>}
                        <span>{s.download_mb}↓ / {s.upload_mb}↑ MB</span>
                      </div>
                      {s.acct_terminate_cause && (
                        <div className="text-xs text-muted-foreground/70 mt-0.5">Ukončené: {s.acct_terminate_cause}</div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Stránkovanie */}
            <div className="px-4 py-3 border-t border-border flex items-center justify-between gap-2">
              <Button variant="ghost" disabled={!data.previous} onClick={() => setPage(page - 1)}>
                ← Späť
              </Button>
              <span className="text-xs text-muted-foreground">
                Strana {page} z {Math.ceil(data.count / 20) || 1}
              </span>
              <Button variant="ghost" disabled={!data.next} onClick={() => setPage(page + 1)}>
                Ďalej →
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}
