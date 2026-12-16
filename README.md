<a id="readme-en"></a>

# 🌧️ Weather Observation Station · 稲葉曇

🇺🇸 **English** | 🇨🇳 [中文](#readme-zh) | 🇯🇵 [日本語](#readme-ja)

![Build](https://github.com/9178osage/inabakumori-site/actions/workflows/check.yml/badge.svg)
![Pages](https://github.com/9178osage/inabakumori-site/actions/workflows/pages.yml/badge.svg)

> An unofficial, non-commercial fan site for **稲葉曇 / Inabakumori** — songs, collected X posts, NKNK illustrations and 4-panel comics, creator links, accounts, and a message wall.

🌐 [osagechan.top](https://osagechan.top/) · [Song archive](https://osagechan.top/songs.html) · [Post archive](https://osagechan.top/updates.html) · [4-panel comics](https://osagechan.top/nknk-comics.html) · [Little calendar](https://osagechan.top/calendar.html)

---

## What's Inside

- **Song Library & Archive**: Inabakumori songs with MV links, YouTube view counts, search/tag filters (including `+keyword`), sorting, local browser favorites, and per-song release credits/sources.
- **X Posts & Work Updates**: Collected X posts with Chinese/English summaries where available, creator filters, saved reading position, daily YouTube/pixiv/CAMPFIRE updates, and weekly YouTube view refreshes.
- **NKNK Gallery, 4-Panel Comics & Little Calendar**: Scrollable illustration gallery with zoom, 4-panel comics (original and English), and a calendar counting days since the latest confirmed Inabakumori song on YouTube.
- **Languages & Theme**: 中文 / English / 日本語, light and dark themes, desktop & mobile layouts, rain effects, and a hidden easter egg (click the homepage title 5 times).
- **Accounts & Message Wall**: SuperTokens email/password auth and password reset; guest and signed-in posting with spam filtering, rate limits, and admin moderation (guest posts expire after 6 months; signed-in posts are kept).

---

## Quick Start (Run Locally)

**Requirement**: **Node.js 24.22.3** (includes `npm`; no Python needed).

### Option A: Preview the frontend only (3 steps, easiest)

Static browsing needs no backend or API keys.

1. **Download the code**
   ```bash
   git clone https://github.com/9178osage/inabakumori-site.git
   cd inabakumori-site
   ```
2. **Install dependencies**
   ```bash
   npm ci
   ```
3. **Build and preview**
   ```bash
   npm run preview
   ```
   Open `http://127.0.0.1:5500` in your browser.
   *(Tip: If you only want to serve raw source files without building archive pages, run `npm run frontend` instead.)*

### Option B: Also run the backend (for accounts & message wall)

Complete Option A steps 1–2 first, and have a SuperTokens Core / Managed SuperTokens instance ready.

1. **Install backend dependencies**
   ```bash
   npm --prefix backend ci
   ```
2. **Create `backend/.env`**
   ```bash
   cp backend/.env.example backend/.env
   ```
   Edit `backend/.env` with your local URLs and SuperTokens credentials (never commit real keys):
   ```env
   NODE_ENV=development
   HOST=127.0.0.1
   API_DOMAIN=http://127.0.0.1:3001
   WEBSITE_URL=http://127.0.0.1:5500
   SUPERTOKENS_CONNECTION_URI=YOUR_SUPERTOKENS_CONNECTION_URI
   SUPERTOKENS_API_KEY=YOUR_SUPERTOKENS_API_KEY
   ```
3. **Start the backend** (runs at `http://127.0.0.1:3001`)
   ```bash
   npm run backend
   ```
4. **Open a second terminal and start the frontend** (runs at `http://127.0.0.1:5500`)
   ```bash
   npm run preview
   ```

---

## Checks Before Committing

Make sure both root (`npm ci`) and backend (`npm --prefix backend ci`) dependencies are installed, then run all **4 required checks** before committing:

```bash
npm test
npm run check
npm run test:integration
npm run check:changelog
```

- `npm test`: Run unit and regression tests.
- `npm run check`: Run ESLint, local changelog structure check, tests, backend syntax check, production build (`dist/`), and output checks.
- `npm run test:integration`: Test the real HTTP API with an isolated temporary database.
- `npm run check:changelog`: Verify deployment records against GitHub Actions online (not included in `npm run check`; network or API errors count as failure).

### Common Commands

| Command | What it does |
| --- | --- |
| `npm run preview` | Build local `dist/` (keeps localhost API in CSP) and start preview server |
| `npm run frontend` | Preview public source files directly without building |
| `npm run build` | Build production `dist/` (strips localhost from CSP; used for deployment) |
| `npm run check:links` | Check recorded external song links (`check:links:strict` fails on any broken link) |

> Do not deploy `dist/` produced by `npm run preview` or `npm run build:local`. Production always uses `npm run build`.  
> See [Tools & Commands](tools/README.md) for image, gallery, and data maintenance scripts.

---

## Deployment & Project Map

- **Frontend (GitHub Pages)**: Pushing to `main` runs `.github/workflows/pages.yml`, which builds and publishes **only `dist/`** to `osagechan.top`. `.github/workflows/mirror.yml` mirrors `main` and tags to GitLab.
- **Backend (Vercel)**: Deployed from `backend/` to `https://inabakumori-backend.vercel.app`, backed by Neon PostgreSQL (`DATABASE_URL`) and SuperTokens. Local development uses built-in SQLite (`node:sqlite`).
- **After pushing `main`**: Check that **Verify website**, **Publish public site**, and **Mirror to GitLab** all pass, then confirm `/healthz` returns the new commit hash.

| Path | Purpose |
| --- | --- |
| `index.html`, `*.html`, `*.css`, `script.js`, `js/` | Frontend pages, styles, and scripts |
| `data/`, `images/`, `fonts/` | Published song, post, comic data, and static assets |
| `backend/` | Express 5 + SuperTokens + PostgreSQL/SQLite API |
| `tools/` | Build/check scripts and tests (`tools/tests/`) |
| `.github/workflows/` | CI checks, Pages deploy, GitLab mirror, scheduled refreshes |
| `docs/` | Maintenance guides and changelog (not published) |
| `dist/` | Generated public build output (git-ignored) |

**Tech stack**: Vanilla HTML5 / CSS3 / JS, SuperTokens Web JS, esbuild · Node.js 24, Express 5, SuperTokens Node, PostgreSQL (`pg`) / SQLite (`node:sqlite`), Helmet, CORS, express-rate-limit.

**More docs**: [Docs Index](docs/README.md) · [Maintainer Guide](docs/MAINTAINER.md) · [Tools & Commands](tools/README.md) · [Vercel Migration](docs/VERCEL.md) · [Security Policy](SECURITY.md)

---

## Disclaimer & Feedback

This is an **unofficial, non-commercial fan project**, not affiliated with Inabakumori, Nukunuku Nigirimeshi, or any official label. All copyrights belong to their respective creators and rights holders. For corrections or removal requests, please use the contact info on the site.

**AI assistance disclosure**: The initial HTML structure was built by hand, and most of the later frontend and backend code was written with AI assistance. Song data, post archives, and translations are curated and maintained by the site owner.

Found a wrong song credit, broken link, bug, or translation issue? Feel free to open an **Issue**.

There is no grand goal behind this site — just a “Weather Observation Station” made out of love for Inabakumori. **If even a few people enjoy it, that is already enough.** ☔ **Long live Inabakumori!**

---

<a id="readme-zh"></a>

# 🌧️ 气象观测站 · 稲葉曇

🇺🇸 [English](#readme-en) | 🇨🇳 **中文** | 🇯🇵 [日本語](#readme-ja)

> 因为喜欢 **稲葉曇 / Inabakumori** 而做的非官方、非商业粉丝网站——整理歌曲与来源、X 帖子档案、NKNK 插画与四格漫画、相关链接，并提供账号与留言墙功能。

🌐 [osagechan.top](https://osagechan.top/) · [歌曲档案](https://osagechan.top/songs.html) · [帖子档案](https://osagechan.top/updates.html) · [四格漫画](https://osagechan.top/nknk-comics.html) · [小日历](https://osagechan.top/calendar.html)

---

## 网站里有什么

- **歌曲库与档案**：收录稲葉曇歌曲与 MV 链接、YouTube 播放量，支持模糊搜索、`+关键词` 必含、标签筛选、排序、浏览器本地收藏，以及单曲页的发行与署名来源。
- **X 帖子与作品动态**：保留原文并提供中英释义（如有），支持按创作者筛选和「继续上次阅读」；每日自动核对 YouTube / pixiv / CAMPFIRE 作品动态，每周刷新 YouTube 播放量。
- **NKNK 插画、四格漫画与小日历**：滚动画廊支持大图和手机缩放；四格漫画支持中英切换和编号跳转；「神秘小日历」记录最新一首 YouTube 确认发布的新歌距今多少天。
- **三语与外观**：支持中 / 英 / 日三语、明暗主题、桌面与手机适配、雨滴特效，以及连点首页标题 5 次触发的隐藏彩蛋。
- **账号与留言墙**：基于 SuperTokens 提供注册、登录与找回密码；支持游客与登录留言、频率限制、垃圾内容过滤和管理员管理（游客留言半年过期，登录留言长期保留）。

---

## 快速上手（本地运行）

**先准备**：**Node.js 24.22.3**（自带 `npm`，不需要安装 Python）。

### 方式一：只看前端页面（3 步，最简单）

纯浏览页面不需要后端，也不用配密钥。

1. **下载代码并进入目录**
   ```bash
   git clone https://github.com/9178osage/inabakumori-site.git
   cd inabakumori-site
   ```
2. **安装依赖**
   ```bash
   npm ci
   ```
3. **构建并预览**
   ```bash
   npm run preview
   ```
   浏览器打开 `http://127.0.0.1:5500` 即可。
   *（提示：只改源码、不需要看生成的档案页时，可直接跑 `npm run frontend`。）*

### 方式二：顺便跑后端（仅调试登录和留言墙时需要）

先完成「方式一」的第 1–2 步，并准备好可用的 SuperTokens 实例。

1. **安装后端依赖**
   ```bash
   npm --prefix backend ci
   ```
2. **复制并填写配置文件 `backend/.env`**
   ```bash
   cp backend/.env.example backend/.env
   ```
   填入本地地址和你的 SuperTokens 配置（不要把真实密钥提交到 GitHub）：
   ```env
   NODE_ENV=development
   HOST=127.0.0.1
   API_DOMAIN=http://127.0.0.1:3001
   WEBSITE_URL=http://127.0.0.1:5500
   SUPERTOKENS_CONNECTION_URI=YOUR_SUPERTOKENS_CONNECTION_URI
   SUPERTOKENS_API_KEY=YOUR_SUPERTOKENS_API_KEY
   ```
3. **启动后端**（运行在 `http://127.0.0.1:3001`）
   ```bash
   npm run backend
   ```
4. **另开一个终端启动前端**（运行在 `http://127.0.0.1:5500`）
   ```bash
   npm run preview
   ```

---

## 修改后提交前要跑什么

确保根目录（`npm ci`）和后端（`npm --prefix backend ci`）依赖都已安装，提交前按顺序跑完这 **4 条必过检查**：

```bash
npm test
npm run check
npm run test:integration
npm run check:changelog
```

- `npm test`：运行单元测试与回归测试。
- `npm run check`：依次执行 ESLint、本地上线记录表结构校验、测试、后端语法检查、生产构建（`dist/`）和公开产物检查。
- `npm run test:integration`：使用独立临时数据库测试真实 HTTP 接口。
- `npm run check:changelog`：联网核对 GitHub Actions 上线记录（不包含在 `npm run check` 里；网络或 API 报错都算未通过，规则见[站长手册](docs/MAINTAINER.md#核对上线记录表)）。

### 常用命令速查

| 命令 | 作用 |
| --- | --- |
| `npm run preview` | 本地构建 `dist/`（CSP 保留本地后端地址）并启动预览 |
| `npm run frontend` | 不经构建直接预览公开源码页面 |
| `npm run build` | 生产构建 `dist/`（去掉 localhost，发布专用） |
| `npm run check:links` | 检查歌曲外链（`check:links:strict` 遇任一失效即报错） |

> 不要把 `npm run preview` 或 `npm run build:local` 生成的 `dist/` 直接发到线上；正式发布统一用 `npm run build`。  
> 图片优化、画廊生成、数据刷新等维护脚本见[工具导航](tools/README.md)。

---

## 线上部署与目录速览

- **前端（GitHub Pages）**：推送 `main` 后，`.github/workflows/pages.yml` 自动构建并**只发布 `dist/`** 到 `osagechan.top`；`.github/workflows/mirror.yml` 同步 `main` 分支和标签到 GitLab。
- **后端（Vercel）**：以 `backend/` 为根目录部署在 `https://inabakumori-backend.vercel.app`，生产环境连 Neon PostgreSQL（`DATABASE_URL`）与 SuperTokens，本地开发默认用内置 SQLite（`node:sqlite`）。
- **推送 `main` 后看什么**：确认 **Verify website**、**Publish public site**、**Mirror to GitLab** 全绿，再检查线上页面和后端 `/healthz` 返回的版本号与本次提交一致。

| 目录 / 文件 | 用途 |
| --- | --- |
| `index.html`、`*.html`、`*.css`、`script.js`、`js/` | 前端页面、样式与脚本 |
| `data/`、`images/`、`fonts/` | 歌曲、帖子、漫画发布数据与静态资源 |
| `backend/` | Express 5 + SuperTokens + PostgreSQL/SQLite 后端 |
| `tools/` | 构建、校验工具与回归测试（`tools/tests/`） |
| `.github/workflows/` | 自动检查、Pages 发布、GitLab 镜像与定时刷新 |
| `docs/` | 维护文档与更新日志（不随网站发布） |
| `dist/` | 构建生成的公开目录（Git 忽略，勿手动修改） |

**技术栈**：原生 HTML5 / CSS3 / JS、SuperTokens Web JS、esbuild · Node.js 24、Express 5、SuperTokens Node、PostgreSQL（`pg`，生产）/ SQLite（`node:sqlite`，本地）、Helmet、CORS、express-rate-limit。

**更多文档**：[文档导航](docs/README.md) · [站长手册](docs/MAINTAINER.md) · [工具导航](tools/README.md) · [Vercel 迁移说明](docs/VERCEL.md) · [安全报告说明](SECURITY.md)

---

## 免责声明与反馈

这是一个**非官方、非商业粉丝项目**，与稲葉曇、ぬくぬくにぎりめし及任何官方机构无关。站内音乐、MV、插画等版权均归原作者与权利人所有；如需修改、补充署名或删除，请通过站内联系方式联系。

**AI 辅助说明**：本站最初的 HTML 框架由站长手工搭建，后续大部分前后端代码借助 AI 辅助完成；歌曲资料、帖子档案与翻译内容由站长收集整理与维护。

发现歌曲资料有误、链接失效、页面 Bug 或翻译问题，欢迎随时提 **Issue**。

这个网站没有什么宏大的目标，只是因为喜欢稲葉曇，所以做了这座“气象观测站”。**有人愿意点进来看看，就已经很好了。** ☔ **稲葉曇万岁！**

---

<a id="readme-ja"></a>

# 🌧️ 気象観測所 · 稲葉曇

🇺🇸 [English](#readme-en) | 🇨🇳 [中文](#readme-zh) | 🇯🇵 **日本語**

> **稲葉曇 / Inabakumori** が好きで作った非公式・非営利のファンサイトです。楽曲と出典、X 投稿アーカイブ、NKNK のイラスト・4コマ漫画、関連リンク、アカウント・メッセージウォールをまとめています。

🌐 [osagechan.top](https://osagechan.top/) · [楽曲アーカイブ](https://osagechan.top/songs.html) · [投稿アーカイブ](https://osagechan.top/updates.html) · [4コマ漫画](https://osagechan.top/nknk-comics.html) · [小さなカレンダー](https://osagechan.top/calendar.html)

---

## サイトの内容

- **楽曲ライブラリ・アーカイブ**：MV リンク、YouTube 再生回数、あいまい検索・`+キーワード`・タグ絞り込み・並び替え・ブラウザ内お気に入り、各曲のクレジットと出典を収録。
- **X 投稿・作品情報**：投稿の原文と中英要約（対応分）、クリエイター別絞り込み、「前回の続きから読む」に対応。YouTube / pixiv / CAMPFIRE の作品情報は毎日、YouTube 再生回数は毎週更新します。
- **NKNK ギャラリー・4コマ漫画・小さなカレンダー**：拡大対応のイラストギャラリー、4コマ漫画（日本語／英訳版）、YouTube で公開を確認した最新曲からの経過日数を数える「ひみつの小さなカレンダー」。
- **多言語と表示**：中文 / English / 日本語、ライト・ダーク切り替え、PC / モバイル対応、雨エフェクト、タイトルを 5 回クリックすると出る隠し要素。
- **アカウント・メッセージウォール**：SuperTokens による登録・ログイン・パスワードリセット、ゲスト／ログイン投稿、スパム対策・レート制限・管理者機能（ゲスト投稿は6か月（半年）で期限切れ、ログイン投稿は保持）。

---

## クイックスタート（ローカル実行）

**必要なもの**：**Node.js 24.22.3**（`npm` 同梱、Python 不要）。

### パターン A：フロントエンドだけ見る（3 ステップ・最短）

静的な閲覧だけならバックエンドやキー設定は不要です。

1. **リポジトリを取得**
   ```bash
   git clone https://github.com/9178osage/inabakumori-site.git
   cd inabakumori-site
   ```
2. **依存関係をインストール**
   ```bash
   npm ci
   ```
3. **ビルドしてプレビュー**
   ```bash
   npm run preview
   ```
   ブラウザで `http://127.0.0.1:5500` を開きます。
   *（補足：ビルドせず公開ソースだけ確認したい場合は `npm run frontend` を使います。）*

### パターン B：バックエンドも動かす（アカウント・メッセージ開発時）

パターン A の手順 1–2 を終え、SuperTokens Core / Managed SuperTokens を用意した上で進めます。

1. **バックエンド依存関係をインストール**
   ```bash
   npm --prefix backend ci
   ```
2. **設定ファイル `backend/.env` を作成**
   ```bash
   cp backend/.env.example backend/.env
   ```
   ローカル URL と SuperTokens の値を記入します（本物のキーはコミットしないでください）：
   ```env
   NODE_ENV=development
   HOST=127.0.0.1
   API_DOMAIN=http://127.0.0.1:3001
   WEBSITE_URL=http://127.0.0.1:5500
   SUPERTOKENS_CONNECTION_URI=YOUR_SUPERTOKENS_CONNECTION_URI
   SUPERTOKENS_API_KEY=YOUR_SUPERTOKENS_API_KEY
   ```
3. **バックエンドを起動**（`http://127.0.0.1:3001`）
   ```bash
   npm run backend
   ```
4. **別のターミナルでフロントエンドを起動**（`http://127.0.0.1:5500`）
   ```bash
   npm run preview
   ```

---

## コミット前のチェック

ルート（`npm ci`）とバックエンド（`npm --prefix backend ci`）の両方をインストールした状態で、コミット前に **4 つの必須チェック** をすべて実行します：

```bash
npm test
npm run check
npm run test:integration
npm run check:changelog
```

- `npm test`：ユニット・回帰テストを実行。
- `npm run check`：ESLint、公開記録表のローカル構造チェック、テスト、バックエンド構文チェック、本番ビルド（`dist/`）、成果物チェックを一括実行。
- `npm run test:integration`：隔離した一時データベースで実際の HTTP API を検証。
- `npm run check:changelog`：GitHub Actions の公開記録をオンライン照合（`npm run check` には含まれません。通信・API エラーも失敗扱い）。

### よく使うコマンド

| コマンド | 用途 |
| --- | --- |
| `npm run preview` | ローカル API 許可付きで `dist/` をビルドしプレビュー起動 |
| `npm run frontend` | ビルドせずに公開ソースをそのままプレビュー |
| `npm run build` | 本番用 `dist/` をビルド（localhost 除去、公開用） |
| `npm run check:links` | 楽曲の外部リンク確認（`check:links:strict` は失敗 1 件でもエラー） |

> `npm run preview` や `npm run build:local` で作った `dist/` は本番にデプロイしないでください（本番公開は `npm run build` を使用）。  
> 画像最適化やデータ更新などのコマンドは[ツール案内](tools/README.md)を参照してください。

---

## デプロイと構成

- **フロントエンド（GitHub Pages）**：`main` へ push すると `.github/workflows/pages.yml` が自動ビルドし、**`dist/` のみ**を `osagechan.top` へ公開します。`.github/workflows/mirror.yml` は `main` とタグを GitLab へ同期します。
- **バックエンド（Vercel）**：`backend/` をルートとして `https://inabakumori-backend.vercel.app` に配置し、Neon PostgreSQL（`DATABASE_URL`）と SuperTokens を利用します（ローカル開発は組み込み SQLite `node:sqlite`）。
- **`main` へ push した後**：**Verify website**、**Publish public site**、**Mirror to GitLab** の成功を確認し、公開ページと `/healthz` のバージョン一致を確認します。

| パス | 役割 |
| --- | --- |
| `index.html`, `*.html`, `*.css`, `script.js`, `js/` | フロントエンドの画面・スタイル・スクリプト |
| `data/`, `images/`, `fonts/` | 楽曲・投稿・漫画データと静的アセット |
| `backend/` | Express 5 + SuperTokens + PostgreSQL/SQLite API |
| `tools/` | ビルド・検証スクリプトとテスト（`tools/tests/`） |
| `.github/workflows/` | CI、Pages 公開、GitLab ミラー、定期更新 |
| `docs/` | メンテナンス文書・更新履歴（非公開） |
| `dist/` | 生成される公開用出力（Git 無視） |

**技術スタック**：素の HTML5 / CSS3 / JS、SuperTokens Web JS、esbuild · Node.js 24、Express 5、SuperTokens Node、PostgreSQL（`pg`、本番）/ SQLite（`node:sqlite`、ローカル）、Helmet、CORS、express-rate-limit。

**関連ドキュメント**：[ドキュメント案内](docs/README.md) · [管理者ガイド](docs/MAINTAINER.md) · [ツール案内](tools/README.md) · [Vercel 移行ガイド](docs/VERCEL.md) · [セキュリティポリシー](SECURITY.md)

---

## 免責事項・フィードバック

これは**非公式・非営利のファンプロジェクト**であり、稲葉曇・ぬくぬくにぎりめし・各公式機関とは無関係です。掲載している音楽・MV・イラスト等の権利は各権利者に帰属します。修正や削除のご要望はサイト内の連絡先までご連絡ください。

**AI 利用について**：初期の HTML の枠組みは手動で作成し、その後のフロントエンド・バックエンドのコードの多くは AI の補助を受けて開発しています。楽曲情報や投稿アーカイブ、翻訳の整理・管理は管理人が行っています。

楽曲情報の誤り、リンク切れ、バグ、翻訳の改善案などがあれば、お気軽に **Issue** をお寄せください。

大きな目標はありません。稲葉曇が好きだから「気象観測所」を作りました。**誰かが見つけて楽しんでくれたら、それだけで十分です。** ☔ **稲葉曇万歳！**
