'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { api, type TempKey, type GroupInfo } from '@/lib/api'
import { formatDate, formatRelative } from '@/lib/utils'
import { VlanInfoButton } from '@/components/VlanInfoButton'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'

export default function KeysPage() {
  const [keys, setKeys] = useState<TempKey[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [newKey, setNewKey] = useState<TempKey | null>(null)
  const [groups, setGroups] = useState<GroupInfo[]>([])
  const [form, setForm] = useState({
    label: '',
    group: '',
    key_type: 'multi_use' as 'timed' | 'multi_use',
    expiry_mode: 'hours' as 'hours' | 'datetime',
    valid_hours: 24,
    duration_unit: 'h' as 'h' | 'min',
    duration_value: 24,
    expires_date: '',
    expires_time: (() => { const d = new Date(Date.now() + 3600000); return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}` })(),
    max_uses: 1,
    email: '',
  })
  const maxUsesRef = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [activeOnly, setActiveOnly] = useState(false)
  const [showNewKeyPassword, setShowNewKeyPassword] = useState(false)

  // Detail modal state
  const [selectedKey, setSelectedKey] = useState<TempKey | null>(null)
  const [selectedKeyLoading, setSelectedKeyLoading] = useState(false)
  const [showKeyPassword, setShowKeyPassword] = useState(false)
  const [resendEmail, setResendEmail] = useState('')
  const [resendSaving, setResendSaving] = useState(false)
  const [resendResult, setResendResult] = useState('')
  const [deleteConfirmDetail, setDeleteConfirmDetail] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    const params = activeOnly ? '?active=1' : ''
    api.get<TempKey[]>(`/keys/${params}`).then(setKeys).finally(() => setLoading(false))
  }, [activeOnly])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    api.get<GroupInfo[]>('/users/groups/').then((data) => {
      setGroups(data)
      if (data.length > 0) setForm((f) => ({ ...f, group: f.group || data[0].name }))
    })
  }, [])

  async function createKey() {
    setSaving(true)
    setError('')
    try {
      const body: Record<string, unknown> = {
        label: form.label,
        group: form.group,
        key_type: form.key_type,
        email: form.email,
      }
      if (form.key_type === 'timed') {
        if (form.expiry_mode === 'datetime') {
          if (!form.expires_date) { setError('Zadaj dátum expirácie.'); setSaving(false); return }
          const dt = new Date(`${form.expires_date}T${form.expires_time}:00`)
          if (isNaN(dt.getTime()) || dt <= new Date()) { setError('Dátum expirácie musí byť v budúcnosti.'); setSaving(false); return }
          body.expires_at = dt.toISOString()
        } else {
          body.valid_hours = form.duration_unit === 'min'
            ? form.duration_value / 60
            : form.duration_value
        }
      }
      if (form.key_type === 'multi_use') {
        const uses = parseInt(maxUsesRef.current?.value ?? '')
        if (isNaN(uses) || uses < 1) { setError('Zadaj platný počet prihlásení (min. 1).'); setSaving(false); return }
        body.max_uses = uses
      }
      const created = await api.post<TempKey>('/keys/', body)
      setNewKey(created)
      setShowCreate(false)
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chyba')
    } finally {
      setSaving(false)
    }
  }

  async function openKeyDetail(id: string) {
    setSelectedKeyLoading(true)
    setShowKeyPassword(false)
    setResendEmail('')
    setResendResult('')
    setDeleteConfirmDetail(false)
    try {
      const key = await api.get<TempKey>(`/keys/${id}/`)
      setSelectedKey(key)
    } finally {
      setSelectedKeyLoading(false)
    }
  }

  function closeKeyDetail() {
    setSelectedKey(null)
    setShowKeyPassword(false)
    setResendEmail('')
    setResendResult('')
    setDeleteConfirmDetail(false)
  }

  async function deleteSelectedKey() {
    if (!selectedKey) return
    await api.delete(`/keys/${selectedKey.id}/`)
    closeKeyDetail()
    load()
  }

  async function resendKeyEmail() {
    if (!selectedKey || !resendEmail) return
    setResendSaving(true)
    setResendResult('')
    try {
      await api.post(`/keys/${selectedKey.id}/send-email/`, { email: resendEmail })
      setResendResult(`Email odoslaný na ${resendEmail}`)
      setResendEmail('')
    } catch (e) {
      setResendResult(e instanceof Error ? e.message : 'Chyba')
    } finally {
      setResendSaving(false)
    }
  }

  function keyTypeBadge(key: TempKey) {
    return key.key_type === 'one_time'
      ? `${key.used ? 1 : 0}/1×`
      : key.key_type === 'multi_use'
        ? `${key.use_count}/${key.max_uses}×`
        : key.valid_hours
          ? `${key.valid_hours}h`
          : `do ${formatDate(key.expires_at)}`
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-xl font-bold text-foreground">Dočasné kľúče</h1>
        <Button onClick={() => setShowCreate(true)}>+ Nový kľúč</Button>
      </div>

      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={activeOnly}
          onChange={(e) => setActiveOnly(e.target.checked)}
          className="rounded"
        />
        Len aktívne kľúče
      </label>

      <Card>
        {loading ? (
          <div className="p-8 text-center text-muted-foreground text-sm">Načítavam...</div>
        ) : keys.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">Žiadne kľúče</div>
        ) : (
          <div className="divide-y divide-border">
            {keys.map((key) => (
              <button
                key={key.id}
                onClick={() => openKeyDetail(key.id)}
                className="w-full px-4 py-3 text-left hover:bg-muted transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className={`w-2 h-2 rounded-full mt-2 flex-shrink-0 ${
                    key.is_active ? 'bg-success' : key.used ? 'bg-muted-foreground/30' : 'bg-destructive'
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm text-foreground">{key.ldap_username}</span>
                      <Badge variant={key.key_type === 'multi_use' || key.key_type === 'one_time' ? 'warning' : 'primary'}>
                        {keyTypeBadge(key)}
                      </Badge>
                      {key.used && <Badge variant="muted">vyčerpaný</Badge>}
                      {key.is_expired && !key.used && <Badge variant="destructive">expirovaný</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {key.label && `${key.label} · `}
                      Vytvorený {formatRelative(key.created_at)}
                      {key.expires_at && ` · Expiruje ${formatDate(key.expires_at)}`}
                      {key.email_sent_to && ` · Email: ${key.email_sent_to}`}
                    </div>
                  </div>
                  <span className="text-muted-foreground/50 text-sm flex-shrink-0">›</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      {/* Modal – vytvorenie */}
      {showCreate && (
        <Modal title="Nový dočasný kľúč" onClose={() => { setShowCreate(false); setError('') }}>
          <div className="space-y-3">
            {error && <div className="text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-lg">{error}</div>}
            <Field label="Popis / meno hosťa">
              <input
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                className="input"
                placeholder="napr. Ján Novák – návšteva 22.3."
              />
            </Field>
            <Field label={<span className="flex items-center gap-1.5">Skupina / VLAN <VlanInfoButton /></span>}>
              <select
                value={form.group}
                onChange={(e) => setForm({ ...form, group: e.target.value })}
                className="input"
              >
                {groups.map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.label} (VLAN {g.vlan})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Typ kľúča">
              <div className="grid grid-cols-2 gap-2">
                <label className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer ${
                  form.key_type === 'multi_use' ? 'border-warning bg-warning/10' : 'border-border'
                }`}>
                  <input
                    type="radio"
                    value="multi_use"
                    checked={form.key_type === 'multi_use'}
                    onChange={() => setForm({ ...form, key_type: 'multi_use' })}
                    className="sr-only"
                  />
                  <div>
                    <div className="text-sm font-medium">N-násobný</div>
                    <div className="text-xs text-muted-foreground">1× = jednorazový</div>
                  </div>
                </label>
                <label className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer ${
                  form.key_type === 'timed' ? 'border-primary bg-accent' : 'border-border'
                }`}>
                  <input
                    type="radio"
                    value="timed"
                    checked={form.key_type === 'timed'}
                    onChange={() => setForm({ ...form, key_type: 'timed' })}
                    className="sr-only"
                  />
                  <div>
                    <div className="text-sm font-medium">Časový</div>
                    <div className="text-xs text-muted-foreground">platný N hodín</div>
                  </div>
                </label>
              </div>
            </Field>
            {form.key_type === 'timed' && (
              <>
                <Field label="Spôsob expirácie">
                  <div className="grid grid-cols-2 gap-2">
                    <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer ${
                      form.expiry_mode === 'hours' ? 'border-primary bg-accent' : 'border-border'
                    }`}>
                      <input
                        type="radio"
                        checked={form.expiry_mode === 'hours'}
                        onChange={() => setForm({ ...form, expiry_mode: 'hours' })}
                        className="sr-only"
                      />
                      <div>
                        <div className="text-xs font-medium">Za N hodín</div>
                        <div className="text-xs text-muted-foreground">relatívne</div>
                      </div>
                    </label>
                    <label className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer ${
                      form.expiry_mode === 'datetime' ? 'border-primary bg-accent' : 'border-border'
                    }`}>
                      <input
                        type="radio"
                        checked={form.expiry_mode === 'datetime'}
                        onChange={() => setForm({ ...form, expiry_mode: 'datetime' })}
                        className="sr-only"
                      />
                      <div>
                        <div className="text-xs font-medium">Dátum a čas</div>
                        <div className="text-xs text-muted-foreground">absolútne</div>
                      </div>
                    </label>
                  </div>
                </Field>
                {form.expiry_mode === 'hours' ? (
                  <Field label="Platnosť">
                    <div className="space-y-3 pt-1">
                      {/* Hodnota + toggle prepínač */}
                      <div className="flex items-center justify-between">
                        <span className="text-3xl font-bold text-foreground tabular-nums">
                          {form.duration_value}
                          <span className="text-base font-normal text-muted-foreground ml-1.5">
                            {form.duration_unit === 'min' ? 'minút' : 'hodín'}
                          </span>
                        </span>
                        <div className="flex items-center gap-2 select-none">
                          <span className={`text-sm ${form.duration_unit === 'min' ? 'text-primary font-semibold' : 'text-muted-foreground'}`}>min</span>
                          <button
                            type="button"
                            onClick={() => {
                              const newUnit = form.duration_unit === 'min' ? 'h' : 'min'
                              const newValue = newUnit === 'min'
                                ? Math.min(240, Math.round(form.duration_value * 60 / 5) * 5)
                                : Math.max(1, Math.round(form.duration_value / 60))
                              setForm({ ...form, duration_unit: newUnit, duration_value: newValue })
                            }}
                            className="relative w-12 h-6 rounded-full bg-secondary focus:outline-none overflow-hidden"
                          >
                            <span className={`absolute top-0.5 left-0 w-5 h-5 rounded-full shadow transition-transform bg-primary ${
                              form.duration_unit === 'min' ? 'translate-x-0.5' : 'translate-x-6'
                            }`} />
                          </button>
                          <span className={`text-sm ${form.duration_unit === 'h' ? 'text-primary font-semibold' : 'text-muted-foreground'}`}>hod</span>
                        </div>
                      </div>
                      {/* Slider */}
                      <input
                        type="range"
                        min={form.duration_unit === 'min' ? 5 : 1}
                        max={form.duration_unit === 'min' ? 240 : 48}
                        step={form.duration_unit === 'min' ? 5 : 1}
                        value={form.duration_value}
                        onChange={(e) => setForm({ ...form, duration_value: parseInt(e.target.value) })}
                        className="w-full accent-primary cursor-pointer"
                      />
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>{form.duration_unit === 'min' ? '5 min' : '1 hod'}</span>
                        <span>{form.duration_unit === 'min' ? '4 hod' : '48 hod'}</span>
                      </div>
                    </div>
                    {form.duration_unit === 'h' && form.duration_value > 24 && (
                      <p className="text-xs text-warning-foreground mt-1">Pre dlhšie ako 24h použi možnosť „Dátum a čas".</p>
                    )}
                  </Field>
                ) : (
                  <Field label="Platný do">
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={form.expires_date}
                        onChange={(e) => { setError(''); setForm({ ...form, expires_date: e.target.value }) }}
                        className="input flex-1"
                      />
                      <input
                        type="time"
                        value={form.expires_time}
                        onChange={(e) => { setError(''); setForm({ ...form, expires_time: e.target.value }) }}
                        className="input w-28"
                      />
                    </div>
                    {(() => {
                      if (!form.expires_date) return null
                      const dt = new Date(`${form.expires_date}T${form.expires_time}:00`)
                      const diffMs = dt.getTime() - Date.now()
                      if (isNaN(dt.getTime())) return (
                        <p className="text-xs text-destructive mt-1">Neplatný formát času.</p>
                      )
                      if (diffMs <= 0) return (
                        <p className="text-xs text-destructive mt-1">Čas je v minulosti.</p>
                      )
                      const diffMin = Math.round(diffMs / 60000)
                      const label = diffMin < 60
                        ? `za ${diffMin} min`
                        : diffMin < 1440
                          ? `za ${Math.round(diffMin / 60)} hod`
                          : `za ${Math.round(diffMin / 1440)} dní`
                      return (
                        <p className="text-xs text-muted-foreground mt-1">Expiruje {label} · {formatDate(dt.toISOString())}</p>
                      )
                    })()}
                  </Field>
                )}
              </>
            )}
            {form.key_type === 'multi_use' && (
              <Field label="Počet prihlásení">
                <div className="flex gap-2">
                  {[1, 2, 5, 10, 20, 50].map((n) => (
                    <button
                      key={n}
                      onClick={() => {
                        if (maxUsesRef.current) maxUsesRef.current.value = String(n)
                        setForm({ ...form, max_uses: n })
                      }}
                      className={`flex-1 py-1.5 text-xs rounded-lg border ${
                        form.max_uses === n ? 'border-warning bg-warning/10 text-warning-foreground' : 'border-border text-muted-foreground'
                      }`}
                    >
                      {n}×
                    </button>
                  ))}
                  <input
                    ref={maxUsesRef}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    defaultValue="1"
                    className="w-16 border border-input rounded-lg px-2 text-xs text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </Field>
            )}
            <Field label="Email hosťa (voliteľné)">
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="input"
                placeholder="host@example.com"
              />
            </Field>
            <div className="flex gap-2 pt-2">
              <Button className="flex-1" onClick={createKey} disabled={saving} loading={saving} loadingText="Generujem...">
                Vygenerovať kľúč
              </Button>
              <Button variant="secondary" onClick={() => { setShowCreate(false); setError('') }}>Zrušiť</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal – nový kľúč (zobraz prihlasovacie údaje) */}
      {newKey && (
        <Modal title="Kľúč vygenerovaný" onClose={() => { setNewKey(null); setShowNewKeyPassword(false) }}>
          <div className="space-y-4">
            <div className="bg-success/10 border border-success/20 rounded-lg p-4">
              <p className="text-xs text-success mb-3">Heslo sa zobrazí len raz. Skopíruj ho teraz.</p>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground w-10 flex-shrink-0">Sieť:</span>
                  <span className="text-sm font-mono font-bold">Oratko</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground w-10 flex-shrink-0">Meno:</span>
                  <span className="text-sm font-mono flex-1">{newKey.ldap_username}</span>
                  <button onClick={() => navigator.clipboard.writeText(newKey.ldap_username)} className="text-xs text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-success/15">Kop.</button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground w-10 flex-shrink-0">Heslo:</span>
                  <span className="text-sm font-mono font-bold flex-1 tracking-wider">
                    {showNewKeyPassword ? newKey.ldap_password : '••••••••'}
                  </span>
                  <button onClick={() => setShowNewKeyPassword(!showNewKeyPassword)} className="text-xs text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-success/15">
                    {showNewKeyPassword ? 'Skryť' : 'Zobraziť'}
                  </button>
                  <button onClick={() => navigator.clipboard.writeText(newKey.ldap_password ?? '')} className="text-xs text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-success/15">Kop.</button>
                </div>
              </div>
            </div>
            <Button className="w-full" onClick={() => setNewKey(null)}>Hotovo</Button>
          </div>
        </Modal>
      )}

      {/* Modal – detail kľúča */}
      {(selectedKey || selectedKeyLoading) && (
        <Modal title="Detail kľúča" onClose={closeKeyDetail}>
          {selectedKeyLoading ? (
            <div className="py-8 text-center text-muted-foreground text-sm">Načítavam...</div>
          ) : selectedKey ? (
            <div className="space-y-4">
              {/* Header */}
              <div className="flex items-center gap-3">
                <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                  selectedKey.is_active ? 'bg-success' : selectedKey.used ? 'bg-muted-foreground/30' : 'bg-destructive'
                }`} />
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-sm text-foreground">{selectedKey.ldap_username}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {selectedKey.label && `${selectedKey.label} · `}
                    Vytvorený {formatRelative(selectedKey.created_at)}
                  </div>
                </div>
                <Badge variant={selectedKey.key_type === 'multi_use' || selectedKey.key_type === 'one_time' ? 'warning' : 'primary'} className="flex-shrink-0">
                  {keyTypeBadge(selectedKey)}
                </Badge>
              </div>

              {/* Credentials */}
              <div className="bg-secondary rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground w-12 flex-shrink-0">Sieť:</span>
                  <span className="text-sm font-mono">Oratko</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground w-12 flex-shrink-0">Meno:</span>
                  <span className="text-sm font-mono flex-1 truncate">{selectedKey.ldap_username}</span>
                  <button
                    onClick={() => navigator.clipboard.writeText(selectedKey.ldap_username)}
                    className="text-xs text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-muted flex-shrink-0"
                  >Kop.</button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground w-12 flex-shrink-0">Heslo:</span>
                  <span className="text-sm font-mono font-bold flex-1 tracking-wider">
                    {showKeyPassword ? selectedKey.ldap_password : '••••••••'}
                  </span>
                  <button
                    onClick={() => setShowKeyPassword(!showKeyPassword)}
                    className="text-xs text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-muted flex-shrink-0"
                  >{showKeyPassword ? 'Skryť' : 'Zobraziť'}</button>
                  <button
                    onClick={() => navigator.clipboard.writeText(selectedKey.ldap_password ?? '')}
                    className="text-xs text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded hover:bg-muted flex-shrink-0"
                  >Kop.</button>
                </div>
              </div>

              {/* Resend email */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-muted-foreground">Preposlať prihlasovacie údaje e-mailom</label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={resendEmail}
                    onChange={(e) => { setResendEmail(e.target.value); setResendResult('') }}
                    placeholder="host@example.com"
                    className="input flex-1"
                  />
                  <Button onClick={resendKeyEmail} disabled={resendSaving || !resendEmail} loading={resendSaving} loadingText="...">
                    Poslať
                  </Button>
                </div>
                {resendResult && (
                  <p className={`text-xs ${resendResult.startsWith('Email') ? 'text-success' : 'text-destructive'}`}>
                    {resendResult}
                  </p>
                )}
              </div>

              {/* Delete */}
              <div className="pt-2 border-t border-border">
                {deleteConfirmDetail ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground flex-1">Naozaj zmazať kľúč?</span>
                    <Button size="sm" variant="destructive" onClick={deleteSelectedKey}>Zmazať</Button>
                    <Button size="sm" variant="secondary" onClick={() => setDeleteConfirmDetail(false)}>Zrušiť</Button>
                  </div>
                ) : (
                  <Button
                    variant="secondary"
                    className="w-full border-destructive/30 text-destructive hover:bg-destructive/10"
                    onClick={() => setDeleteConfirmDetail(true)}
                  >
                    Zmazať kľúč
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </Modal>
      )}
    </div>
  )
}
