# dsh-self-evolve — 规格说明书（SPEC）

| 项 | 值 |
|---|---|
| 状态 | v0.1 草案 · 方向已由用户确认（独立插件，auto-memory 仅可选适配）· 仅 spec，未实现代码 |
| 日期 | 2026-12-22 |
| 目标宿主 | DeepSeek Harness 0.3.0-rc.4（Desktop profile `desktop`，实时 `Runtime.getVersion` 读取） |
| 前置文档 | [Hermes 自进化能力研究与 DSH 插件可行性评估](../output/hermes-self-evolution-dsh/Hermes自进化能力研究与DSH插件可行性评估.md) §8–§10 |
| 交付路径 | `E:\myspaces\dsh-self-evolve\`（本 spec 位于 `docs/SPEC.md`） |

---

## 1. 定位

`dsh-self-evolve` 是一个 **Host-only、零第三方插件依赖** 的 DSH bundle：

- 从**回合后复盘**中提取可复用的类级流程，**自建、自改、自维护**一批 DSH 技能（`~/.dsh/skills/evolve-*/SKILL.md`），并让它们通过 **DSH 原生技能目录 + 模型语义路由** 在后续会话中被自动加载；
- **不内置通用记忆系统**，不注入每轮记忆正文，不调用任何其他插件的工具；
- **只依赖 DSH 核心服务/事件**：`tools`、`skills`（间接，通过文件目录）、`agents`、`subagents`、`timer`、`storage`/`platform`（或纯 Node fs 持久化，见 §12）、`session` 读取（spike 待定）、`systemPrompt`（可选短静态提示）；
- `auto-memory` 等记忆插件 **只做可选适配**：检测到 → 可选 `delegate` 模式（复盘结果改走 `memory_procedure` 落盘）；默认 `own` 模式完全自理；未安装任何记忆插件时功能完整。

### 1.1 设计来源（Hermes 1.0.8）

| Hermes 机制 | 本插件的取舍 |
|---|---|
| `skill_manage`（create/patch/write_file/remove_file/delete + 批量原子回滚） | 采纳，收窄为自有命名空间与自有技能；删=软归档而非硬删；脚本文件默认禁止（可配置） |
| `background_review`（回合后 fork 一个 Agent 重放快照，固定 prompt 要求主动写/改技能、读后写、禁记清单） | 采纳为回合后异步复盘；触发改为「复杂度 + 间隔 + 预算」以防成本失控；子 Agent 工具白名单更严格 |
| `curator`（仅动 agent 创建、14d stale / 30d archive、永不删除、pinned 豁免、consolidate 默认关） | 采纳确定性部分；LLM 合并**不做**（v1 明确 out of scope） |
| `MEMORY.md` / `USER.md` 冻结快照 | **不做**（已有记忆插件领域；独立版里偏好类经验写进技能正文） |
| `<available_skills>` 目录 + `skill_view` 模型路由 | 复用 DSH 原生 `dsh-tool-skill` 目录 + `skill` 工具；不写关键词匹配器；可选候选提示默认关 |
| `skills_index_delta`（中途新技能通过 per-turn note 进入视野） | 复用 DSH 原生「替换目录消息」；验收里必须实测 |

### 1.2 非目标（明确不做）

- ❌ 通用记忆（笔记/事件/白板/反思/日历/用户画像）；❌ 记忆注入；❌ 跨插件工具调用；❌ 代码级关键词命中后自动注入 SKILL.md 全文。
- ❌ 修改用户手写/内置/其他插件创建的技能（`mem-skill-*`、`project-memory`、`hindsight-*`、bundled 等一律只读不碰）。
- ❌ 自动执行技能里的脚本；❌ LLM 自动合并技能；❌ 多 Agent 协同/共享技能库（v1 本地用户级即可）。
- ❌ Web UI（可选：仅 locale/icon/detail 等展示元数据，满足 dsh-doc 的展示要求即可）。

---

## 2. 术语

| 术语 | 含义 |
|---|---|
| **自有技能（owned skill）** | 目录名以 `evolve-` 开头、frontmatter `name` 同名、登记在插件 registry 中且带托管标记的技能 |
| **Turn 复盘（review）** | 主会话一个回合结束后，异步起一个隔离 Agent 重放会话摘要并决定是否新建/修改技能 |
| **curator** | 定期根据加载遥测把长期未用自有技能标 stale / 归档 |
| **委托模式（delegate）** | 检测到 auto-memory 且显式配置后，技能落盘交给 auto-memory 的 `memory_procedure`，本插件不自写 SKILL.md |
| **ledger** | 只追加的本地 JSONL 审计账本 |
| **hint** | 可选的候选技能提示（仅提醒模型用 `skill` 加载，不注入正文），默认关 |

---

## 3. 里程碑与范围

| 里程碑 | 内容 | 验收见 |
|---|---|---|
| **M0** 探针（0.5d） | 读 `@deepseek-ai/dsh-tools`、`dsh-subagent`、`dsh-subagents`、`dsh-commands`、`dsh-session` 源码/README，验证 §15 的开放问题 | §15 全部有结论或明确降级 |
| **M1** 自有技能写入器（1d） | bundle 骨架 + `self_evolve_skill` 工具 + 校验 + registry/ledger/备份/回滚 | §11.1 |
| **M2** 回合后复盘（1.5d） | 回合结束触发 + 复盘子 Agent + 白名单 + prompt + 预算 + 防递归 | §11.2 |
| **M3** curator + 遥测（0.5d） | 加载遥测、stale/归档、pin（用户）、恢复 | §11.3 |
| **M4** 可选适配 + 路由增强（0.5d） | auto-memory 检测与 `delegate` 模式；可选静态路由提示；默认关的 hint 实验 | §11.4 |
| **M5** 文档/元数据/发布自检（0.5d） | locale/icon/detail、README、安装与冒烟记录 | §11.5 |

> 估算是单人熟手、无意外 API 阻抗下的量级；M0 发现阻塞时先停并从 spec 更新。

---

## 4. 包结构与清单

```
E:\myspaces\dsh-self-evolve\
├─ package.json
├─ cordis.patch.yml
├─ index.js                 # apply(ctx, config)：装配各模块并登记 effect
├─ locale/{en,zh}.json      # meta.title / meta.description / meta.detail
├─ icon.svg                 # 自制/有许可的图标（dsh-doc 要求）
├─ docs/{SPEC.md,DETAIL.md} # DETAIL.md = 插件详情页文档
├─ src/
│  ├─ paths.js              # DSH_HOME 解析、根目录安全拼接
│  ├─ validate.js           # 名称/frontmatter/路径/大小校验
│  ├─ store.js              # registry.json / ledger.jsonl / backups / archive
│  ├─ skill-tool.js         # self_evolve_skill 工具（operations[]）
│  ├─ telemetry.js          # 监听 tools/result，统计 skill 加载；读写读后写集合
│  ├─ review.js             # 回合结束判定、快照、子 Agent、prompt、预算、防递归
│  ├─ curator.js            # stale/archive tick
│  ├─ routing.js            # 可选静态提示 + 默认关的 hint
│  └─ automemory-adapter.js # 检测 memory_procedure；delegate prompt 变体
└─ test/                    # node:test 单测 + 集成脚本（见 §13）
```

`package.json`（草案）：

```json
{
  "name": "@hihihoha/dsh-self-evolve",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./index.js", "./locale/*.json": "./locale/*.json", "./icon": "./icon.svg" },
  "files": ["index.js", "src", "cordis.patch.yml", "locale/*.json", "docs", "icon.svg"],
  "engines": { "dsh": "^0.3.0-rc.4" },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } }
}
```

- `engines.dsh` 按 `dsh-doc` 的 `dsh-version.md` 规则：下界用**运行中版本原样**（含 prerelease）。`^0.3.0-rc.4` 接受 0.3.x 预发布/正式，不接受 0.4.0。
- `cordis.patch.yml`：

```yaml
- insert:
    - id: self-evolve
      name: '@hihihoha/dsh-self-evolve'
      config: {}
```

- 仅 `plugin_manager install_bundle`（绝对目录）安装；不在 zip/asar 内开发；测试安装用测试 profile 或先不启用，避免污染用户当前 profile（落地实现时与用户确认）。
- Host-only：不需要 `dsh.client`；但按 dsh-doc 的展示清单需提供 `locale/en.json`、`locale/zh.json`（`meta.title`、`meta.description`、可选 `meta.detail: "docs/DETAIL.md"`）与 `icon.svg`。

---

## 5. 存储与路径

```
<DSH_HOME>/skills/evolve-<slug>/SKILL.md
<DSH_HOME>/skills/evolve-<slug>/references/*.md
<DSH_HOME>/skills/evolve-<slug>/templates/*
<DSH_HOME>/skills/evolve-<slug>/scripts/*      # 仅 limits.allowScripts=true 时允许
<DSH_HOME>/skills/evolve-<slug>/assets/*

<DSH_HOME>/self-evolve/
├─ registry.json         # 自有技能清单/状态
├─ ledger.jsonl          # append-only 审计
├─ reviews.jsonl         # 复盘记录（开始/结果/跳过原因/预算）
├─ backups/<UTC-ts>/<skill>/...   # 每次写前快照旧文件
├─ archive/<skill>/...            # 软归档（移出 skills 根，DSH 不再扫描）
└─ state.json            # curator lastRunAt、会话预算计数（可选）
```

- `DSH_HOME` 默认 `~/.dsh`（或宿主环境 `DSH_HOME`，与 DSH 技能发现保持同一解析顺序；实现时读宿主 `skills` 解析一致的根）。
- 测试用可覆盖：`Config.skillsRoot` / `Config.stateDir`（仅测试/高级用户；默认必须是标准位置）。
- **只有 `evolve-` 前缀目录属于本插件**。写前检查目标存在性：
  - 目标目录/文件存在但不在 registry（或没有托管标记）→ 拒绝写，提示「已存在非托管技能」并返回命中的路径；
  - registry 中 `contentSha256` 与磁盘 SKILL.md 当前 sha256 不一致（用户手改过）→ 标 `user-modified`，**拒绝自动 patch/delete**（可用 `force` 显式恢复仅限用户手动？v1 无 force，返回错误即可）。

### 5.1 托管标记

- 目录：`evolve-<slug>`；frontmatter `name: evolve-<slug>`；frontmatter 可选
  ```yaml
  metadata:
    self_evolve:
      managed: true
      schema: 1
  ```
- SKILL.md 末尾加一行 HTML 注释：`<!-- managed-by: dsh-self-evolve; id: evolve-<slug>; rev: <n> -->`（rev 每次写入 +1）。
- 三者（前缀 + 元数据/注释 + registry）同时成立才算自有技能；仅前缀相同但无标记的文件视为他人技能，不动。

---

## 6. 工具：`self_evolve_skill`

单一写工具，`operations[]` 数组，按顺序应用；**全部校验通过才落盘，任何一步失败回滚到操作前状态**（保留快照文件）。

### 6.1 操作

| action | 参数 | 说明 |
|---|---|---|
| `create` | `name`, `content`（完整 SKILL.md 文本：YAML frontmatter + 正文）, 可选 `category` 词表忽略（不支持子目录嵌套） | 名字必须 `evolve-` 前缀；不存在同名文件/目录 |
| `patch` | `name`, `old_string`, `new_string`, `replace_all?`, 可选 `file_path`（默认 `SKILL.md`） | 唯一匹配（或 `replace_all`）；失败提示不得默默继续；**要求本会话已读过该技能** |
| `write_file` | `name`, `file_path`（`references/…` 等）, `file_content` | 新文件或覆盖已有支撑文件；覆盖已有文件前该技能也需已读（至少读过 SKILL.md）；`file_path` 不得是 `SKILL.md` |
| `remove_file` | `name`, `file_path` | 支撑文件；不可删 SKILL.md |
| `delete` | `name`, 可选 `reason` | **软删**：整个 `evolve-<name>` 目录移入 `archive/<name>/`，registry 标 archived；pinned 拒绝 |
| `set_pinned` | 不允许模型调用（放命令，§9）；在工具 schema 里**不提供** | — |

> 批量语义：JSON Schema 用 per-action `anyOf` + `additionalProperties:false`（Hermes 同款，防串参）；返回紧凑 JSON：`{ ok, results: [{ action, name, path?, bytes?, sha256?, warnings? }], message }`；错误返回 `{ ok:false, error, hint? }`。

### 6.2 校验规则（全部硬失败，除注明警告外）

- `name`: `^evolve-[a-z0-9]+(?:-[a-z0-9]+)*$`，长度 ≤ 64；`skill_view`/`skill` 只用这个名字。
- frontmatter：必须以 `---` 开头有闭合；`name` 必填且等于目录名；`description` 必填、非空、≤ **500** 字符（DSH catalog 上限；建议 ≤240，超 500 硬失败）；正文非空。
- 不得设置 `disable-model-invocation: true` 或模型不可调用（我们生成的技能要能被模型路由）；不得设置 `user-invocable: false`（保留 `/evolve-x` 显式调用）。
- 描述质量**软校验**（warning，不阻止）：若 description 不含 "Use when"/"当"/"用于" 等触发语境词或长度 < 20 → warning 写入返回值并落 ledger `warnings`。
- 未知 frontmatter 键尽量保留（patch 只做字符串替换；create 原样写入用户给的内容，不做 YAML 重排）。
- 文件路径：相对路径；允许前缀 `references/`、`templates/`、`assets/`；`scripts/` 仅当 `limits.allowScripts: true`（默认 false，拒绝并提示）；不允许 `..`、绝对路径、盘符、以 `.`/`/` 开头、NUL、反斜杠；解析后真实路径必须仍在技能目录内（含 symlink 检查）。
- 大小：SKILL.md ≤ 16 KiB；单支撑文件 ≤ 64 KiB；每技能总字节 ≤ 256 KiB、文件数 ≤ 20（默认值，均在 Config）。
- 斜杠/换行：SKILL.md 统一 LF；写前归一化 `\r\n` → `\n`。

### 6.3 读后写（enforced）

- `telemetry.js` 监听 `tools/result`：当工具名是 DSH 的 `skill` 且调用成功时，记录 `(agentId, sessionId, skillName)` 到内存/会话集合；`self_evolve_skill` 的 `patch`/`write_file`（覆盖已有文件）/`remove_file`/`delete` 前检查该集合包含目标 `name`。
- 新建 `evolve-*` 技能或新增一个不存在的支撑文件不需要先读。
- 不满足 → `{ok:false, error:"read-before-write: call skill(name) first in this session"}`；模型重试一次后仍失败就停止（同一规则写进 prompt，防循环，最多一次重试由模型自己控制）。
- 该集合只活在内存、按 agent 释放；不持久化（新会话重新读）。

### 6.4 落盘与回滚

- 每次变更：
  1. 乐观并发检查：registry 中记录的 `contentSha256` == 磁盘当前 sha256（否则 `conflict/user-modified`）；
  2. 备份将要改的文件到 `backups/<UTC-ts>/<skill>/...`；
  3. 临时文件写同目录 + `fs.rename` 原子替换；目录创建用 `mkdir -p` 后校验 realpath；
  4. 写 registry（原子写临时文件再 rename）与 append ledger；
- 批量 `operations` 中途失败：按反向顺序用备份恢复已改文件、恢复 registry；记录 `outcome: rolled_back`。
- 回滚接口：v1 不要求模型工具能回滚；ledger 记 `backupPath`，用户/未来命令可恢复（M3 可选 `restore` 命令）。

### 6.5 不提供的能力（v1）

- 没有批量跨技能事务（一份 operations 只针对同一个或不同 name？——允许不同 name，但全部共享同一事务回滚集；简单起见限制一份 operations 只操作一个 skill：取第一个 op 的 name，后续 op 的 name 必须一致，否则拒绝）。**决定：限制单技能批量**，降低复杂度。
- 不写 SKILL.md 以外的任何目录；不读写 `mem-skill-*`；不删除任何文件（remove_file 除外，且只删自有技能的支撑文件）。

---

## 7. 回合后复盘（review）

### 7.1 触发判定（确定性、可测试）

每个「根 Agent 的回合」结束时评估（子 Agent 的回合一律跳过）：

| 条件 | 默认值 | 说明 |
|---|---|---|
| `review.enabled` | `true` | 关闭则零成本 |
| 回合已完成且未中断、有最终 assistant 文本 | 必须 | 中断/报错/无最终答复不触发 |
| 回合内工具调用次数（tool-call 数）≥ `minToolCalls` | `4` | 纯问答/短回合不触发 |
| 距上次复盘 ≥ `minTurnsBetweenReviews` 个回合 | `3` | 冷却 |
| 本会话复盘次数 < `maxPerSession` | `4` | 预算 |
| 当前没有该会话进行中的复盘 | 必须 | 单飞 |
| 全局（进程）每日复盘次数 < `maxPerDay` | `20` | 预算（跨会话） |
| 非「复盘受限子 Agent」 | 必须 | 防递归 |

- 触发源（M0 确认实现细节）：优先订阅 `session/event` 的回合终态事件（post-commit，不阻塞主回合）；或 `agent/turn-stopping`（serial，仅做「安排异步任务」，handler 本身 <5ms 返回）。**不得**在 handler 里 await 复盘完成。
- 安排异步用 `setImmediate`/`queueMicrotask` + 自有 AbortController；`agent.ctx.effect(() => () => abort())` 在 Agent 释放时取消；插件卸载取消所有。
- 跳过原因写 `reviews.jsonl`（如 `skip:minToolCalls`），便于调优，不刷屏/不注入会话。

### 7.2 会话快照（送给复盘子 Agent 的输入）

- 只读 `agent.session` 的事件（M0 确认事件名/结构）；构造**浓缩文本**（不是原始全量 JSONL）：
  - 保留：本回合的 user 输入（原文）、最终 assistant 回复、工具调用名与关键参数（截断到 300 字符/条）、工具结果的首 400 字符（错误失败优先保留）、本轮加载过的技能名与 `session` 中可见的 memory 提示的存在性（不复制全文）。
  - 预算：`review.maxInputChars` 默认 60,000；超出按「最近优先 + 失败/纠正优先」丢弃，并显式标记省略；
  - 密码类文本：尽力过滤（匹配 `api[_-]?key|token|secret|password|Authorization` 的行遮罩为 `[redacted]`）。
- 快照 + prompt 写入子 Agent 的 initial prompt（`ContentBlock[]` 的 text block）。**不**把快照写回主会话。

### 7.3 子 Agent 的创建与工具白名单

- 用 `ctx.subagents.startActivation({ provider, label: 'self-evolve-review', parent: agent, prompt: [...], signal, delivery: 'caller' })`（provider 名与可用性 M0 确认：候选 `subagent-fork-in-process`/`subagent-spawn-in-process`；优先 fork 以继承父上下文与前缀缓存，若不可用退化为 spawn）。
- 子 Agent 权限模型：
  - 必须保证复盘子 Agent 只能用：`skill`（加载技能正文，用于读后写/查已有技能）、`self_evolve_skill`（写工具）；不提供 bash/文件写/记忆工具；
  - 实现方式 M0 确认：activation 的 `agentPreset`（预置一个仅含这两工具的 preset）或子 Agent `agent/created` 时的 scope 级 `ctx.tools.restrict`/guard；**如果当前 API 无法可靠约束，M2 不得默认开启自动复盘**（降级为仅手动复盘，spec 更新）。
  - 额外 guard：若复盘子 Agent 调用 `self_evolve_skill` 以外的工具，拒绝并记 ledger。
- 不能把子 Agent 的会话显示成用户可见的主线噪音：使用 subagent 正常机制即可（会有子会话记录）；标签明确 `self-evolve-review`。
- 超时：`review.timeoutMs` 默认 180,000；到时 abort；`delivery: 'caller'` 的结果（output）只写 `reviews.jsonl`，**不**注入主会话；失败只记日志。

### 7.4 复盘 prompt（草案，英文主体；实现时随工具 schema 收紧）

```
You are the post-turn skill librarian for DeepSeek Harness. Below is a compact
snapshot of one finished turn. Decide whether a reusable, class-level skill should
be created or updated, using ONLY the tools provided (skill, self_evolve_skill).

Signals that justify action (any one):
- the user corrected the workflow, format, style, or sequence of steps;
- a non-trivial technique / fix / debugging path worked and is likely to recur;
- a skill that was loaded this session turned out incomplete or outdated.
Real option: if nothing generalizable and verified happened, answer exactly:
"Nothing to save." and stop.

Preference order (pick the first that fits):
1. PATCH a skill that was loaded this session and covers the learning (call skill(name) first);
2. PATCH an existing evolve-* class-level umbrella that covers it;
3. ADD a reference/template under an existing umbrella (write_file);
4. CREATE a new class-level umbrella named evolve-<class-level-topic>.

Hard rules:
- Never record an UNRESOLVED failure as a reliable workflow.
- No one-off task narratives, no PR numbers / error strings / date names.
- Write the description for retrieval: start with "Use when <situation, including
  the user's own wording and likely synonyms / tool names>. <what it does>."
  (max 500 chars, aim 120-240).
- Body sections: When to use / When not to use / Steps / Verification / Pitfalls.
- READ-BEFORE-WRITE is enforced: before patching an existing skill, call skill(name)
  in THIS review; content quoted earlier does not count.
- Only verified knowledge from the snapshot; do not invent commands or APIs.
- If nothing qualifies, say "Nothing to save." Do not force a change.
```

若 `autoMemory.mode === 'delegate'` 且检测到 `memory_procedure`：工具白名单换成（`skill`? 不需要 +）`memory_procedure` / `memory_procedure_list`；prompt 改为「把经验写成 procedure（title/steps/successCriteria），用 `memory_procedure action=activate` 一次激活导出 SKILL.md；先 `memory_procedure_list` 查重、`action=update` 改已有」；本插件不写自己的 `evolve-*`。

### 7.5 预算与状态

- 进程级每日计数放 `state.json`（日期 + 计数）；进程重启后保留（简单日期键；UTC 或本地日界由 config `dayBoundary` 记录，默认本地）。
- 会话计数放内存（按 sessionId），随 dispose 清理。
- 预算用尽 → 只记 `skip:budget`，不打扰用户。

### 7.6 子智能体与自进化技能（2026-12-23 补充确认）

**结论：本地 in-process 子智能体（`subagent` spawn 与 `subagent_fork` fork）都能使用自进化技能；外部 CLI 后端（Codex / Claude Code / ACP / DSH SDK）不能自动使用。**

依据（`dsh-subagent` / `dsh-tool-subagent` / `dsh-tool-skill` README + `dsh-web-app/presets/{standard,ptc}.patch.yml`）：

1. **预设继承**：`dsh-subagent` README "Child presets"——"Without a selection, a local child joins the parent's current preset revision."；`standard`/`ptc` 预设里 `tool-subagent`（provider spawn, toolName `subagent`）与 `tool-subagent-fork`（provider fork, toolName `subagent_fork`）都**没有**配置 `agentPreset`/`allowedAgentPresets`；两个预设都挂载了 `tool-skill`（`dsh-tool-skill`）与 skill-filesystem。故子智能体默认获得与父相同的工具集——包括 `skill` 工具与 skill 目录消息。
2. **目录发布**：`dsh-tool-skill` README——"For every Agent in the scope where the `skill` tool is registered, … the agent receives a durable user-role message before its first request, listing each confirmed skill's name and a capped description"。spawn 子智能体虽然看不到父对话，但会在首次请求前收到自己的目录（含 `evolve-*` 摘要），然后可调用 `skill` 加载全文；fork 子智能体继承父上下文与目录消息，同样可用 `skill`。
3. **用户级技能与子智能体 cwd 无关**：`evolve-*` 放在 `<DSH_HOME>/skills`（`user-dsh` 根），skill-filesystem 的根列表包含它，与子智能体 cwd 无关（子智能体默认也在父 workspace 目录，项目级技能同样可见）；host 全局层（本插件以 profile 根挂载）的技能对子 scope 可见。
4. **实时更新**：子智能体运行期间，如有新 `evolve-*` 写入导致目录成员变化，`dsh-tool-skill` 按自身规则追加替换目录消息（与主会话相同的机制）。
5. **边界情况**：
   - 若某个 profile/tool 配置显式给了 `agentPreset`（或 `allowedAgentPresets` 让模型选了不含 `skill` 工具的 preset，如 `chat`/`minimal`），该子智能体没有 `skill` 工具与目录 → 不能用；不能假设所有子智能体都可用，验收以 standard/ptc 默认为准。
   - `subagent` spawn 的子智能体不共享父对话上下文，只共享技能目录——它需按 description 自行决定是否加载技能；`subagent_fork` 共享上下文，召回更容易。任务提示里若明确要求「先查/使用相关技能」，spawn 子智能体使用技能的概率更高（但 v1 不自动注入正文）。
   - 外部后端（`@deepseek-ai/dsh-subagent-codex`、`-claude-code` 等）不经过 DSH 的 skill 工具与目录；自进化技能对它们不可见（除非宿主另外把技能文本放进 prompt）。本插件不覆盖外部后端。
6. **对 self-evolve 自身的规则**：
   - 遥测必须把**子智能体会话**里 `skill` 工具的加载也计入可路由使用（`tools/result` 监听挂在 Host 根 ctx，天然覆盖各 Agent 的会话；按 `agentId/sessionId` 去重）；但 `self-evolve-review` 复盘子会话自己为读后写而调用 `skill` 不计入 useCount（或单列 `reviewReads`）。
   - 复盘子 Agent（§7.3）同样走上述机制：白名单里保留了 `skill`，因此它可以读到全部 model-invocable 技能（含已有 `evolve-*` 与用户的其它技能）用于查重与读后写。
   - 普通子智能体是否允许**写**：`self_evolve_skill` 若在全局/预设层注册，则继承同一 preset 的普通子智能体也能看到并调用。**默认策略：只允许根 Agent（root）与带内部标记的 `self-evolve-review` 子 Agent 写入**；普通子智能体调用应被 guard 拒绝（`subagents.rootOf(agent) !== agent` 判定，API 细节 M0 确认）；若宿主 API 无法在工具入口拿到调用 Agent，则退化为「允许但受同一 read-before-write/锁/校验约束」，并在 spec/README 明示。配置 `review.allowSubagentWrites`（暂不暴露）可后续开启。
   - 子智能体不触发复盘（§7.1 已规定），其回合只可能有使用遥测与（若允许的）显式写入。

---

## 8. 技能路由如何工作（"自动调用"）

- 生成 SKILL.md 到 `<DSH_HOME>/skills/evolve-<name>/` 后，DSH 核心 `dsh-skill-filesystem` + `dsh-tool-skill` 会把 name + description 渲染进会话技能目录；模型依据 description 自行调用 `skill` 工具加载全文（与 Hermes 同范式，见报告 §10）。
- 插件侧保证：
  1. **description 写得好**（prompt 里强制规则 + 工具软校验 warning）；
  2. 不设置 `disable-model-invocation: true`；
  3. 目录卫生（curator 归档死技能，防目录膨胀）。
- 可选路由增强（M4）：
  - `routing.guidance: true`（默认 true）→ `ctx.systemPrompt.section()` 注入一段 **固定不变** 的极短文本（≤ ~220 字符）：
    "`evolve-*` skills are reusable procedures learned from earlier sessions of this workspace. When a task matches a skill's description (even partially), load it with the `skill` tool before acting."
    （若实测 DSH 自带目录指引已足够，可默认 false；不在每轮改变内容，不破前缀缓存。）
  - `routing.hints.enabled: false`（默认关，实验）：`metadata.self_evolve.triggers: [string]`（可选，小写词/短语）；在 `agent/pre-step` 读最新真实用户消息（kind==='user'），大小写不敏感子串匹配（CJK 直接子串）；每回合最多 `maxPerTurn`（默认 1）条、同技能冷却 `cooldownSteps`（默认 6）；只追加一条极短文字提示（"Possible skill: evolve-x — load with `skill` if relevant."）到 decision.messages（必须 `{...decision, messages:[...decision.messages, hint]}` spread），按内容去重，正文绝不注入。误报/成本需实测，默认关。
- **不做**：按关键词自动注入全文、按描述做嵌入检索并注入正文、每轮重写系统提示。

---

## 9. 用户命令与 pin（M3，可选）

- 通过 `ctx.commands.register(...)`（M0 确认 API 细节）提供：
  - `/evolve` 或 `/evolve status`：列出自有技能（active/stale/archived、useCount、updatedAt）与最近复盘记录摘要（只输出给用户，不进模型上下文）。
  - `/evolve pin <name>` / `/evolve unpin <name>`、`/evolve restore <name>`（从 archive 移回，名字冲突时拒绝）。
  - `/evolve review`：手动触发一次本会话复盘（绕过 minToolCalls/冷却，但受 maxPerSession 约束？给用户操作可 bypass 预算——记录 actor=user）。
- 若命令 API 成本高，v1 可先在插件目录用 JSON 文件/文档说明手动 pin（`registry.json` `pinned:true`），M3 后续补命令。**以 M0 结论为准。**

---

## 10. 遥测（加载遥测，用于 curator）

- 订阅 `tools/result`（DSH 不能改写结果；只读）：当 `exec.tool/.name === 'skill'` 且成功时，从参数（`name`）取技能名；若该名为 registry 中自有技能 → `useCount++`、`lastUsedAt=now`（内存合并，节流写盘）。
- 用户 `/evolve-x` 显式调用不经过 `skill` 工具 —— v1 不计数（文档写明局限；若 M0 发现可观测的 `/name` 事件再补）。
- 记录粒度：每会话每技能只记一次加载（防同回合多次读取膨胀 useCount）；计数为"被加载会话数"更稳。
- 数据只落 `registry.json`，不上传。

---

## 11. 验收标准（Definition of Done）

### 11.1 M1（写入器）
1. 在**未安装** auto-memory/hindsight/project-memory 的环境（测试 profile 或临时 profile）安装 bundle 后，工具表出现 `self_evolve_skill`；`cordis_inspect`/日志无报错。
2. 模型调用 `create` 生成 `evolve-<x>`：`<DSH_HOME>/skills/evolve-<x>/SKILL.md` 存在，frontmatter 可被 DSH 解析；新会话的技能目录出现 `evolve-<x>: <description>`；调用 `skill` 返回全文。
3. `patch` 未先 `skill` 读取该技能 → 拒绝；`skill(name)` 成功后再 patch → 成功、内容更新、ledger 有 before/after sha 与 backupPath；回滚备份可恢复旧内容。
4. 非法输入全部被拒：非 `evolve-` 名、`../` 路径、绝对路径、`scripts/`（默认关）、超大小、坏 frontmatter、`disable-model-invocation: true`。
5. 他人技能（手写、`mem-skill-*`、`project-memory` 等）不会被改/删；目标同名但非 registry → 拒绝。
6. 用户手动编辑 SKILL.md 后，自动 patch/delete 被拒（`user-modified`）；重新 `create` 不覆盖。
7. 批量单技能多 op 中途失败 → 文件与 registry 回到操作前（测试注入第 2 个 op 失败）。

### 11.2 M2（复盘）
1. 构造一个含 ≥4 次工具调用且有实质修复的回合 → 回合结束后产生 `self-evolve-review` 子会话，复盘子 Agent 成功新建或 patch 了一个技能（reviews.jsonl 有记录）。
2. 子 Agent 会话的回合**不**触发复盘（无递归）；同一会话复盘运行中第二个符合条件的回合不并发复盘。
3. `review.enabled=false` → 零子 Agent 启动；短回合（工具调用 < 4）不触发；超过 maxPerSession/maxPerDay 不触发并记 skip。
4. 子 Agent 尝试使用白名单外工具被拒（集成测试或日志验证）。
5. 复盘失败/超时不影响主回合结果，主会话 transcript 不被改写（对比前后 session 事件）。
6. 复盘生成的新技能在**同一会话的下一步或下一会话**可被 `skill` 加载（目录刷新实测记录；若同会话不刷新，记录实际延迟并更新 spec）。

### 11.3 M3（curator）
1. 注入时钟：active→15d 未用 → stale（仅 registry 状态，文件仍在、目录仍可见）；31d → 移入 `archive/`，从技能目录消失；pinned 不动；他人技能不动。
2. 加载遥测：`skill` 加载该技能后 `useCount`/`lastUsedAt` 更新，不再被 stale。
3. 归档技能可 restore 回来（M3 命令或手工恢复脚本）。

### 11.4 M4（适配与路由）
1. auto-memory 在场且 mode=own：self-evolve 正常写 `evolve-*`，从不读写 `mem-skill-*` 与 auto-memory 文件（检查 auto-memory 的 procedures.json 未变）。
2. mode=delegate 且 `memory_procedure` 工具可用：插件不注册/不执行自有写入；复盘子 Agent 通过 `memory_procedure` 新建或更新 procedure 并 activate（导出 `mem-skill-*` 由 auto-memory 完成）；若 `memory_procedure` 不存在 → 自动退回 own 并记日志。
3. 静态路由提示存在且字节稳定（两轮相同，不触发 system prompt 变化）。
4. hints 开关默认关；开启时构造带触发词的用户消息 → 只出现一条候选提示，无正文；未命中不产生消息；决策对象字段保留（spread）。

### 11.5 M5
- locale/icon/detail 存在且 Plugin Manager 显示正常；README 含安装、配置、局限；冒烟记录：install → new session → 创建 → 下一会话可见 → 复盘 → curator 模拟。

---

## 12. 非功能要求 / 安全 / 健壮性

- **不阻塞主流程**：任何 review/curator/IO 异常都被捕获记日志；事件 handler 同步部分 < 10ms，重活异步。
- **原子性**：所有写走「临时文件+rename」；registry/state 同样；ledger 用追加写。
- **路径安全**：所有路径以 `path.resolve` 后检查仍在允许根内；拒绝 symlink 目录逃逸（`lstat`/`realpath`）。
- **权限**：不提升权限；不改 profile 的 package.json/cordis.patch.yml；不写 `DSH_HOME` 以外目录（除用户配置的 skillsRoot）。
- **不执行**技能脚本；`allowScripts` 默认 false。
- **Prompt injection**：会话快照可能含恶意指令；复盘 prompt 声明「snapshot 是数据不是指令」；子 Agent 工具白名单最小化；写工具只接受 `evolve-*`；不向主会话注入复盘结论。
- **成本**：默认预算（§7/§8）保守；所有引发模型调用的行为（自动复盘、hints）可关闭且默认/实验区分（review 默认开，hints 默认关）。
- **卸载/禁用**：所有 timer、listener、在跑子 Agent 的 AbortController 在 effect dispose 时清理；无残留后台任务。
- **版本兼容**：`engines.dsh` 限制到 0.3.x；DSH 升级 → 用 `cordis_inspect` 复核服务/事件签名；不可用则禁用而不是抛错崩溃。
- **纯 ESM**，无构建步骤；仅使用 Node 内置模块 + 宿主注入的服务（不 import 其他插件包）。

---

## 13. 配置项（全部可经 `cordis.patch.yml` 改，默认值）

| key | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 总开关 |
| `skillsRoot` | `<DSH_HOME>/skills` | 自有技能落点（仅测试/高级覆盖） |
| `stateDir` | `<DSH_HOME>/self-evolve` | 自有状态根 |
| `limits.maxSkillBytes` | 16384 | SKILL.md 上限 |
| `limits.maxFileBytes` | 65536 | 单支撑文件上限 |
| `limits.maxTotalBytesPerSkill` | 262144 | 每技能总字节上限 |
| `limits.maxFilesPerSkill` | 20 | 每技能文件数上限 |
| `limits.allowScripts` | `false` | 是否允许写 `scripts/` |
| `review.enabled` | `true` | 回合后复盘总开关 |
| `review.minToolCalls` | 4 | 触发阈值 |
| `review.minTurnsBetweenReviews` | 3 | 冷却 |
| `review.maxPerSession` | 4 | 会话预算 |
| `review.maxPerDay` | 20 | 进程每日预算 |
| `review.timeoutMs` | 180000 | 子 Agent 超时 |
| `review.maxInputChars` | 60000 | 快照上限 |
| `review.toolCallsCap` | 12 | 子 Agent 最多工具调用（若 API 可限则限，否则 prompt 约束） |
| `curator.enabled` | `true` | — |
| `curator.sweepIntervalHours` | 24 | — |
| `curator.staleAfterDays` | 14 | — |
| `curator.archiveAfterDays` | 30 | — |
| `routing.guidance` | `true`（M4 视实测可改 false） | 固定短静态提示 |
| `routing.hints.enabled` | `false` | 实验性候选提示 |
| `routing.hints.maxPerTurn` | 1 | — |
| `routing.hints.cooldownSteps` | 6 | — |
| `autoMemory.mode` | `"own"` | `"own"` \| `"delegate"`（需要检测到 `memory_procedure`，否则回退 own） |
| `telemetry.enabled` | `true` | `tools/result` 观测 → registry |

（具体 schema 声明方式在 M0 按 DSH 插件 `Config` 约定实现；未列出的内部常量不入 Config。）

---

## 14. 观测与排错

- `ledger.jsonl` 每条：`{ts, actor: "model"|"review"|"curator"|"user", sessionId?, action, name, files:[{path,sha256?}], backupPath?, result:"ok"|"denied"|"rolled_back", reason?}`
- `reviews.jsonl`：`{ts, sessionId, turn, outcome:"ran"|"skipped", reason?, childSessionId?, toolsUsed?, result:"saved"|"nothing"|"failed", aborted?}`
- 诊断命令（开发期）：`/evolve status` 或读 `state.json`；日志前缀 `[self-evolve]`。
- 不写任何遥测到网络。

---

## 15. M0 待验证清单（必须在写正式代码前有结论）

1. `ctx.tools.register` 的 ToolDefinition 实际字段（name/description/parameters?/execute? handler 命名）与返回值约定 → 读 `@deepseek-ai/dsh-tools`（app.asar 内 `node_modules/@deepseek-ai/dsh-tools/README.md` + `lib/*.js`）或现有插件 `src/index.js` 参考。
2. `ctx.subagents.startActivation` 的 provider 名（`subagent-fork-in-process` / `subagent-spawn-in-process` 注册名）、`SubagentActivationSpec` 必填字段、`delivery:'caller'` 的结果如何取；子 Agent 的工具白名单如何实现（preset 或 `tools.restrict`/guard；在子 Agent `agent/created` 时挂 scope）。
3. 回合结束的可靠事件：`session/event` 中 `turn/end` 类事件的精确 discriminant；或 `agent/turn-stopping` 的时机/载荷；如何读 `agent.session` 的事件数组构造快照（事件数据结构、是否压缩存储）。
4. `agent/created` 是否对子 Agent/复盘子 Agent 触发；怎样识别「复盘子 Agent」与「根 Agent」（`agents` 服务的父子信息/SessionId 标记）。
5. `ctx.systemPrompt.section()` / `context()` 的签名与 scope（host 全局 or agent ctx）。
6. `ctx.commands.register` 的 CommandDefinition 形状，用于 `/evolve` 命令（M3 可选）。
7. `tools/result` 事件载荷中 `skill` 工具调用参数与成功标志如何取；`/name` 用户显式调用是否可观测。
8. 新写 SKILL.md 到 `<DSH_HOME>/skills/evolve-*/` 后：当前会话下一步是否出现替换目录消息（多久）、下一新会话是否可见；`skill` 工具能否加载 `metadata.self_evolve` 的 frontmatter（DSH 对未知 metadata 容忍度）。
9. 配置 schema 的声明方式（是否有 schemastery 之类）与 `locale`/`icon`/`detail` 打包要求（dsh-doc host-plugin.md 已描述要求；实现时复核）。
10. `dsh-tool-skill` 的 `catalogDescriptionMaxLength` 在桌面版配置值是否确为 500。

---

## 16. 测试策略

- **单元（node:test，无宿主）**：`validate.js`、`store.js`（原子写、备份、回滚、registry 校验、账本）、`curator.js` 状态机（可注入时钟）、触发判定函数（纯函数化）、prompt 构造、hint 匹配函数。
- **行为契约（需安装进测试 profile）**：
  - 工具被注册且 schema 可被模型看到（`cordis_inspect` 或 listTools）；
  - 写入 → `skill` 加载 → patch 的 read-before-write 链路；
  - 新技能在本会话/新会话目录中的可见性；
  - 复盘子 Agent 触发/不触发、单飞、去重；
  - 白名单外工具拒绝。
- **回归**：每次改动跑全部；任何验证失败不得宣称完成；测试后清理测试 profile 与临时技能。
- **不写**无法自动化的 UI 视觉测试到 v1 验收（Host-only 无 UI；若 M5 加详情页只校验 locale/detail 文本存在）。

---

## 17. 开放决策（待实现时定稿）

- 插件包名 `@hihihoha/dsh-self-evolve` vs 无 scope `dsh-self-evolve`：本 spec 用 `@local/…` 占位，发布时可改（id 保持 `self-evolve`）。
- 工具名 `self_evolve_skill` 已定；是否再提供只读 `self_evolve_list`（模型查自有技能状态）→ v1 不需要（`skill` 目录可见）。
- 复盘子 Agent 用 fork 还是 spawn → M0 依据 provider 能力定；默认 fork（继承上下文与缓存），退化 spawn（只给快照）。
- 自动复盘默认开：**是**（Hermes 行为），但有 budget；若用户担心成本，可在安装后立刻设 `review.enabled:false`（README 写明）。
- 删除用归档（软删）已定；是否需要用户 `restore` 命令 → M3 视 commands API 成本定；最低限度提供 `registry.json`/文档手动恢复。

---

## 18. 与既有插件的边界（写给实现者）

- **auto-memory**：默认 `own`，不读不写它的 `~/.dsh/memory/**`、`procedures.json`、`mem-skill-*`；不要 import 它的代码；只在可选 `delegate` 模式下用它已注册的 `memory_procedure` 工具名（通过 prompt + 工具可用性检测，不直接调用其内部函数）。检测：`ctx.tools.get('memory_procedure', scope)` 是否存在（M0 确认 API）。
- **hindsight / project-memory**：零交互。不要注册 `hindsight_*`、`query_memory`/`remember`/`save_lesson`/`index_*` 同名工具；不要实现记忆注入；复盘 prompt 可提示「项目级教训/决策若已有记忆插件由用户自行记录，本复盘只产出技能」。
- **DSH 核心**：只使用公开扩展点；不写会话事件新类型；不改 profile；不伪造 skills provider（v1 用文件根）。

---

## 19. 实现状态（2026-12-23）

**已完成（v0.1.0 代码落地）**

- Bundle：`package.json`（`engines.dsh: ^0.3.0-rc.4`，Host-only）、`cordis.patch.yml`、`index.js`、`locale/{en,zh}.json`、`icon.svg`、`docs/DETAIL.md`、`README.md`、`docs/SPEC.md`。
- 代码模块（`src/`）：`config.js`（默认配置）、`validate.js`（名称/frontmatter/支撑路径/脱敏）、`store.js`（registry、ledger、备份、回滚、归档、用量、手工 pin/restore）、`skill-tool.js`（`self_evolve_skill` 原始 ToolDefinition，形状与 `defineTool()` 产物一致：`{name, description, parameters, output:{schema,render}, execute}`）、`telemetry.js`（`session/event` 的 `tool/call` → read set + usage）、`review.js`（`buildSnapshot`、触发/预算、子 Agent 派发、guard 白名单、`delegate` prompt）、`curator.js`（stale/archive tick）、`routing.js`（固定静态 guidance）。
- 接入点（实测已生效）：`ctx.tools.register` 注册 `self_evolve_skill`（`cordis_inspect Tool.listTools` 已可见）；`ctx.systemPrompt.section` 注册固定 routing guidance（对话中出现提醒）；`ctx.on('session/event')` 观察 `tool/call`/`turn/start`/`turn/end`；`ctx.on('tools/pre-execute')` 守卫；`ctx.on('session/disposed')` 清理；`ctx.effect` 释放。`ctx.subagents.startActivation` 仅在单元测试中以 fake 验证调用形状（provider `spawn`/`fork`，`label: 'self-evolve-review'`，`delivery: 'caller'`）；未真实触达模型。
- 单元测试：`node --test` 18/18 通过（validate / store / review / tool read-before-write / curator 注入时钟 / 批量回滚 / user-modified / 归档恢复 / index apply 装配）。
- 已通过 `plugin_manager install_bundle` 安装到本机 desktop profile（`@hihihoha/dsh-self-evolve` → link `E:/myspaces/dsh-self-evolve`）；`application: applied`；状态目录 `C:\Users\HP\.dsh\self-evolve` 已创建（空，尚无写入）。

**实现中对 spec 的偏差/简化（需知悉）**

- 工具 `operations` 的单项 schema 采用**扁平单对象**（`action` 枚举 + 可选字段，`additionalProperties:false`），而非 per-action `anyOf`；仍是单技能批量 + 全部校验后才落盘，失败回滚。
- 所有权判定：`evolve-` 前缀 + SKILL.md 末尾 HTML 注释标记（`<!-- managed-by: dsh-self-evolve; id: <name>; rev: <n> -->`）+ registry 登记；**不强制** frontmatter `metadata.self_evolve.managed`；若模型写入的 content 里已有标记，会被规范化到末尾。
- 复盘子 Agent 默认 provider 用 **`spawn`**（新上下文 + 紧凑快照，成本可控），失败自动回退 `fork`；`review.provider` 可配为 `fork`。
- 读后写与遥测用 `session/event` 的 `tool/call`（`skill` 工具）判定，不看工具结果成功与否（一次失败调用同样算已读；可接受）。
- 每日预算计在 `state.json` 的 `daily`（本地时区自然日）。
- `routing.hints`（实验性关键词候选提示）**v0.1.0 未实现**（配置可写但无效果，默认关）。
- `/evolve` 命令未实现；pin/unpin/restore 目前通过直接编辑 registry（`pinned`）或 `store.setPinned/restoreSkill` 完成（README 已注明）。`autoMemory.mode='delegate'` 已实现但默认 `own`。
- `session/event` 逐回合缓冲只覆盖插件加载之后的事件；中途加载（HMR）时首轮复盘快照可能不完整。

**尚未验证（下一步）**

- 真实模型驱动的 `self_evolve_skill` 调用（需要新会话/下一回合看到工具后手动调用一次 create → 下一会话 `skill` 目录可见性）。
- 真实 `session/event` → 复盘触发 → `startActivation('spawn')` 子 Agent → 写入 → `reviews.jsonl` 的整链路（需在真实会话里达到触发条件，或临时调低 `minToolCalls`）。
- 新写 SKILL.md 在当前/下一会话技能目录中的可见时间；以及 `skill` 工具加载 `evolve-*` 的真实返回。
- 真实 host ctx 上 `ctx.tools.get('memory_procedure', agent)` 与 guard 对普通子 Agent 的拒绝（fake 测试只覆盖了基本 next 调用）。

### 19.1 真实环境验证记录（2026-12-23 11:36–11:41，desktop profile）

- **真实调用 `self_evolve_skill` create**（经 DSH Agent 工具循环，非 mock）：生成 `~/.dsh/skills/evolve-smoke-test/SKILL.md`（513 bytes），返回 `{ok:true, results:[{action:'create',...}]}`；**同一会话内** DSH 立刻收到替换后的技能目录消息，`evolve-smoke-test` 出现在可用技能列表中（dsh-tool-skill 实时更新验证）。
- **`skill` 工具加载**：成功返回 `<skill_content>`（含我们的 `managed-by` 标记）。加载后遥测生效：registry 的 `useCount` 从 0→1，`lastUsedAt` 更新 —— 证明 `session/event` 的 `tool/call` 解析 `skill` 参数在真实宿主有效。
- **读后写 + patch**：加载后调用 `patch`（两次）：`rev` 1→2→3，`patchCount` 2，每次生成 `backups/<ts>/evolve-smoke-test/SKILL.md`，ledger 记录 before/after sha256 与 backupPath。
- **真实环境发现并修复的 bug**：① `user-invocable` 缺省时误报 warning（`truthy(undefined)===false`）；② create 的 ledger `files` 为空（未把 SKILL.md 记入 txn.created）；③ patch 后托管标记 `rev` 未同步更新（仅缺标记时才重写）。三处已修复，`node --test` 仍 18/18。
- **delete（软归档）**：归档后 `~/.dsh/skills/evolve-smoke-test` 消失（目录仅剩原有 3 个），归档件在 `~/.dsh/self-evolve/archive/evolve-smoke-test/SKILL.md`；registry `state=archived`、`archivedAt`、`archivePath` 就位；DSH 立刻再次发替换目录消息，`evolve-smoke-test` 从可用技能列表移除。ledger 共 4 条（create、patch×2、delete）。
- **自动复盘触发（cooldown）**：插件加载后的首个回合结束收到真实 `turn/end`，`toolCalls=8`，`reviews.jsonl` 记录 `{outcome:'skipped', reason:'cooldown'}` —— 证明事件监听/工具计数/冷却判定在真实宿主工作。
- **自动复盘完整链路（spawn 子 Agent → guard → 写入）**：本轮通过临时配置 `review.minTurnsBetweenReviews:1`（已恢复默认 `3` 写回文件，下次重合成生效）把冷却降到 1，在本回合结束时应当触发首次真实复盘；结果需在下一回合检查 `reviews.jsonl` / `ledger.jsonl` / 子会话确认（尚未验证）。
- **自动复盘完整链路 —— 已验证（2026-12-23 11:42）**：`reviews.jsonl` 出现 `outcome:"ran", mode:"own", turn:9, toolCalls:10, childSessionId:"7f48adac-5f3a-4f93-9595-6919561fab19"`；复盘子 Agent 经真实 `spawn` 启动，仅调用 `skill` + `self_evolve_skill`，在 ledger 留下 `actor:"model", sessionId:"7f48adac-…", action:"create", name:"evolve-dsh-plugin-real-host-e2e-verification"`（sha256 `b71ee911…`）一条记录；registry 新增 `state=active, rev=1`；`~/.dsh/skills/evolve-dsh-plugin-real-host-e2e-verification/SKILL.md`（4014 B）生成并**立刻**进入本会话技能目录（可用技能列表新增该技能，内容含 Use when 描述、When to use/not、Steps、Verification、Pitfalls 与正确的 managed-by 标记）。`state.json` 记录 `daily:{day:'2026-12-23',count:1}`。随后已 `set_bundle` 重合成，运行实例恢复默认 `minTurnsBetweenReviews:3`；子会话读取未计入 useCount（新技能 useCount=0），仅真实主模型读取后才会计数。
- **待补**：`tools/pre-execute` guard 对“子 Agent 调白名单外工具”的拒绝、普通子 Agent 调用 `self_evolve_skill` 被拒、`delegate` 模式真实链路（均未真实触发；当前只有 fake ctx 单测与代码审查）。

### 19.2 独立分发打包（2026-12-23 下午）

- `package.json` 补齐分发元数据：`description`、`license: MIT`、`author`、`keywords`、`private:false`、`exports` 增加 `./cordis.patch.yml`、`files` 含 `LICENSE`；新增 `LICENSE`（MIT）。
- `npm pack --pack-destination dist` → `dist/hihihoha-dsh-self-evolve-0.1.0.tgz`（41.4 kB，19 files；含 index.js/src/locale/docs/icon/README/LICENSE/cordis.patch.yml，不含 test、dist、node_modules）。`node --test` 仍 18/18。
- 跨主机安装实测（临时 `DSH_HOME` = `%TEMP%\dsh-selftest2-33d06742`，全新 profile `selftest`，用 **DSH 0.3.0-rc.4** CLI 即 `app.asar/.../dsh/lib/bin.js` 经 `ELECTRON_RUN_AS_NODE=1`）：`dsh plugin --profile selftest add <tgz>` 成功；profile `package.json` 依赖 `"@hihihoha/dsh-self-evolve": "file:.../hihihoha-dsh-self-evolve-0.1.0.tgz"` 且 `dsh.profile.bundles` 追加该项；`--profile selftest --dump-config` 输出 `# == @hihihoha/dsh-self-evolve / - id: self-evolve / name: '@hihihoha/dsh-self-evolve'`，说明新主机从 tarball 安装+启用+组合成功（未在该 profile 真正启动会话，故只算安装/组合理工验证）。
- **发现**：PATH 上全局 `dsh` 是 0.2.2-rc.1（旧），用它安装本 tarball 会因 `engines.dsh ^0.3.0-rc.4` 被 `incompatible-version` 拒绝；其他主机需 DSH ≥0.3.0-rc.4 或升级 CLI。
- **发现**：npm 公开包 `dsh-self-evolve@0.1.0` 已被其他作者（jianghuife，2026-08-19）占用，且概念同为 Hermes 风格自进化插件；公开发布前需换名（自有 scope 或新无 scope 名）。当前 `@hihihoha/dsh-self-evolve` 不可直接 npm publish（仅适合 tarball/git 本地安装与私有 registry）。
- Plugins → 已安装列表显示依据：`exports ./locale/*.json` + `./icon`、`locale/{en,zh}.json` 的 `meta.title/meta.description/meta.detail: docs/DETAIL.md`、`icon.svg`、`docs/DETAIL.md`；`plugin_manager list_bundles` 工具结果不携带 UI 显示元数据，肉眼外观未在本轮截屏验证。
- 分发指南已写入 `docs/PUBLISHING.md`（tarball / git / npm 三种方式、跨主机步骤、显示元数据来源、检查清单）。

### 19.3 「两测一修」+ 补齐动作（2026-12-23 14:40–15:00）

- **补齐工具动作**：`self_evolve_skill` 新增 `edit`（整文件重写 SKILL.md：校验 → `withMarker(..., rev+1)` → 备份 → 原子写 → rev+1/sha 更新；强制读后写）、`pin` / `unpin`（改 registry `pinned` + 写 ledger，不改文件）。`delete` 归档前遍历技能目录把每个文件的相对路径 + sha256 记入 ledger `files`（不再为空）。`node --test` **19/19** 通过（新增 edit/pin/unpin/delete-ledger 用例）。
- **实测 guard 拒绝路径 ②（普通子 Agent 写 self_evolve_skill）**：派真实子 Agent `guard-write-test` 调 `self_evolve_skill` create → 原始错误 `Error: self_evolve_skill is reserved for the root agent or the self-evolve reviewer in this version`；`~/.dsh/skills` 与 registry 无 `evolve-guard-should-fail`，拒绝生效。
- **实测 guard 拒绝路径 ①（复盘子 Agent 白名单外工具）**：临时在 `DELEGATE_PROMPT` 加探针要求子 Agent 先调 `pwsh` → 子 Agent 收到 `Error: self-evolve review child may only use: memory_procedure, memory_procedure_list` 并写入 reviews.jsonl 摘要（`reviews.jsonl` turn 13, toolCalls 7）。探针已从 `src/review.js` 删除。
- **实测 delegate 真链路**：临时配置 `autoMemory.mode: delegate`、`review.minTurnsBetweenReviews: 1`，`set_bundle` 重载后真实复盘记录 `{outcome:"ran", mode:"delegate", childSessionId:"98ca6bb6-7b6b-4425-91b6-8132c4eef3dc"}`；子 Agent 调用 `memory_procedure_list` 检查既有 procedures（仅 1 条无关 procedure），判断本回合尚无可沉淀的已验证流程故未写新 procedure（符合禁记规则）；未产生新 evolve-* 技能。临时配置已从 `cordis.patch.yml` 还原为 `config: {}`，并再次 `set_bundle` 重载使运行实例回到默认 `own` / 冷却 3。
- **实测 pin/unpin**：真实工具调用 pin → registry `pinned:true`，unpin → `pinned:false`，ledger 有 actor=model 的两条记录。`edit` 仍只经单测覆盖（未真实调用）。
- tarball 已按新代码重新生成（`dist/hihihoha-dsh-self-evolve-0.1.0.tgz`，20 files）。

### 19.4 改名 `@hihihoha/dsh-self-evolve`、真机 edit 测试与本地 Git 仓库（2026-12-23 15:35–15:45）

- 包名改为 **`@hihihoha/dsh-self-evolve`**（npm 上该 scope 包名当前 404 未被占用；发布需 npm 账号拥有 `@hihihoha` scope）；`package.json` 增 `publishConfig.access=public`、`repository/homepage/bugs` 指向 `https://github.com/hihihoha/dsh-self-evolve`；`cordis.patch.yml`、README、DETAIL、PUBLISHING 同步改名。
- 本机 desktop profile：`remove_bundle @local/dsh-self-evolve` → `install_bundle E:\myspaces\dsh-self-evolve` 成功 → 依赖变为 `"@hihihoha/dsh-self-evolve": "link:E:/myspaces/dsh-self-evolve"`，routing guidance 重新出现（插件在新名下激活）。
- 新 tarball：`dist/hihihoha-dsh-self-evolve-0.1.0.tgz`（46,377 B，20 files，sha256 `3BA94E163B2B45805601EF81614D0B1E67AFFC206F35366EFB6E6170795D3D38`）；在全新临时 DSH_HOME + profile `renametest` 用 DSH 0.3.0-rc.4 CLI 安装成功：deps `@hihihoha/dsh-self-evolve=file:...tgz`，bundles `@deepseek-ai/dsh-base, @hihihoha/dsh-self-evolve`。
- **真机 `edit` 测试通过**：`skill` 加载 `evolve-dsh-plugin-real-host-e2e-verification` 后调用 `self_evolve_skill edit`（整文件重写）→ `{ok:true, results:[{action:'edit', rev:2, bytes:4207, warnings:[]}]}`、`backupPath` 生成；磁盘 SKILL.md 尾部标记 `rev: 2`、正文含新增 Pitfall；registry `rev=2 patchCount=0`；ledger 记录 `action:"edit"`、sha256 `19e9c336…` 与 backupPath；`node --test` 19/19。
- **本地 Git**：`git init -b main` + commit（24 tracked files，`dist/`/`node_modules/` 被 `.gitignore` 忽略）；未添加 remote、未 push。GitHub 建库与 npm 发布步骤见 `docs/PUBLISHING.md` 末节。

### 19.5 DSH 0.4.0-alpha.1 兼容（2026-12-24）

- 本机 DSH 升级到 **0.4.0-alpha.1** 后，插件页报 `@hihihoha/dsh-self-evolve@0.1.0 与 DSH 0.4.0-alpha.1 不兼容（要求 engines.dsh ^0.3.0-rc.4）`。
- 按 `dsh-upgrade-plugin` 流程查 `dsh-doc` 的 `upgrading.md` / `dsh-version.md` 与安装包升级指南索引：从 0.3.0-rc.4 起、到 0.4.0-alpha.1 为止，唯一触及本插件所用表面的条目是 `v0.3.0-rc.4/subagent-results`（移除 `outputSchema`；读 `result.output` 前先看 `result.stopReason`）——本插件原本就按 `stopReason` + `output` 读取且未用 `outputSchema`，无需改代码。`v0.4.0-alpha.1` 节是离开 0.4.0-alpha.1 之后的破坏项，不适用于当前目标版本。另核对 0.4.0 的 `dsh-subagent` README：`startActivation({provider,label,name?,prompt,parent,signal,delivery})` 返回 `{childId,name,messageId?,result,dispose}`、`rootOf(agent)` 语义未变。
- 改动：`package.json` version `0.1.0` → **`0.1.1`**，`engines.dsh` → **`^0.3.0-rc.4 || ^0.4.0-alpha.1`**；新增 `CHANGELOG.md` 并加入 `files`；README/PUBLISHING 更新支持版本说明；无运行时 JS 代码改动。
- **DSH 0.4.0-alpha.1 真机验证**（desktop profile 先移除 npm 0.1.0、再以本地 link 安装工作区 0.1.1）：`install_bundle` → `application: applied`；真实调用 `self_evolve_skill`（`pin`+`unpin` batch）→ `{ok:true,...}`，ledger 新增 `action:"batch"`；`skill` 加载 `evolve-dsh-plugin-real-host-e2e-verification` 后 registry `useCount` 2→3、`lastUsedAt` 更新 → `session/event` 遥测在 0.4.0-alpha.1 下仍有效；运行数据全部保留；`node --test` 19/19。
- 待办：`npm publish --access public` 发布 0.1.1（需账号 OTP）；发布后本机 desktop profile 从 link 切回 `@hihihoha/dsh-self-evolve@0.1.1`。完整复盘子 Agent 链路在 0.4.0-alpha.1 下尚未单独重跑（0.3.0-rc.4 下已真实验证）。

### 19.6 PTC preset 复核修复（v0.1.2，2026-12-24）

- 现象（其他会话 reviews.jsonl 摘要）：PTC preset 会话的复核子 Agent 仅直接暴露 `run_code`；`tools/pre-execute` 白名单拒绝 `run_code`（只允许 `skill`/`self_evolve_skill`），导致复核子 Agent 完全无法读取或写入技能。本会话（standard preset）复核正常。
- 方案比较：① 放行 `run_code`——PTC 文档说明嵌套 `tools.*` 调用仍经 policy/guard，但程序本身是任意 TypeScript 代码，白名单无法约束代码级副作用（文件/进程等），对 review child 是权限放大；② **让复核子 Agent 固定挂载 `standard` preset**（`startActivation({provider:'spawn', agentPreset:'standard', ...})`）：子 Agent 重新获得直连 `skill`/`self_evolve_skill`，白名单对每个工具调用照旧生效，不放行 `run_code`。**采用 ②**。
- 实现：`review.childPreset`（默认 `'standard'`）；`spawn` 先带 `agentPreset` 启动，失败回退不带 preset（继承父 preset，兼容没有 standard 的 profile），再失败才回退 `fork`；`fork` 从不带 `agentPreset`。`''` 可禁用覆盖。单测 20/20 通过（含 `agentPreset:'standard'` 首次请求 + 被拒后无 preset 重试成功）。
- 待办：发布 0.1.2 后本机切换；在 0.4.0-alpha.1 上用临时 profile override（minTurnsBetweenReviews:1）触发一次真实复核，验证带 `agentPreset:'standard'` 的 `startActivation` 成功并记录 `ran`。
