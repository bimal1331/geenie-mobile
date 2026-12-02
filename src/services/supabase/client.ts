import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { getSupabaseConfig } from '@/services/supabase/config';
import { authStorageAdapter } from '@/services/supabase/storage';

let supabaseClient: SupabaseClient | null = null;

export function getSupabaseClient() {
  if (supabaseClient) {
    return supabaseClient;
  }

  const { url, anonKey } = getSupabaseConfig();

  // All PKCE requests, including email OTP requests, need secure randomness.
  if (Platform.OS !== 'web') {
    require('react-native-quick-crypto').install();
  }

  supabaseClient = createClient(url, anonKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
      storage: authStorageAdapter,
    },
  });

  return supabaseClient;
}
