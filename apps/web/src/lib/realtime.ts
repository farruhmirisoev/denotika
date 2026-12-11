import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { api } from './api.ts'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

// Live sync over private Realtime broadcast: the server publishes a bare
// {"invalidate":true} on the caller's session topic after each committed
// change, so no personal or financial data ever travels over the socket.
// The realtime-only JWT lives 5 minutes; we refresh at 4. If the channel
// fails we fall back to 15s polling, and refetch on foreground.
export function useRealtimeSync(enabled: boolean): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!enabled || !SUPABASE_URL || !SUPABASE_ANON_KEY) return
    let client: SupabaseClient | null = null
    let channel: RealtimeChannel | null = null
    let refreshTimer: number | undefined
    let pollTimer: number | undefined
    let disposed = false

    // Never refetch ['session']: that re-runs POST /auth/session, which is
    // rate-limited server-side (30/hour) and would lock the user out.
    const invalidate = () => { void queryClient.invalidateQueries({ predicate: q => q.queryKey[0] !== 'session' }) }
    const startPolling = () => { pollTimer ??= window.setInterval(invalidate, 15_000) }
    const stopPolling = () => { if (pollTimer !== undefined) { clearInterval(pollTimer); pollTimer = undefined } }

    const connect = async () => {
      clearTimeout(refreshTimer)
      try {
        const { token, topic } = await api<{ token: string; topic: string }>('POST', '/realtime/token')
        if (disposed) return
        // supabase-js is ~60 kB gzip: load it only once realtime is actually used.
        const { createClient } = await import('@supabase/supabase-js')
        if (disposed) return
        client ??= createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: { persistSession: false, autoRefreshToken: false },
          realtime: { params: { apikey: SUPABASE_ANON_KEY } },
        })
        // setAuth pushes the fresh token to the joined channel, so a refresh
        // only resubscribes when the topic changed (client.channel() returns
        // the existing channel for a known topic and it cannot subscribe twice).
        await client.realtime.setAuth(token)
        if (disposed) return
        if (channel?.topic !== `realtime:${topic}`) {
          if (channel) await client.removeChannel(channel)
          const current = client.channel(topic, { config: { private: true } })
          channel = current
          current.on('broadcast', { event: 'invalidate' }, invalidate)
          current.subscribe(status => {
            if (disposed || channel !== current) return
            if (status === 'SUBSCRIBED') stopPolling()
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') startPolling()
          })
        }
        refreshTimer = window.setTimeout(() => { void connect() }, 4 * 60_000)
      } catch {
        if (!disposed) startPolling()
      }
    }
    void connect()

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      invalidate()
      void connect()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisible)
      clearTimeout(refreshTimer)
      stopPolling()
      channel?.unsubscribe()
      client?.realtime.disconnect()
    }
  }, [enabled, queryClient])
}