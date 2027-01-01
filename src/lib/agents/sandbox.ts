import "server-only";
import { Sandbox } from "e2b";
import type { SandboxLimits, SandboxProvider } from "@/lib/agents/contracts";

const OUTPUT_LIMIT = 24_000;

function limited(value: string | undefined): string {
  const output = value ?? "";
  return output.length > OUTPUT_LIMIT ? `${output.slice(0, OUTPUT_LIMIT)}\n[output truncated]` : output;
}

export class E2BSandboxProvider implements SandboxProvider {
  async run(command: string, workingDirectory: string, limits: SandboxLimits) {
    if (!process.env.E2B_API_KEY) throw new Error("E2B_API_KEY is not configured.");
    if (limits.vcpus !== 2 || limits.memoryMb !== 4_096 || limits.timeoutMs !== 600_000) {
      throw new Error("The DevBot sandbox must use the approved 2 vCPU, 4 GB, 10-minute limits.");
    }
    const sandbox = await Sandbox.create({
      template: process.env.E2B_TEMPLATE_ID || "base",
      timeoutMs: limits.timeoutMs,
      cpuCount: limits.vcpus,
      memoryMB: limits.memoryMb,
      envs: { ...limits.allowedEnvironment },
      allowInternetAccess: false,
    });
    try {
      const result = await sandbox.commands.run(command, {
        cwd: workingDirectory,
        timeoutMs: limits.timeoutMs,
      });
      return { exitCode: result.exitCode, stdout: limited(result.stdout), stderr: limited(result.stderr) };
    } finally {
      await sandbox.kill().catch(() => false);
    }
  }
}

export class LocalDockerSandboxStub implements SandboxProvider {
  async run(_command: string, _workingDirectory: string, _limits: SandboxLimits): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    throw new Error("The local Docker sandbox is a development stub. Configure E2B_API_KEY to execute tasks.");
  }
}

export function getSandboxProvider(): SandboxProvider {
  return new E2BSandboxProvider();
}
