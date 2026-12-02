import { promises as fs } from "fs";
import path from "path";
import { withClient } from "./index";

/* CSSOS_WAVE_2438 20261202 — 一个迁移文件失败, 不许再拖垮整个启动。
 *
 * 【事故形状】原来是 for 循环里一个光秃秃的 `await client.query(sql)`。
 * `migrations/118` 从写下那天起就是语法错的(UPDATE…FROM LATERAL 引用目标别名,
 * 见那个文件里的说明)。于是:
 *
 *   118 抛 → 循环中断 → 119~129 永不执行
 *       → runMigrations() 向上抛
 *       → src/index.ts 的 start() 里那个大 try 把它接住, 打一行
 *         「Startup DB bootstrap failed; continuing in degraded mode」
 *       → **而 runMigrations() 是那个 try 的第一句**, 所以它后面【整块】都被跳过:
 *         乐谱渲染队列 · 断点续传(W413) · 语言轨临时地址转存(W414) ·
 *         封面转存(W458/W2423) · 资产图像转存(W2437) · 派款轮询 …
 *
 * 实测佐证: 7 天 journald 里 `[cover-rehost]` 出现 **0 次** —— 那个"每小时扫一遍"
 * 的循环从来没有被创建过。一行语法错, 悄悄关停了全部启动后台工作。
 *
 * 【为什么是继续而不是中止】启动期的迁移失败有两种: 真的坏了, 和这种"早就是死码"。
 * 中止的代价是整台服务器的后台工作全停且没人知道; 继续的代价是一条迁移没生效,
 * 但它【被大声记下来了】, 而且不会连坐别人。两害相权, 继续 + 吵闹。
 *
 * 「纪律会松, 结构不会。」—— 平台铁律。这里补的正是结构。
 */
export async function runMigrations(): Promise<void> {
  const dir = path.join(__dirname, "..", "..", "migrations");
  const entries = await fs.readdir(dir);
  const files = entries.filter((f) => f.endsWith(".sql")).sort();
  if (!files.length) return;
  const failed: { file: string; message: string }[] = [];
  await withClient(async (client) => {
    for (const file of files) {
      const sql = await fs.readFile(path.join(dir, file), "utf8");
      if (!sql.trim()) continue;
      try {
        await client.query(sql);
      } catch (err) {
        /* 单文件隔离: 记下来, 接着跑下一个。绝不让它冒泡出去 ——
         * 冒出去就会被 start() 的 catch 吞成「degraded mode」, 而那一吞
         * 等于把后面所有启动后台任务一起关掉(见上面的说明)。 */
        const message = err instanceof Error ? err.message : String(err);
        failed.push({ file, message });
        console.error("[migrate] ✗ %s —— %s (已跳过, 继续执行其余迁移)", file, message);
      }
    }
  });
  if (failed.length) {
    /* 汇总必须打印【清单 N / 实际 M】—— 「校验器必须报自己的漏」。
     * 只打单条失败, 下一个人看日志时很容易以为"就这一条"。 */
    console.error(
      "[migrate] 共 %d 个迁移文件, %d 个失败: %s",
      files.length, failed.length, failed.map((f) => f.file).join(", "),
    );
  } else {
    console.info("[migrate] %d 个迁移文件全部执行完毕", files.length);
  }
}
