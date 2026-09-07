'use client'

import { useEffect, useState } from 'react'
import { api, type RadiusSession } from '@/lib/api'
import { Card, CardHeader } from '@/components/ui/Card'

export default function DashboardPage() {
  const [live, setLive] = useState<RadiusSession[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get<RadiusSession[]>('/sessions/live/').then(setLive).finally(() => setLoading(false))

    // Auto-refresh každých 30 sekúnd
    const interval = setInterval(() => {
      api.get<RadiusSession[]>('/sessions/live/').then(setLive)
    }, 30_000)
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-foreground">Prehľad</h1>
        <p className="text-sm text-muted-foreground mt-1">WiFi sieť Oratko</p>
      </div>

      {/* Live tabuľka */}
      <Card>
        <CardHeader action="Aktualizuje sa každých 30s">
          Práve pripojení ({loading ? '…' : String(live.length)})
        </CardHeader>
        {loading ? (
          <div className="p-8 text-center text-muted-foreground text-sm">Načítavam...</div>
        ) : live.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">Žiadne aktívne pripojenia</div>
        ) : (
          <div className="divide-y divide-border">
            {live.slice(0, 10).map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center gap-3">
                <div className="w-2 h-2 rounded-full bg-success flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-sm text-foreground truncate">{s.username}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {s.device_name || s.framed_ip_address} · {s.ssid} · {s.ap_name || s.nas_identifier || s.ap_mac}
                  </div>
                </div>
                <div className="text-xs text-muted-foreground flex-shrink-0 hidden sm:block">
                  {s.download_mb}↓ / {s.upload_mb}↑ MB
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
