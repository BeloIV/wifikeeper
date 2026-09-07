'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import { api, type User, type AuditLog, ROLE_LABELS } from '@/lib/api'
import { formatDate } from '@/lib/utils'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'

const ROLE_BADGE: Record<User['role'], 'primary' | 'accent' | 'muted'> = {
  superadmin: 'primary',
  admin: 'accent',
  readonly: 'muted',
}

export default function AdminsPage() {
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [admins, setAdmins] = useState<User[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'admins' | 'audit'>('admins')
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState({ email: '', role: 'admin' as User['role'] })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [inviteSent, setInviteSent] = useState(false)

  // Ochrana: len superadmin môže vidieť túto stránku
  useEffect(() => {
    api.get<User>('/admins/me/').then((u) => {
      if (u.role !== 'superadmin') {
        router.replace('/dashboard')
      } else {
        setAuthorized(true)
      }
    }).catch(() => router.replace('/login'))
  }, [router])

  const loadAdmins = useCallback(() => {
    api.get<{ results: User[] } | User[]>('/admins').then((d) => {
      setAdmins((d as { results: User[] }).results ?? (d as User[]))
    }).finally(() => setLoading(false))
  }, [])

  const loadAudit = useCallback(() => {
    api.get<{ results: AuditLog[] }>('/audit/').then((d) => setAuditLogs(d.results || []))
  }, [])

  useEffect(() => {
    if (tab === 'admins') loadAdmins()
    else loadAudit()
  }, [tab, loadAdmins, loadAudit])

  async function sendInvitation() {
    setSaving(true)
    setError('')
    try {
      await api.post('/admins/invitations/', form)
      setInviteSent(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chyba')
    } finally {
      setSaving(false)
    }
  }

  function closeCreate() {
    setShowCreate(false)
    setError('')
    setInviteSent(false)
    setForm({ email: '', role: 'admin' })
  }

  async function deleteAdmin(id: number, username: string) {
    if (!confirm(`Zmazať admina ${username}?`)) return
    await api.delete(`/admins/${id}/`)
    loadAdmins()
  }

  if (!authorized) return null

  return (
    <div className="space-y-4 max-w-4xl">
      <h1 className="text-xl font-bold text-foreground">Správa adminov</h1>

      {/* Taby */}
      <div className="flex gap-1 bg-secondary rounded-lg p-1 w-fit">
        <button
          onClick={() => setTab('admins')}
          className={`px-4 py-1.5 text-sm rounded-md font-medium transition-colors ${
            tab === 'admins' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
          }`}
        >
          Admini
        </button>
        <button
          onClick={() => setTab('audit')}
          className={`px-4 py-1.5 text-sm rounded-md font-medium transition-colors ${
            tab === 'audit' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
          }`}
        >
          Audit log
        </button>
      </div>

      {tab === 'admins' ? (
        <>
          <div className="flex justify-end">
            <Button onClick={() => setShowCreate(true)}>+ Nový admin</Button>
          </div>

          <Card>
            {loading ? (
              <div className="p-8 text-center text-muted-foreground text-sm">Načítavam...</div>
            ) : (
              <div className="divide-y divide-border">
                {admins.map((admin) => (
                  <div key={admin.id} className="px-4 py-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center text-sm font-medium text-secondary-foreground flex-shrink-0">
                      {(admin.first_name?.[0] || admin.username[0]).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-foreground">{admin.username}</span>
                        <Badge variant={ROLE_BADGE[admin.role]}>{ROLE_LABELS[admin.role]}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {admin.email && `${admin.email} · `}
                        Posledné prihlásenie: {formatDate(admin.last_login ?? null)}
                      </div>
                    </div>
                    <button
                      onClick={() => deleteAdmin(admin.id, admin.username)}
                      className="btn-icon text-destructive/70 hover:bg-destructive/10 hover:text-destructive flex-shrink-0"
                      aria-label="Zmazať admina"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : (
        <Card>
          <div className="divide-y divide-border">
            {auditLogs.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">Žiadne záznamy</div>
            ) : auditLogs.map((log) => (
              <div key={log.id} className="px-4 py-2.5 flex items-start gap-3 text-sm">
                <span className="text-xs text-muted-foreground/70 flex-shrink-0 pt-0.5 w-32 text-right">
                  {formatDate(log.timestamp)}
                </span>
                <div className="flex-1 min-w-0">
                  <span className="font-medium text-secondary-foreground">{log.admin_user}</span>
                  <span className="text-muted-foreground mx-1.5">·</span>
                  <span className="text-muted-foreground">{log.action}</span>
                  {log.target && (
                    <>
                      <span className="text-muted-foreground mx-1.5">→</span>
                      <span className="text-muted-foreground font-mono text-xs">{log.target}</span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Modal – pozvánka admina */}
      {showCreate && (
        <Modal title="Pozvať admina" onClose={closeCreate}>
          {inviteSent ? (
            <div className="space-y-3">
              <div className="text-sm text-success bg-success/10 border border-success/20 px-4 py-3 rounded-xl">
                Pozvánka bola odoslaná na <strong>{form.email}</strong>. Odkaz je platný 7 dní.
              </div>
              <Button className="w-full" onClick={closeCreate}>Zavrieť</Button>
            </div>
          ) : (
            <div className="space-y-3">
              {error && <div className="text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-lg">{error}</div>}
              <Field label="Email pozvaného">
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="input"
                  placeholder="admin@priklad.sk"
                  autoFocus
                />
              </Field>
              <Field label="Rola">
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as User['role'] })} className="input">
                  {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <p className="text-xs text-muted-foreground">
                Pozvaný dostane email s odkazom na registráciu (platný 7 dní). Účet si vytvorí sám.
              </p>
              <div className="flex gap-2 pt-2">
                <Button className="flex-1" onClick={sendInvitation} disabled={saving || !form.email} loading={saving} loadingText="Odosielam...">
                  Odoslať pozvánku
                </Button>
                <Button variant="secondary" onClick={closeCreate}>Zrušiť</Button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
