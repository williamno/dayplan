import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null | undefined

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client
  const url = (import.meta.env.VITE_SUPABASE_URL || 'https://czfzvobtojmxjfioszze.supabase.co').trim()
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_zZDGqc-xrDcCqbjQH_6YOA_1bAKUnLP').trim()
  if (!url || !key) {
    client = null
    return client
  }
  client = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  })
  return client
}

export function isCloudConfigured(): boolean {
  return Boolean((import.meta.env.VITE_SUPABASE_URL || 'https://czfzvobtojmxjfioszze.supabase.co') && (import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_zZDGqc-xrDcCqbjQH_6YOA_1bAKUnLP'))
}
