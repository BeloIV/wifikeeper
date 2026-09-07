'use client'

import { useState, useEffect, useCallback } from 'react'
import { ChevronDown } from 'lucide-react'
import { api, type GroupInfo, type LDAPUser } from '@/lib/api'
import { VlanInfoButton } from '@/components/VlanInfoButton'
import { Card } from '@/components/ui/Card'
import { Badge, type BadgeProps } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'

const VLAN_BADGE: Record<number, NonNullable<BadgeProps['variant']>> = {
  10: 'primary',
  20: 'success',
  30: 'warning',
  40: 'muted',
}

export default function GroupsPage() {
  const [groups, setGroups] = useState<GroupInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [moving, setMoving] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [editing, setEditing] = useState<GroupInfo | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    api.get<GroupInfo[]>('/users/groups/?detail=1')
      .then(setGroups)
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  async function moveUser(username: string, newGroup: string) {
    setMoving(username)
    try {
      await api.patch(`/users/${username}/`, { group: newGroup })
      setGroups((prev) => {
        const user = prev.flatMap((g) => g.members).find((m) => m.username === username)
        return prev.map((g) => {
          const hasUser = g.members.some((m) => m.username === username)
          if (g.name === newGroup && user) {
            return {
              ...g,
              members: hasUser ? g.members : [...g.members, { ...user, group: newGroup }],
              member_count: hasUser ? g.member_count : g.member_count + 1,
            }
          }
          if (hasUser && g.name !== newGroup) {
            return {
              ...g,
              members: g.members.filter((m) => m.username !== username),
              member_count: g.member_count - 1,
            }
          }
          return g
        })
      })
    } catch {
      load()
    } finally {
      setMoving(null)
    }
  }

  async function deleteGroup(name: string) {
    setDeleting(name)
    try {
      await api.delete(`/users/groups/${name}/`)
      setGroups((prev) => prev.filter((g) => g.name !== name))
      if (expanded === name) setExpanded(null)
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Chyba pri mazaní skupiny')
    } finally {
      setDeleting(null)
    }
  }

  if (loading) {
    return <div className="p-8 text-center text-muted-foreground text-sm">Načítavam skupiny...</div>
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-foreground">Skupiny</h1>
        <Button size="sm" onClick={() => setShowCreate(true)}>+ Pridať skupinu</Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {groups.map((group) => (
          <Card key={group.name}>
            <div
              className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-muted transition-colors"
              onClick={() => setExpanded(expanded === group.name ? null : group.name)}
            >
              <div className="flex items-center gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm text-foreground">{group.label}</span>
                    <Badge variant={VLAN_BADGE[group.vlan] ?? 'muted'}>VLAN {group.vlan}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">{group.member_count} členov</div>
                </div>
              </div>
              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setEditing(group)}
                  className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors"
                >
                  Upraviť
                </button>
                {group.member_count === 0 && (
                  <button
                    onClick={() => {
                      if (confirm(`Vymazať skupinu "${group.label}"?`)) deleteGroup(group.name)
                    }}
                    disabled={deleting === group.name}
                    className="text-xs text-destructive/70 hover:text-destructive px-2 py-1 rounded hover:bg-destructive/10 transition-colors disabled:opacity-40"
                  >
                    {deleting === group.name ? '...' : 'Zmazať'}
                  </button>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${expanded === group.name ? 'rotate-180' : ''}`}
                  onClick={() => setExpanded(expanded === group.name ? null : group.name)}
                />
              </div>
            </div>

            {expanded === group.name && (
              <div className="border-t border-border">
                {group.members.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-muted-foreground text-center">Žiadni členovia</div>
                ) : (
                  <div className="divide-y divide-border">
                    {group.members.map((member) => (
                      <MemberRow
                        key={member.username}
                        member={member}
                        currentGroup={group.name}
                        groups={groups}
                        moving={moving === member.username}
                        onMove={(newGroup) => moveUser(member.username, newGroup)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        ))}
      </div>

      {showCreate && (
        <CreateGroupModal
          onClose={() => setShowCreate(false)}
          onCreated={(g) => {
            setGroups((prev) => [...prev, g])
            setShowCreate(false)
          }}
        />
      )}

      {editing && (
        <EditGroupModal
          group={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            setGroups((prev) => prev.map((g) => g.name === updated.name ? { ...g, ...updated } : g))
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function MemberRow({
  member,
  currentGroup,
  groups,
  moving,
  onMove,
}: {
  member: LDAPUser
  currentGroup: string
  groups: GroupInfo[]
  moving: boolean
  onMove: (group: string) => void
}) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5 gap-3">
      <div className="min-w-0">
        <div className="text-sm text-secondary-foreground truncate">
          {member.full_name || member.username}
          {member.disabled && <Badge variant="destructive" className="ml-1.5">zakázaný</Badge>}
        </div>
        <div className="text-xs text-muted-foreground truncate">{member.username}</div>
      </div>
      <select
        value={currentGroup}
        onChange={(e) => onMove(e.target.value)}
        disabled={moving}
        className="text-xs border border-input rounded-lg px-2 py-1.5 text-secondary-foreground bg-card disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {groups.map((g) => (
          <option key={g.name} value={g.name}>{g.label}</option>
        ))}
      </select>
    </div>
  )
}

function EditGroupModal({
  group,
  onClose,
  onSaved,
}: {
  group: GroupInfo
  onClose: () => void
  onSaved: (group: Pick<GroupInfo, 'name' | 'label' | 'vlan'>) => void
}) {
  const [label, setLabel] = useState(group.label)
  const [vlan, setVlan] = useState(String(group.vlan))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      const updated = await api.patch<Pick<GroupInfo, 'name' | 'label' | 'vlan'>>(
        `/users/groups/${group.name}/`,
        { label: label.trim(), vlan: parseInt(vlan, 10) },
      )
      onSaved(updated)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Chyba')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Upraviť skupinu" onClose={onClose}>
      <p className="text-xs text-muted-foreground -mt-2 mb-4">{group.name}</p>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Zobrazovaný názov">
          <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} required className="input" />
        </Field>
        <Field
          label={
            <span className="flex items-center gap-1.5">
              VLAN <VlanInfoButton />
            </span>
          }
        >
          <input
            type="number"
            value={vlan}
            onChange={(e) => setVlan(e.target.value)}
            min={1}
            max={4094}
            required
            className="input"
          />
          {group.vlan !== parseInt(vlan, 10) && !isNaN(parseInt(vlan, 10)) && (
            <p className="text-xs text-warning-foreground mt-0.5">
              VLAN sa zmení pre všetkých {group.member_count} členov skupiny.
            </p>
          )}
        </Field>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Zrušiť</Button>
          <Button type="submit" className="flex-1" loading={saving} loadingText="Ukladám...">Uložiť</Button>
        </div>
      </form>
    </Modal>
  )
}

function CreateGroupModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (group: GroupInfo) => void
}) {
  const [name, setName] = useState('')
  const [label, setLabel] = useState('')
  const [vlan, setVlan] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      const group = await api.post<GroupInfo>('/users/groups/', {
        name: name.trim(),
        label: label.trim(),
        vlan: parseInt(vlan, 10),
      })
      onCreated(group)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Chyba')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Nová skupina" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Názov (slug)" hint="len malé písmená, číslice, _ a -">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="napr. lektori"
            pattern="[a-z0-9_-]+"
            required
            className="input"
          />
        </Field>
        <Field label="Zobrazovaný názov">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="napr. Lektori"
            required
            className="input"
          />
        </Field>
        <Field
          label={
            <span className="flex items-center gap-1.5">
              VLAN <VlanInfoButton />
            </span>
          }
        >
          <input
            type="number"
            value={vlan}
            onChange={(e) => setVlan(e.target.value)}
            placeholder="napr. 20"
            min={1}
            max={4094}
            required
            className="input"
          />
        </Field>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Zrušiť</Button>
          <Button type="submit" className="flex-1" loading={saving} loadingText="Ukladám...">Vytvoriť</Button>
        </div>
      </form>
    </Modal>
  )
}
