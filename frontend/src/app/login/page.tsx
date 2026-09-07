'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import { login } from '@/lib/api'
import { Field } from '@/components/ui/Field'
import { Button } from '@/components/ui/Button'

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(username, password)
      router.push('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chyba pri prihlásení')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <Image
            src="/icon-192.png"
            alt="WiFi Manager"
            width={72}
            height={72}
            className="rounded-2xl mx-auto mb-4"
            priority
          />
          <h1 className="text-2xl font-bold text-foreground">WiFi Manager</h1>
          <p className="text-sm text-muted-foreground mt-1">Saleziánske oratórium</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-card rounded-2xl shadow-sm border border-border p-6 space-y-4">
          {error && (
            <div className="bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-3 rounded-lg">
              {error}
            </div>
          )}

          <Field label="Email">
            <input
              type="text"
              autoComplete="email"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="input"
              placeholder="admin@priklad.sk"
              required
            />
          </Field>

          <Field label="Heslo">
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input"
              placeholder="••••••••"
              required
            />
          </Field>

          <Button type="submit" className="w-full" loading={loading} loadingText="Prihlasujem...">
            Prihlásiť sa
          </Button>
        </form>
      </div>
    </div>
  )
}
