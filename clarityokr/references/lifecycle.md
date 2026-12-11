# 进度、复盘、重生成

只在用户要记进度、写复盘、重生成关键结果或保存文件时读这一页。文本上限以 `scripts/okr.mjs` 的 LIMITS 为准。

## 进度

- 进度和状态的取值以 `scripts/okr.mjs` 的校验为准。没填过的进度是 `null`。
- 整体进度是未移除、且已有进度的关键结果的平均值，四舍五入。移除的不计入。
- 当前进度和状态写在关键结果上。用户要留下改动历史时，另写同目录的 `<文件名>.progress.jsonl`，一行一条：`{ "krId", "kind": "set" | "revert", "value", "status", "recordedAt" }`。撤回最近一条时追加 `kind: "revert"`，并把关键结果恢复成被撤回之前的进度和状态。已写下的行不改。主文档不设 `progressLog` 字段，校验器会拒绝未知字段。
- 核对：`node scripts/okr.mjs check-progress <文件.json> <文件.progress.jsonl> [--previous <更早的.jsonl>]`。日志里的最后状态必须等于关键结果上的进度和状态；`--previous` 要求新文件只在末尾追加。

## 复盘

三段：`wentWell`（做得好）、`fellShort`（没做到）、`nextSteps`（下一步）。

第一次保存时冻结 `snapshot`：当时每条关键结果的 id、statement、successMetric、progress、status、removed。同时写下 `snapshotAt`，并让 `savedAt` 用同一个时间。之后改文字、进度或移除，只更新 `savedAt` 和三段正文，不改 `snapshot` 和 `snapshotAt`。

核对两次保存：`node scripts/okr.mjs check-review <之前.json> <之后.json>`。第一次保存的快照必须盖住当时每一条关键结果。之后的保存改掉快照或 `snapshotAt` 会被拒绝。

## 重生成

重生成只换关键结果的文字和度量。目标句保持不动。没有可用列表就什么都不改。

匹配规则：

- 返回的 id 对得上现有未移除的关键结果：保留原 id、进度、状态和复盘快照里的身份，只换 statement 和 successMetric。同一个 id 只用一次。
- 对不上或没有 id：新 id，进度 `null`，状态 `not_started`。在给用户看的稿里标「新增」。
- 全量重生成时，没被任何返回 id 对上的现有关键结果改为移除：设 `removedAt`，保留进度和状态，标「已移除」。列表顺序改成模型返回的顺序。
- 只重生成用户点名的几条时：没点名的原样保留，顺序不动；点名了但没回来的那条改为移除；没有 id 的返回项忽略。

核对：`node scripts/okr.mjs check-regen <之前.json> <之后.json> --returned <返回.json> [--selected id,id]`。没有 `--selected` 就是全量。返回列表为空或某条没有 statement 时，文档必须保持原样。

度量沿用「目标值 + 怎么量」。模型没给度量就写 `null`，渲染成「未设置」。不要编一个数。

## 保存与导出

用户要求保存时才写文件。主文件是校验器能通过的 JSON。阅读稿用 `node scripts/okr.mjs render <file.json>` 生成，不要另写一份措辞不同的 Markdown。

两份文件并排：`okr.json` 与 `okr.md`。用户另给路径时用那个路径。

导入前先 `check`。id 与当前文档冲突时，先列出两边的目标和关键结果，等用户选择覆盖或跳过，再写文件。
