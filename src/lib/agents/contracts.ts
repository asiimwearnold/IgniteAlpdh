import { z } from "zod";

export const BusinessProfileSchema = z.object({
  value_proposition: z.string(),
  target_audience: z.string(),
  brand_tone: z.string(),
  tech_stack: z.array(z.string()),
  key_features: z.array(z.string()),
  confidence: z.number().min(0).max(1),
  sources: z.array(z.string()),
});

export type BusinessProfile = z.infer<typeof BusinessProfileSchema>;
export type AgentName = "devbot" | "adbot" | "socialbot" | "business_analyst";
export type AgentStage = "analyze" | "plan" | "execute" | "verify" | "notify";

export interface LLMRequest<TSchema extends z.ZodType> {
  readonly system: string;
  readonly input: string;
  readonly schema: TSchema;
  readonly maxOutputTokens: number;
}

export interface LLMAdapter {
  generate<TSchema extends z.ZodType>(request: LLMRequest<TSchema>): Promise<z.infer<TSchema>>;
}

export interface SandboxLimits {
  readonly vcpus: 2;
  readonly memoryMb: 4096;
  readonly timeoutMs: 600_000;
  readonly allowedEnvironment: Readonly<Record<string, string>>;
}

export interface SandboxProvider {
  run(command: string, workingDirectory: string, limits: SandboxLimits): Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

export const MODEL_ROUTING = {
  devbot: { primary: "gemini-2.5-pro", fallback: "gpt-4o", maxContextTokens: 200_000 },
  adbot: { primary: "gpt-4o", fallback: "gemini-2.5-pro", maxContextTokens: 80_000 },
  socialbot: { primary: "gemini-2.5-pro", fallback: "claude-3.5-sonnet", maxContextTokens: 60_000 },
} as const;

const IGNORED_PATHS = /(^|\/)(\.git|node_modules|\.next|dist|build|coverage|vendor|secrets|credentials)(\/|$)/i;
const IGNORED_FILES = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/;
const SENSITIVE_PATHS = /(^|\/)(\.env(?:\.[^/]*)?|credentials?(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|[^/]+\.(?:pem|key|p12|pfx))$/i;

export function filterDiscoveryPaths(paths: readonly string[]): string[] {
  return paths.filter((path) => !IGNORED_PATHS.test(path) && !IGNORED_FILES.test(path) && !SENSITIVE_PATHS.test(path));
}

export function chunkDiscoveryPaths(paths: readonly string[], chunkSize = 80): string[][] {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) throw new Error("chunkSize must be a positive integer");
  const filtered = filterDiscoveryPaths(paths);
  const chunks: string[][] = [];
  for (let index = 0; index < filtered.length; index += chunkSize) chunks.push(filtered.slice(index, index + chunkSize));
  return chunks;
}
