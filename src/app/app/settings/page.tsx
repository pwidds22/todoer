'use client'

import { useAuth } from '@/hooks/useAuth'
import { useUserSettings, type HideableView } from '@/hooks/useUserSettings'
import { useUIStore } from '@/stores/ui-store'
import { subscribeWebPush } from '@/lib/native/notifications'
import { isNative } from '@/lib/native/platform'
import {
  Settings,
  Moon,
  Sun,
  Bell,
  Clock,
  Monitor,
  BellRing,
  Shield,
  Users,
  UserPlus,
  Mail,
  Check,
  X,
  Trash2,
  Loader2,
  LayoutGrid,
  Sunrise,
  Smartphone,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  useMyConnections,
  usePendingInvitations,
  useConnectedWithMe,
  useInviteUser,
  useAcceptInvitation,
  useDeclineInvitation,
  useRemoveConnection,
} from '@/hooks/useSharing'

const MODULAR_VIEWS: { id: HideableView; label: string; description: string }[] = [
  { id: 'upcoming', label: 'Upcoming', description: 'Next 7 days timeline' },
  { id: 'calendar', label: 'Calendar', description: 'Monthly grid view' },
  { id: 'matrix', label: 'Eisenhower Matrix', description: '4-quadrant urgency vs. importance' },
  { id: 'habits', label: 'Habits', description: 'Habit tracker in sidebar and Today' },
  { id: 'stats', label: 'Stats', description: 'Streaks, heatmap, and focus time' },
]

export default function SettingsPage() {
  const { user } = useAuth()
  const { settings, updateSetting } = useUserSettings()
  const { theme, setTheme } = useUIStore()
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>('default')
  const [webPushSubscribed, setWebPushSubscribed] = useState(false)
  const nativeApp = isNative()

  useEffect(() => {
    if (!nativeApp && typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(Notification.permission)
    }
  }, [nativeApp])

  async function requestNotificationPermission() {
    if (typeof window === 'undefined' || !('Notification' in window)) return
    const result = await Notification.requestPermission()
    setNotifPermission(result)
    if (result === 'granted') {
      const ok = await subscribeWebPush()
      setWebPushSubscribed(ok)
      toast.success(ok ? 'Web Push enabled for closed-tab alerts' : 'Browser notifications enabled')
    }
  }

  function toggleHiddenView(view: HideableView) {
    const currentlyHidden = settings.hidden_views.includes(view)
    const next = currentlyHidden
      ? settings.hidden_views.filter((v) => v !== view)
      : [...settings.hidden_views, view]
    updateSetting('hidden_views', next)
  }

  const themeOptions = [
    { value: 'light', label: 'Light', icon: <Sun className="h-4 w-4" /> },
    { value: 'dark', label: 'Dark', icon: <Moon className="h-4 w-4" /> },
    { value: 'system', label: 'System', icon: <Monitor className="h-4 w-4" /> },
  ] as const

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6">
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <Settings className="h-6 w-6 text-muted-foreground" />
          <h1 className="text-2xl font-bold">Settings</h1>
        </div>
      </div>

      <div className="space-y-6">
        {/* Theme */}
        <div className="bg-card border border-border rounded-xl p-4">
          <h2 className="font-medium flex items-center gap-2 mb-3">
            <Moon className="h-4 w-4" /> Appearance
          </h2>
          <div className="flex gap-2">
            {themeOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setTheme(opt.value)}
                className={cn(
                  'flex items-center gap-2 px-4 py-2 rounded-lg text-sm capitalize transition-colors',
                  theme === opt.value
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-accent hover:bg-accent/80'
                )}
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Smart Persistent Nag Notifications */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-4">
          <h2 className="font-medium flex items-center gap-2">
            <Bell className="h-4 w-4 text-orange-500" /> Smart Persistent Nag
          </h2>

          {/* Permission / delivery status */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm flex items-center gap-2">
                {nativeApp ? <Smartphone className="h-3.5 w-3.5" /> : <Shield className="h-3.5 w-3.5" />}
                {nativeApp ? 'iPhone Hybrid Push + Local Alerts' : 'Desktop Browser Notifications'}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {nativeApp
                  ? 'Local bursts fire offline; APNs remote push keeps cross-device alerts active.'
                  : notifPermission === 'granted'
                    ? webPushSubscribed
                      ? 'Notifications + background Web Push active'
                      : 'Browser notifications enabled'
                    : notifPermission === 'denied'
                      ? 'Notifications are blocked in your browser settings.'
                      : 'Enable to receive constant nag alerts on desktop'}
              </p>
            </div>
            {!nativeApp && notifPermission !== 'granted' && notifPermission !== 'denied' && (
              <button
                onClick={requestNotificationPermission}
                className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors shrink-0"
              >
                Enable
              </button>
            )}
            {(nativeApp || notifPermission === 'granted') && (
              <span className="text-xs text-emerald-500 flex items-center gap-1 shrink-0">
                <BellRing className="h-3.5 w-3.5" /> Active
              </span>
            )}
          </div>

          <div className="h-px bg-border" />

          <SettingSwitch
            title="Default nag for timed tasks"
            description="Auto-enable constant nagging when a task has a due time"
            checked={settings.default_nag}
            accent="orange"
            onChange={(v) => updateSetting('default_nag', v)}
          />

          <div>
            <label className="text-sm">Default nag interval</label>
            <select
              value={settings.default_nag_interval}
              onChange={(e) => updateSetting('default_nag_interval', parseInt(e.target.value, 10))}
              className="w-full mt-1 text-sm bg-accent border border-border rounded-lg px-3 py-2 focus:outline-none"
            >
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every 1 minute</option>
              <option value={120}>Every 2 minutes</option>
              <option value={300}>Every 5 minutes</option>
              <option value={600}>Every 10 minutes</option>
            </select>
          </div>

          <SettingSwitch
            title="Escalate tone after repeated ignores"
            description="Starts gentle, then shifts to persistent and Time-Sensitive urgency after 5+ pings"
            checked={settings.nag_escalation_enabled}
            accent="orange"
            onChange={(v) => updateSetting('nag_escalation_enabled', v)}
          />

          <div className="space-y-3 pt-1 border-t border-border">
            <SettingSwitch
              title="Quiet hours"
              description="Pause nag pings while sleeping so you avoid notification fatigue"
              checked={settings.quiet_hours_enabled}
              accent="primary"
              onChange={(v) => updateSetting('quiet_hours_enabled', v)}
            />

            {settings.quiet_hours_enabled && (
              <div className="grid grid-cols-2 gap-3 pl-1">
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Start quiet</label>
                  <input
                    type="time"
                    value={settings.quiet_hours_start}
                    onChange={(e) => updateSetting('quiet_hours_start', e.target.value)}
                    className="w-full text-sm bg-accent border border-border rounded-lg px-3 py-1.5 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">End quiet</label>
                  <input
                    type="time"
                    value={settings.quiet_hours_end}
                    onChange={(e) => updateSetting('quiet_hours_end', e.target.value)}
                    className="w-full text-sm bg-accent border border-border rounded-lg px-3 py-1.5 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Daily Planning & Shutdown Ritual */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-4">
          <h2 className="font-medium flex items-center gap-2">
            <Sunrise className="h-4 w-4 text-amber-500" /> Daily Planning & Shutdown Ritual
          </h2>

          <SettingSwitch
            title="Show daily ritual prompts on Today"
            description="60-second morning Top 3 focus picker and one-tap evening rollover"
            checked={settings.daily_ritual_enabled}
            accent="primary"
            onChange={(v) => updateSetting('daily_ritual_enabled', v)}
          />

          {settings.daily_ritual_enabled && (
            <div>
              <label className="text-sm">Highlight Evening Shutdown starting at</label>
              <select
                value={settings.evening_ritual_hour}
                onChange={(e) => updateSetting('evening_ritual_hour', parseInt(e.target.value, 10))}
                className="w-full mt-1 text-sm bg-accent border border-border rounded-lg px-3 py-2 focus:outline-none"
              >
                {[16, 17, 18, 19, 20, 21].map((h) => (
                  <option key={h} value={h}>
                    {h > 12 ? `${h - 12}:00 PM` : `${h}:00`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Modular Zen Sidebar */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
          <div>
            <h2 className="font-medium flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-primary" /> Modular &ldquo;Zen&rdquo; Sidebar
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Hide views you do not use so Todoer stays calm and uncluttered.
            </p>
          </div>
          <div className="space-y-3 pt-1">
            {MODULAR_VIEWS.map((view) => {
              const visible = !settings.hidden_views.includes(view.id)
              return (
                <SettingSwitch
                  key={view.id}
                  title={view.label}
                  description={view.description}
                  checked={visible}
                  accent="primary"
                  onChange={() => toggleHiddenView(view.id)}
                />
              )
            })}
          </div>
        </div>

        {/* Date & Time */}
        <div className="bg-card border border-border rounded-xl p-4">
          <h2 className="font-medium flex items-center gap-2 mb-3">
            <Clock className="h-4 w-4" /> Date & Time
          </h2>
          <div className="space-y-3">
            <div>
              <label className="text-sm">Time format</label>
              <div className="flex gap-2 mt-1">
                {(['12h', '24h'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => updateSetting('time_format', fmt)}
                    className={cn(
                      'px-4 py-2 rounded-lg text-sm transition-colors',
                      settings.time_format === fmt
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-accent hover:bg-accent/80'
                    )}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-sm">Start of week</label>
              <div className="flex gap-2 mt-1">
                {(
                  [
                    { label: 'Sunday', value: 0 },
                    { label: 'Monday', value: 1 },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => updateSetting('start_of_week', opt.value)}
                    className={cn(
                      'px-4 py-2 rounded-lg text-sm transition-colors',
                      settings.start_of_week === opt.value
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-accent hover:bg-accent/80'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Sharing */}
        <SharingSection userEmail={user?.email || ''} />

        {/* Account */}
        <div className="bg-card border border-border rounded-xl p-4">
          <h2 className="font-medium mb-2">Account</h2>
          <p className="text-sm text-muted-foreground">{user?.email}</p>
        </div>
      </div>
    </div>
  )
}

function SettingSwitch({
  title,
  description,
  checked,
  accent,
  onChange,
}: {
  title: string
  description: string
  checked: boolean
  accent: 'primary' | 'orange'
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={cn(
          'w-10 h-5 rounded-full transition-colors relative shrink-0',
          checked ? (accent === 'orange' ? 'bg-orange-500' : 'bg-primary') : 'bg-border'
        )}
      >
        <div
          className={cn(
            'w-4 h-4 rounded-full bg-white absolute top-0.5 transition-transform',
            checked ? 'translate-x-5' : 'translate-x-0.5'
          )}
        />
      </button>
    </div>
  )
}

function SharingSection({ userEmail }: { userEmail: string }) {
  const { data: myConnections, isLoading: loadingConnections } = useMyConnections()
  const { data: invitations } = usePendingInvitations()
  const { data: connectedWithMe } = useConnectedWithMe()
  const inviteUser = useInviteUser()
  const acceptInvitation = useAcceptInvitation()
  const declineInvitation = useDeclineInvitation()
  const removeConnection = useRemoveConnection()
  const [inviteEmail, setInviteEmail] = useState('')
  const [error, setError] = useState('')

  function handleInvite() {
    const email = inviteEmail.trim().toLowerCase()
    if (!email) return
    if (email === userEmail.toLowerCase()) {
      setError("You can't invite yourself")
      return
    }
    if (myConnections?.some((s) => s.shared_with_email === email)) {
      setError('Already invited this person')
      return
    }

    setError('')
    inviteUser.mutate(email, {
      onSuccess: () => setInviteEmail(''),
      onError: (err: unknown) =>
        setError((err as Error)?.message || 'Failed to send invitation'),
    })
  }

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <h2 className="font-medium flex items-center gap-2 mb-3">
        <Users className="h-4 w-4" /> Connected People
      </h2>
      <p className="text-xs text-muted-foreground mb-4">
        Connect with family members so you can share specific projects with them.
      </p>

      {invitations && invitations.length > 0 && (
        <div className="mb-4 p-3 bg-primary/5 border border-primary/20 rounded-lg">
          <p className="text-sm font-medium flex items-center gap-2 mb-2">
            <Mail className="h-3.5 w-3.5 text-primary" />
            Pending invitations
          </p>
          <div className="space-y-2">
            {invitations.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  Someone wants to connect with you
                </span>
                <div className="flex gap-1">
                  <button
                    onClick={() => acceptInvitation.mutate(inv.id)}
                    disabled={acceptInvitation.isPending}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs bg-emerald-600 text-white rounded-md hover:bg-emerald-500 transition-colors disabled:opacity-50"
                  >
                    <Check className="h-3 w-3" /> Accept
                  </button>
                  <button
                    onClick={() => declineInvitation.mutate(inv.id)}
                    disabled={declineInvitation.isPending}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs bg-accent rounded-md hover:bg-accent/80 transition-colors disabled:opacity-50"
                  >
                    <X className="h-3 w-3" /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mb-4">
        <label className="text-sm font-medium mb-1 block">Invite someone</label>
        <div className="flex gap-2">
          <input
            type="email"
            value={inviteEmail}
            onChange={(e) => {
              setInviteEmail(e.target.value)
              setError('')
            }}
            onKeyDown={(e) => e.key === 'Enter' && handleInvite()}
            placeholder="Enter email address..."
            className="flex-1 bg-accent rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
          <button
            onClick={handleInvite}
            disabled={!inviteEmail.trim() || inviteUser.isPending}
            className="flex items-center gap-1.5 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {inviteUser.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <UserPlus className="h-3.5 w-3.5" />
            )}
            Invite
          </button>
        </div>
        {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
      </div>

      {loadingConnections ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...
        </div>
      ) : myConnections && myConnections.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">
            People I invited
          </p>
          {myConnections.map((conn) => (
            <div key={conn.id} className="flex items-center justify-between py-1.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-xs font-medium text-primary">
                  {conn.shared_with_email[0].toUpperCase()}
                </div>
                <div>
                  <p className="text-sm">{conn.shared_with_email}</p>
                  <p
                    className={cn(
                      'text-xs',
                      conn.status === 'accepted'
                        ? 'text-emerald-500'
                        : conn.status === 'declined'
                          ? 'text-red-500'
                          : 'text-muted-foreground'
                    )}
                  >
                    {conn.status === 'accepted'
                      ? 'Connected'
                      : conn.status === 'declined'
                        ? 'Declined'
                        : 'Pending...'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => removeConnection.mutate(conn.id)}
                disabled={removeConnection.isPending}
                className="p-1.5 text-muted-foreground hover:text-red-500 hover:bg-red-500/10 rounded transition-colors disabled:opacity-50"
                title="Remove"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {connectedWithMe && connectedWithMe.length > 0 && (
        <div className="mt-4 pt-3 border-t border-border space-y-2">
          <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">
            Connected with me
          </p>
          {connectedWithMe.map((conn) => (
            <div key={conn.id} className="flex items-center gap-2 py-1.5">
              <div className="w-7 h-7 rounded-full bg-emerald-500/10 flex items-center justify-center text-xs font-medium text-emerald-500">
                <Check className="h-3.5 w-3.5" />
              </div>
              <div>
                <p className="text-sm">Connected account</p>
                <p className="text-xs text-emerald-500">Active</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {!loadingConnections &&
        (!myConnections || myConnections.length === 0) &&
        (!connectedWithMe || connectedWithMe.length === 0) &&
        (!invitations || invitations.length === 0) && (
          <p className="text-xs text-muted-foreground py-1">
            No connections yet. Invite someone above, then share specific projects with them.
          </p>
        )}
    </div>
  )
}
