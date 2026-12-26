import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null | undefined

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client
  // 云同步是可选能力：只有显式配置了环境变量才启用，否则完全走本地存储。
  const url = (import.meta.env.VITE_SUPABASE_URL || '').trim()
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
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
  return Boolean(
    (import.meta.env.VITE_SUPABASE_URL || '').trim() &&
      (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim(),
  )
}
