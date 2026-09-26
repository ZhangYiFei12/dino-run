# 🦖 恐龙跑酷（Dino Run）

复刻经典 Chrome 离线小恐龙玩法的纯静态网页游戏。

- **零依赖**：无框架、无构建工具、无外部请求
- **零资源文件**：精灵图以 base64 内联，音效由 WebAudio 实时合成，favicon 运行时生成
- **完整玩法**：跳跃（长按跳更高）、下蹲、快速下落、仙人掌/翼龙障碍、昼夜切换（每 700 分）、最高分记录（localStorage）、音效静音（M 键）
- **响应式 + HiDPI**：自适应移动端，高分屏自动使用 2x 精灵图

## 本地运行

无需安装任何东西，直接用浏览器打开 `index.html` 即可；或起一个静态服务：

```bash
npx serve .        # 或 python -m http.server 8000
```

跑逻辑冒烟测试（需 Node.js，无其他依赖）：

```bash
node test_smoke.js
```

## 操作方式

| 按键 | 功能 |
|---|---|
| `空格` / `↑` / 点按屏幕 | 跳跃（长按跳更高） |
| `↓` / 按住“下蹲”键 | 下蹲 / 空中快速下落 |
| `Enter` / 点按画面 | 游戏结束后重开（死亡后 400ms 防误触） |
| `M` | 静音开关 |
| `⛶`（右上角） | 全屏 / 沉浸模式（iOS 自动退化为隐藏杂项的沉浸模式） |

**移动端**：`(pointer: coarse)` 或小屏设备自动显示虚拟按键（跳跃/下蹲），隐藏键盘说明，画布与按键均做了 iOS 安全区、防误触滚动/双击缩放/长按菜单优化。

## 部署到 Cloudflare Pages

### 方式一：连接 GitHub 仓库（推荐，推送自动部署）

1. 把本仓库推送到 GitHub（见下方命令）
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create application** → **Pages** → **Connect to Git**
3. 选择本仓库，构建配置填写：
   - **Framework preset**: `None`
   - **Build command**: 留空
   - **Build output directory**: `/`
4. 点击 **Save and Deploy**，几十秒后即可通过 `https://<项目名>.pages.dev` 访问

之后每次 `git push`，Cloudflare 会自动重新部署。

### 方式二：命令行直接上传（无需连接 Git）

```bash
npx wrangler pages deploy . --project-name dino-run
```

首次运行会引导登录 Cloudflare 账号。

## 文件结构

```
├── index.html      # 页面外壳
├── style.css       # 样式（含夜晚模式过渡）
├── sprites.js      # 精灵图（1x/2x，base64 内联）
├── game.js         # 游戏全部逻辑（状态机/物理/碰撞/渲染/音效）
├── test_smoke.js   # Node 冒烟测试（stub DOM 跑真实游戏循环）
└── README.md
```

## 调试彩蛋

浏览器控制台输入 `__DINO__` 可访问游戏内部状态，例如：

```js
__DINO__.game.speed = 20            // 变速
__DINO__.game.obstacles = []        // 清空障碍（无敌）
__DINO__.game.score                 // 查看当前分数
```
