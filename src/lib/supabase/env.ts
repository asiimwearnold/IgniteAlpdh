import { z } from "zod";

const publicSchema = z.object({
  url: z.string().url(),
  anonKey: z.string().min(1),
});

const serverSchema = z.object({
  serviceRoleKey: z.string().min(1),
});

export function getPublicSupabaseEnv() {
  return publicSchema.parse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
}

export function getServerSupabaseEnv() {
  return serverSchema.parse({
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
}
