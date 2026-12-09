import { Pool, PoolClient } from "pg";

let pool: Pool | null = null;

function readPositiveInt(name: string, fallback: number): number {
  const raw = Number.parseInt(String(process.env[name] || "").trim(), 10);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

function shouldRetryDbError(error: unknown): boolean {
  const code = String((error as any)?.code || "").trim();
  const message = String((error as any)?.message || "");
  return (
    code === "ECONNRESET" ||
    code === "57P01" ||
    code === "57P02" ||
    code === "57P03" ||
    code === "53300" ||
    /Connection reset by peer/i.test(message) ||
    /terminating connection/i.test(message) ||
    /the database system is starting up/i.test(message)
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function buildDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const host = process.env.PGHOST;
  const port = process.env.PGPORT || "5432";
  const database = process.env.PGDATABASE;
  const user = process.env.PGUSER;
  const password = process.env.PGPASSWORD;
  if (!host || !database || !user || !password) return null;
  const encoded = encodeURIComponent(password);
  return `postgres://${user}:${encoded}@${host}:${port}/${database}`;
}

export function getDatabaseUrl(): string | null {
  return buildDatabaseUrl();
}

export function getPool(): Pool {
  if (!pool) {
    const url = buildDatabaseUrl();
    if (!url) {
      throw new Error("DATABASE_URL not configured");
    }
    pool = new Pool({
      connectionString: url,
      max: readPositiveInt("CSS_DB_MAX_CONNECTIONS", 5),
      idleTimeoutMillis: readPositiveInt("CSS_DB_IDLE_TIMEOUT_MS", 10000),
      connectionTimeoutMillis: readPositiveInt("CSS_DB_CONNECTION_TIMEOUT_MS", 5000)
    });
  }
  return pool;
}

export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const attempts = readPositiveInt("CSS_NODE_DB_RETRY_ATTEMPTS", 3);
  const baseBackoffMs = readPositiveInt("CSS_NODE_DB_RETRY_BACKOFF_MS", 250);
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let client: PoolClient | null = null;
    try {
      client = await getPool().connect();
      return await fn(client);
    } catch (error) {
      lastError = error;
      if (!shouldRetryDbError(error) || attempt >= attempts) {
        throw error;
      }
      await sleep(baseBackoffMs * attempt);
    } finally {
      client?.release();
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError || "database_request_failed"));
}

/* CSSOS_WAVE_2467 20261209 — 启动期【连不上数据库】不许降级裸跑, 必须退出让 systemd 重来。
 *
 * 【事故】2026-12-09 09:06:58 一次数据库抖动把 Node 进程打死(exit 1), systemd 2 秒后
 * 重启它, 新进程的 `runMigrations()` 连不上 → 被 start() 那个大 try 接住, 打一行
 * 「continuing in degraded mode」→ 从此裸跑 6 小时, 每小时 3.7 万条 read ECONNRESET,
 * 会话表读写全废(登录/钱包/我的作品全挂), 而【音乐照常播】, 所以外部探针全绿、
 * 没人报警, 直到 Jing 自己发现。
 *
 * 【关键事实: 数据库当时是好的】事后直连 psql 当场返回, 连接数 9/100, 实例正常。
 * 也就是说——只要那一刻退出重来, 几秒后就能连上。降级裸跑是【唯一】导致 6 小时
 * 停摆的原因, 不是数据库。
 *
 * 【为什么不能照 W2438 那样"继续+吵闹"】W2438 处理的是【某一个迁移文件是死码】——
 * 那时数据库是通的, 继续跑能救下其余 140 个迁移和全部后台循环。
 * 今天坏的是【连接本身】: 连不上时"继续"什么也救不了, 后面每一句都要用这个连接,
 * 等于把一个必死的进程留在那里假装在服务。**这两件事形状相反, 不要混用同一个结论。**
 *
 * 【为什么要等这么久才退出】systemd 的 `Restart=always` + `RestartSec=2` 默认带
 * 【10 秒内 5 次就永久放弃】的启动限流。若我们一连不上就立刻退出, 数据库只要宕 10 秒,
 * 服务就进 failed 永不再起 —— 那比降级更糟。所以这里【自己先耐心重试到 ~90 秒】,
 * 让重启频率远低于限流阈值; 另配 StartLimitIntervalSec=0 彻底关掉限流(见 ops 说明)。
 * 两件必须【同时】做, 少一件这条修法就是反向错误。
 */
export function isDbConnectivityError(error: unknown): boolean {
  const code = String((error as any)?.code || "").trim();
  const message = String((error as any)?.message || "");
  if (shouldRetryDbError(error)) return true;
  return (
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "EHOSTUNREACH" ||
    code === "ENETUNREACH" ||
    code === "EPIPE" ||
    /timeout exceeded when trying to connect/i.test(message) ||
    /Connection terminated unexpectedly/i.test(message) ||
    /connect ECONN/i.test(message) ||
    /getaddrinfo/i.test(message)
  );
}

/** 启动期连通性预检。连通即返回; 耗尽重试仍不通则抛出最后一个错误。 */
export async function waitForDatabase(): Promise<void> {
  const attempts = readPositiveInt("CSS_DB_BOOT_PROBE_ATTEMPTS", 18);
  const intervalMs = readPositiveInt("CSS_DB_BOOT_PROBE_INTERVAL_MS", 5000);
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let client: PoolClient | null = null;
    try {
      client = await getPool().connect();
      await client.query("SELECT 1");
      if (attempt > 1) {
        console.info("[db-boot] 第 %d 次尝试连通", attempt);
      }
      return;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        "[db-boot] 连不上数据库 (%d/%d): %s —— %d ms 后重试",
        attempt, attempts, message, intervalMs,
      );
      if (attempt < attempts) await sleep(intervalMs);
    } finally {
      client?.release();
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError || "database_unreachable_at_boot"));
}
