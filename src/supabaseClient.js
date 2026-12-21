import { createClient } from '@supabase/supabase-js'

const envUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim()
const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

const supabaseUrl = envUrl.startsWith('https://') ? envUrl : 'https://akzmkuhhafntbyxcewbk.supabase.co'
const supabaseAnonKey = envKey.startsWith('sb_') ? envKey : 'sb_publishable_amVbGiTH2ssbL-isiuVaRw_T2M7a0P0'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
