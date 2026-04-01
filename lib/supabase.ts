import "react-native-url-polyfill/auto";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";

// Use env vars for client (EXPO_PUBLIC_*). Never use SUPABASE_SERVICE_ROLE_KEY in the app.
const supabaseUrlEnv =
  typeof process !== "undefined"
    ? process.env?.EXPO_PUBLIC_SUPABASE_URL?.trim()
    : "";
const supabaseAnonKeyEnv =
  typeof process !== "undefined"
    ? process.env?.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim()
    : "";

if (!supabaseUrlEnv || !supabaseAnonKeyEnv) {
  throw new Error(
    "Missing Supabase environment variables. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.",
  );
}

export const supabaseUrl = supabaseUrlEnv;
export const supabaseAnonKey = supabaseAnonKeyEnv;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export type UserRole = "patient" | "doctor" | "nutritionist" | "family";
