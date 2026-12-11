---
name: clarityokr
description: "用 ClarityOKR 的澄清流程把模糊意图写成一条 Objective 和可度量的 Key Results：一次只问一个互斥选择题，再起草、修改、记进度、复盘、重生成或导出。用户提到 ClarityOKR、澄清目标、写 OKR、关键结果、便签复盘、重新生成 KR，或只给出「提高效率」这类含糊目标时使用。"
license: MIT
compatibility: Requires Node.js 20 or newer to run scripts/okr.mjs.
metadata:
  version: "0.1.1"
  source: "Jackela/ClarityOKR v0.3.9 contracts (4cc69ed)"
---

# ClarityOKR

宿主里的模型就是澄清者。不要去调桌面应用的 `/v1/responses`，也不要打开 `clarityokr.db`。桌面版把提问外包给了一个没有提示词的 HTTP 载荷；这里的步骤补上那一层。

文档写在这次对话里，或写进用户指定的 JSON 文件。Markdown 只是 `scripts/okr.mjs render` 的输出。起草和修改前先读 `scripts/okr.mjs` 顶部的 LIMITS，字数、选项数和关键结果条数都以那一块为准。

## 1. 收下意图

用用户的原话作 `intent`。去掉首尾空白后短于 LIMITS 的 `intent`，就先问他想达成什么。

完成：意图达到 `intent` 的最短长度，或用户直接给出了要修改的 OKR 正文。

## 2. 一次问清一个岔路

一次只提一个问题，选项个数用 LIMITS 的 `optionsMin`–`optionsMax`，并且互斥。选项要是真正的分叉（对象、周期、约束、拿什么当证据），不能是同一句话的几种说法。标签不超过 LIMITS 里的 optionLabel。

宿主有单题选择题时用它，否则编号列出并等待。用户选一个，记下 `selectedOptionId`，再决定下一问。已经由上一个答案决定的事不再问。

停的时候：剩下的不确定已经不会改变目标句，也不会改变关键结果用什么证据。默认最多 5 个已回答的问题；用户要求继续才加问。起草前丢掉最后一个没人回答的问题。用户中途要求直接生成，就用已经回答的部分，并注明还没问清的点。

会话状态只有三档：`collecting`（还在问）、`ready`（够写草稿了）、`completed`（用户收下或结束）。`ready` 之后又答了一题，回到 `collecting`，直到再次够写。

完成：每个保留下来的问题都有且只有一个选项，状态是 `ready`；或者用户跳过访谈并给出了正文。

反例。意图是「提高团队交付效率」。不要问「提升效率 / 优化流程 / 加强协作」。要问「这个季度要证明的变化是哪一种」，选项如「同样人数，周期变短」「同样周期，缺陷变少」「同样产出，投入变少」。

## 3. 写一条草稿

一条 Objective：定性方向，周期内能感到价值变了，不是任务清单。周期用 `YYYY-Q[1-4]`，用户没定就是 `null`。

首次草稿的未移除关键结果条数用 LIMITS 的 `draftKrMin`–`draftKrMax`。用户之后增删时，总数不超过 `krMax`。每条是结果，不是动作：有 statement，并有 successMetric（要达到的值，加上怎么量）。用户没给过的基线、负责人、数据源，问他，或把度量留空。没有 owner 字段。

把文档写成临时 JSON，运行本技能目录里的：

```bash
node scripts/okr.mjs check --draft <file.json>
```

校验失败就改文档再跑，不要把失败稿给用户。通过后用 `node scripts/okr.mjs render <file.json>` 的原文给用户看。

完成：`--draft` 退出码为 0，并且用户看到的就是那次 render。

## 4. 等人收下

用户可以改字、增删关键结果、要求重生成，或要求保存。改字之后用 `check`（不加 `--draft`）再渲染。用户明确收下后把 `status` 设为 `completed`。

完成：用户做了选择，或还在等他回复。不要替他确认。

## 5. 进度、复盘、重生成、保存

只有用户要记进度、写复盘、重生成关键结果或保存文件时，读 [references/lifecycle.md](references/lifecycle.md)，按那里的身份规则改同一份 JSON。改完用同一页里的 `check-review`、`check-progress` 或 `check-regen` 核对；只通过 `check` 还不够，形状合法也不代表身份没被改掉。

保存时写两份并排的文件：校验通过的 JSON，以及 render 出来的 Markdown。用户没要文件之前，文档留在对话里。
