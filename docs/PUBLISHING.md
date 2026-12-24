# 分发与在其他主机安装（dsh-self-evolve）

> **2026-12-24 · v0.1.1**: `engines.dsh` widened to `^0.3.0-rc.4 || ^0.4.0-alpha.1`; verified on DSH 0.4.0-alpha.1 (install, tool call, telemetry). Install the new release with `dsh plugin --profile <p> add @hihihoha/dsh-self-evolve@0.1.1`. The DSH >= 0.3.0-rc.4 notes below apply to v0.1.0; 0.4.0-alpha.1 or newer 0.4.x is now also supported.

当前本机 desktop profile 用的是开发态链接安装：

```
"@hihihoha/dsh-self-evolve": "link:E:/myspaces/dsh-self-evolve"
```

这只在本机有效。其他主机可按下面三种方式之一安装；前提都是 **DSH ≥ 0.3.0-rc.4**（`engines.dsh: ^0.3.0-rc.4`，接受 0.3.x，不接受 0.4.0）。

> 注意：有些机器上 PATH 里的全局 `dsh` 可能是旧版（本机为 0.2.2-rc.1），它会以 `incompatible-version` 拒绝本插件。请用与桌面端同版本的 CLI（本机是 `...\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js` 经 Electron `ELECTRON_RUN_AS_NODE=1` 启动），或先升级全局 CLI。
>
> 另：npm 上公开的 `dsh-self-evolve@0.1.0` 已被其他作者占用（2026-08-19 发布，同名同概念，作者 jianghuife）。发布到 npm 前必须改名/换 scope。

## 方式 A：tarball（已生成，推荐先用这个）

`dist/hihihoha-dsh-self-evolve-0.1.0.tgz`（`npm pack` 产物，19 个文件，约 41 KB；包含 index.js、src、locale、icon、docs、README、LICENSE、cordis.patch.yml）。

在另一台主机（DSH 0.3.0-rc.4）：

- **GUI**：DSH → 插件（Plugins）→ 添加插件（Add plugin）→ 选择本地的 `hihihoha-dsh-self-evolve-0.1.0.tgz` 或解压后的目录；安装后启用 `Self-evolve` / `自进化技能`。
- **CLI**：`dsh plugin --profile <你的profile> add <绝对路径>/hihihoha-dsh-self-evolve-0.1.0.tgz`，然后重启该 profile（或让插件管理器 recompose）。
- **让 Agent 装**：`plugin_manager` 工具 `action: install_bundle`，`target` 传该 tgz 的绝对路径（或解压后的目录）。

安装后的效果（已实测）：profile 的 `package.json` 的 `dependencies` 增加 `"@hihihoha/dsh-self-evolve": "file:.../hihihoha-dsh-self-evolve-0.1.0.tgz"`，`dsh.profile.bundles` 追加 `"@hihihoha/dsh-self-evolve"`；`--dump-config` 能看到插入的行：

```
# == @hihihoha/dsh-self-evolve
- id: self-evolve
  name: '@hihihoha/dsh-self-evolve'
```

## 方式 B：Git 仓库

把 `E:\myspaces\dsh-self-evolve`（建议 git init、提交、push 到 GitHub/GitLab）作为仓库，然后：

```
dsh plugin --profile <profile> add git+https://github.com/<you>/dsh-self-evolve.git#<完整 40 位 commit>
```

或者 `plugin_manager install_bundle` 的 target 传同样的 git spec。建议固定到完整 commit（插件管理器对 git spec 的 update 只接受完整 commit）。仓库里无需提交 `dist/` 与 `node_modules/`。

## 方式 C：npm registry（需要先改名 + 登录）

1. 选择一个未被占用的发布名：自有的 npm scope（如 `@yourscope/dsh-self-evolve`）或新的无 scope 名（例如 `dsh-evolve-skills`，示例，发布前用 `npm view <name>` 确认）。
2. 把 `package.json` 的 `"name"` 改成新名字；`cordis.patch.yml`、profile 里的旧名同步替换（或卸载旧的再装新的）。
3. `npm login` → `npm publish --access public`（scope 包默认需要 `--access public`；`"private": false` 已就绪）。
4. 其他主机：DSH 插件 → 添加插件 / `dsh plugin --profile <p> add <name>@<version>`；插件管理器 UI 的「更新」对 registry 来源的第三方包可用。
5. 当前 `@local/...` 只是本地占位 scope，不属于任何 npm 组织，**不要直接 publish**。

## 「插件 → 已安装插件」中显示的内容从哪来

- `package.json`：`exports` 里导出 `./locale/*.json`、`./icon`；`files` 含 `locale`、`docs`、`icon.svg`、`README.md`、`LICENSE`。
- `locale/en.json`：`meta.title: "Self-evolve"`、`meta.description`（功能、存储位置、会额外发起的模型请求、关闭开关的影响）、`meta.detail: "docs/DETAIL.md"`。
- `locale/zh.json`：`meta.title: "自进化技能"`、中文 `meta.description`、同样的 detail。
- `icon.svg`：64×64 原创图标。
- 安装后，Plugins 页的已安装列表会以 `meta.title`/`meta.description` 显示该 bundle，并展示图标与详情文档（`docs/DETAIL.md`）。`plugin_manager` 工具返回的 `list_bundles` 会省略 UI 显示元数据；要肉眼确认外观请打开 GUI 的插件页。
- dsh-doc 建议详情文档用单张功能预览图（`plugin-details.md`）；当前 `docs/DETAIL.md` 是纯文字说明（可用，后续可换为带 `preview.svg` 的版本）。

## 跨主机安装前检查清单

- [ ] `node --test` 全部通过（当前 18/18）。
- [ ] `npm pack` 后 `tar -tf` 核对文件列表，无 `node_modules/`、`dist/`、测试文件混入（当前 files 白名单已限制）。
- [ ] 目标 DSH 版本 ≥0.3.0-rc.4（`engines.dsh`）。
- [ ] 目标 profile 重新加载后 `cordis_inspect` 可见 `self_evolve_skill`，系统提示出现 `evolve-*` 路由提示。
- [ ] 若要 npm 发布：已改唯一包名，且重新 `npm pack` / `npm publish`。
- [ ] 若采用新包名：同步更新本机 profile 的安装（先移除旧 bundle 再装新的），避免新旧两行并存。

## 本地 Git 仓库与 GitHub 建库步骤（2026-12-23 已本地 init + commit）

- 包名已改为 `@hihihoha/dsh-self-evolve`；`E:\myspaces\dsh-self-evolve` 已 `git init -b main` 并提交（本地 commit，无 remote）。24 个跟踪文件（含 `.gitignore`，不含 `dist/`、`node_modules/`）。
- **GitHub 建仓库（网页路线，无需 gh CLI）**：
  1. 登录 GitHub → 右上角 **+ → New repository**；Owner 选 `hihihoha`（若不是你的 GitHub 用户名，请先改 `package.json`/`README` 里的仓库 URL），Repository name 填 `dsh-self-evolve`，可见性 **Public**；不要勾选 Add a README/.gitignore/license（本地已有）。Create repository。
  2. 在本机 `E:\myspaces\dsh-self-evolve` 执行：
     ```
     git remote add origin https://github.com/hihihoha/dsh-self-evolve.git
     git push -u origin main
     ```
     首次 push 会弹出浏览器登录/凭据管理器（Git for Windows 自带 Credential Manager），按提示授权即可；也可用 Personal Access Token 作为密码。
  3. 成功后给仓库打标签：`git tag v0.1.0 && git push origin v0.1.0`。
- **备选（命令行/装 gh）**：`winget install GitHub.cli` → `gh auth login` → `gh repo create hihihoha/dsh-self-evolve --public --source=. --remote=origin --push`。
- **npm 发布**（需先登录且 `@hihihoha` scope 属于你的 npm 账号；可在 npmjs.com → Access Tokens 或 `npm login`）：
  ```
  npm login                      # 用户名 hihihoha（或拥有该 scope 的账号）
  npm whoami
  npm pack --pack-destination dist   # 当前产物 dist/hihihoha-dsh-self-evolve-0.1.0.tgz
  npm publish --access public
  ```
  发布后其他主机：`dsh plugin --profile <p> add @hihihoha/dsh-self-evolve@0.1.0` 或在 Plugins → Add plugin 选择该包。
- 若 `@hihihoha` 这个 npm scope 不属于你的账号：在 npmjs 新建 Organization/scope（名字改成你的），同步改 `package.json` name、`cordis.patch.yml`、README/PUBLISHING 里包名即可。`npm view @hihihoha/dsh-self-evolve` 当前返回 404，名字本身未被占用。
