import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

const projectRoot = process.cwd();
const envPath = path.join(projectRoot, ".env.local");

function readEnvValue(name) {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess.replace(/^['"]|['"]$/g, "");

  if (!fs.existsSync(envPath)) return undefined;
  const entry = fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .find((line) => {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
      return match?.[1] === name;
    });

  if (!entry) return undefined;
  return entry.slice(entry.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "");
}

const databaseUrl = readEnvValue("DATABASE_URL_OWNER");
if (!databaseUrl) {
  console.error("DATABASE_URL_OWNER is missing. Add it to .env.local and try again.");
  process.exit(1);
}

const migrationFiles = [
  "20241021000000_initial_schema.sql",
  "20241022000000_tenant_integrity_and_approvals.sql",
  "20241023000000_github_app_installations.sql",
];

const sql = postgres(databaseUrl, {
  ssl: "require",
  prepare: false,
  max: 1,
  connect_timeout: 15,
});

try {
  await sql`
    create table if not exists public.ignite_alpha_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `;
  await sql`revoke all on table public.ignite_alpha_migrations from public`;

  for (const name of migrationFiles) {
    const filePath = path.join(projectRoot, "db", "migrations", name);
    const contents = fs.readFileSync(filePath, "utf8");
    const wasApplied = await sql`
      select 1 from public.ignite_alpha_migrations where name = ${name}
    `;

    if (wasApplied.length > 0) {
      console.log(`Already applied: ${name}`);
      continue;
    }

    console.log(`Applying: ${name}`);
    await sql.begin(async (transaction) => {
      await transaction.unsafe(contents);
      await transaction`
        insert into public.ignite_alpha_migrations (name) values (${name})
      `;
    });
    console.log(`Applied: ${name}`);
  }

  const [tableCount] = await sql`
    select count(*)::int as count
    from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'
  `;
  console.log(`Migration complete. Public tables: ${tableCount.count}`);
} catch (error) {
  const message = error instanceof Error ? error.message : "Unknown database error";
  console.error(`Migration failed: ${message}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 2 });
}
