import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://akzmkuhhafntbyxcewbk.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_amVbGiTH2ssbL-isiuVaRw_T2M7a0P0'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
