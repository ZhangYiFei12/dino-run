/**
 * 恐龙跑酷（Dino Run）
 * —— 复刻 Chrome 离线小恐龙玩法的纯静态实现
 * 无框架、无构建、无外部请求；精灵图以 base64 内联（见 sprites.js）
 *
 * 状态机：WAITING(待机) → PLAYING → CRASHED(游戏结束) → 重开
 */
(() => {
  'use strict';

  /* ================================================================
   * 基础常量与精灵表坐标（按本套精灵图实测 / 站点自带 HDPI 表）
   * ================================================================ */
  const FPS = 60;
  const CANVAS_W = 600;
  const CANVAS_H = 150;
  const GROUND_Y = 140;          // 地面（脚底）位置
  const HORIZON_Y = 127;         // 地平线贴图 y
  const HORIZON_W = 600;         // 地平线贴图宽
  const HORIZON_H = 12;

  const GRAVITY = 0.6;           // 重力加速度（px/帧^2 @60fps）
  const JUMP_V0 = -12;           // 起跳初速度
  const DROP_V = -5;             // 松开跳跃键后的收拢速度
  const SPEED_DROP = 14;         // 空中按 ↓ 的快速下落速度
  const START_SPEED = 6;         // 初速
  const MAX_SPEED = 13;          // 最高速
  const ACCELERATION = 0.001;    // 每帧加速度
  const DIST_COEFF = 0.025;      // 里程 → 分数
  const INVERT_EVERY = 700;      // 每多少分切换昼夜
  const STEP_MS = 1000 / FPS;    // 物理子步长（≤16.7ms，防隧穿）
  const MAX_FRAME_MS = 100;      // 单帧最大真实时间（切后台回来不瞬移）

  // 精灵表坐标：[0] = 1x(LDPI)，[1] = 2x(HDPI)
  const SPR = {
    RESTART:      [[2, 2, 36, 32],    [2, 2, 72, 64]],
    CLOUD:        [[86, 2, 46, 14],   [166, 2, 92, 28]],
    PTERO:        [[134, 2, 46, 40],  [260, 2, 92, 80]],
    CACTUS_S:     [[228, 2, 17, 35],  [446, 2, 34, 70]],
    CACTUS_L:     [[332, 2, 25, 50],  [652, 2, 50, 100]],
    MOON:         [[484, 2, 20, 40],  [954, 2, 40, 80]],
    STAR:         [[645, 2, 9, 9],    [1276, 2, 18, 18]],
    HORIZON:      [[2, 54, 600, 12],  [2, 104, 1200, 24]],
    // Trex：基于 (848,2)/(1678,2) 的横向偏移帧，44x47 / 88x94
    TREX_BASE:    [[848, 2],          [1678, 2]],
    TREX_WAIT:    [[44, 0],           [88, 0]],        // 眨眼/站立两帧
    TREX_RUN:     [[88, 132],         [176, 264]],     // 奔跑两帧
    TREX_CRASH:   [[220],             [440]],
    TREX_JUMP:    [[0],               [0]],
    // 下蹲帧：59x25 / 118x50，位于基础 y+22 / y+48（底部对齐）
    TREX_DUCK:    [[264, 323],        [528, 646]],
    TREX_DUCK_Y:  [22, 48],
    // 数字字形（0-9, H, I）：实测 x 坐标与宽度，y=2
    DIGITS: {
      x:  [[655, 666, 675, 685, 695, 705, 715, 725, 735, 745, 755, 766],
           [1294, 1316, 1334, 1354, 1374, 1394, 1414, 1434, 1454, 1474, 1494, 1516]],
      w:  [[9, 8, 9, 9, 9, 9, 9, 9, 9, 9, 9, 8],
           [18, 16, 18, 18, 18, 18, 18, 18, 18, 18, 18, 16]],
      h:  [13, 22],
      pitch: [11, 22],
    },
    // "GAME OVER" 横幅
    GAMEOVER:     [[655, 15, 191, 11], [1294, 29, 381, 21]],
  };

  // 碰撞盒（相对精灵左上角）
  const TREX_BOXES_RUN = [
    { x: 22, y: 0, w: 17, h: 16 }, { x: 1, y: 18, w: 30, h: 9 },
    { x: 10, y: 32, w: 14, h: 7 }, { x: 1, y: 24, w: 29, h: 5 },
    { x: 5, y: 30, w: 21, h: 4 },  { x: 9, y: 34, w: 15, h: 4 },
  ];
  // 下蹲碰撞盒（实测自下蹲帧像素：59x25，贴图顶 = this.y + 22，底贴地）
  // 上半 0..15 为头/背/尾实心，下半 15..25 仅剩腿部（x 11..36）
  // 坐标仍以站立锚点 this.y（=GROUND_Y-47）为基准，因此统一 +22 对齐贴图
  const TREX_BOXES_DUCK = [
    { x: 0,  y: 22, w: 59, h: 15 },  // 头/背/尾
    { x: 11, y: 37, w: 25, h: 10 },  // 腿（贴地）
  ];
  const CACTUS_S_BOXES = [
    { x: 0, y: 7, w: 5, h: 27 }, { x: 4, y: 0, w: 6, h: 34 }, { x: 10, y: 4, w: 14, h: 30 },
  ];
  const CACTUS_L_BOXES = [
    { x: 0, y: 12, w: 7, h: 38 }, { x: 8, y: 4, w: 7, h: 46 }, { x: 15, y: 0, w: 10, h: 49 },
  ];
  const PTERO_BOXES = [
    { x: 15, y: 15, w: 16, h: 5 }, { x: 18, y: 21, w: 24, h: 6 },
    { x: 2, y: 14, w: 4, h: 3 },   { x: 6, y: 10, w: 4, h: 7 },
    { x: 10, y: 8, w: 6, h: 9 },
  ];

  /* ================================================================
   * 工具函数
   * ================================================================ */
  const rand = (min, max) => min + Math.random() * (max - min);
  const randInt = (min, max) => Math.floor(rand(min, max + 1));
  const boxHit = (a, b) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  /* ================================================================
   * 音效：WebAudio 现场合成，无需任何音频文件
   * ================================================================ */
  const SFX = {
    ctx: null,
    muted: localStorage.getItem('dino-muted') === '1',
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    },
    tone(type, from, to, dur, vol = 0.22, delay = 0) {
      if (this.muted) return;
      const ctx = this.ensure();
      if (!ctx) return;
      const t = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(from, t);
      if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + dur + 0.05);
    },
    press() { this.tone('square', 620, 620, 0.07, 0.15); },
    point() { this.tone('square', 988, 988, 0.07, 0.16); this.tone('square', 1319, 1319, 0.10, 0.16, 0.08); },
    hit()   { this.tone('sawtooth', 380, 90, 0.30, 0.28); },
    toggleMute() {
      this.muted = !this.muted;
      localStorage.setItem('dino-muted', this.muted ? '1' : '0');
      return this.muted;
    },
  };

  /* ================================================================
   * 全局游戏状态（被各组件引用）
   * ================================================================ */
  const game = {
    state: 'WAITING',            // WAITING | PLAYING | CRASHED
    speed: START_SPEED,
    speed: START_SPEED,
    score: 0,
    hiScore: +(localStorage.getItem('dino-hiscore') || 0),
    distanceRan: 0,
    inverted: false,
    invertCount: 0,
    obstacles: [],
    clouds: [],
    canvas: null, ctx: null,
    sprite: null, scale: 1,
    trex: null, horizon: null, night: null, board: null, over: null,
    lastTime: 0,
  };

  /* ================================================================
   * 恐龙（T-Rex）
   * ================================================================ */
  class Trex {
    constructor() {
      this.w = 44;
      this.h = 47;
      this.groundY = GROUND_Y - this.h;   // 站立时的 y
      this.x = 24;                        // 水平位置固定
      this.reset();
    }

    reset() {
      this.y = this.groundY;
      this.vy = 0;
      this.jumping = false;
      this.ducking = false;
      this.speedDrop = false;
      this.reachedMinHeight = false;
      this.frameAlt = 0;          // 动画帧交替
      this.animTimer = 0;
      this.blink = false;
      this.blinkTimer = 0;
    }

    startJump() {
      if (this.jumping) return;
      SFX.press();
      this.jumping = true;
      this.ducking = false;
      this.reachedMinHeight = false;
      this.vy = JUMP_V0 - game.speed / 10;
    }

    endJump() {
      if (this.jumping && this.reachedMinHeight && this.vy < DROP_V) {
        this.vy = DROP_V; // 提前收拢，实现“轻点小跳”
      }
    }

    setDuck(on) {
      if (this.jumping) { this.speedDrop = on; return; }
      this.ducking = on;
    }

    update(dt) {
      const f = dt / (1000 / FPS); // 帧数当量

      if (this.jumping) {
        this.y += this.vy * f;
        this.vy += GRAVITY * f;
        if (this.speedDrop) this.vy += SPEED_DROP * 0.4 * f;
        // 到达最小跳跃高度后允许收拢
        if (this.groundY - this.y > 35) this.reachedMinHeight = true;
        // 落地
        if (this.y >= this.groundY) {
          this.y = this.groundY;
          this.jumping = false;
          this.vy = 0;
          this.speedDrop = false;
        }
        return;
      }

      // 地面动画（奔跑 12fps / 下蹲 8fps），待机时随机眨眼
      this.animTimer += dt;
      if (game.state === 'PLAYING') {
        const interval = this.ducking ? 1000 / 8 : 1000 / 12;
        if (this.animTimer > interval) { this.frameAlt ^= 1; this.animTimer = 0; }
      } else {
        this.blinkTimer += dt;
        if (this.blink) { if (this.blinkTimer > 250) { this.blink = false; this.blinkTimer = 0; } }
        else if (this.blinkTimer > 2500) { this.blink = true; this.blinkTimer = 0; }
      }
    }

    /** 当前碰撞盒（世界坐标） */
    getBoxes() {
      const boxes = this.ducking ? TREX_BOXES_DUCK : TREX_BOXES_RUN;
      return boxes.map(b => ({ x: this.x + b.x, y: this.y + b.y, w: b.w, h: b.h }));
    }

    draw(ctx) {
      const s = game.scale;
      const [bx, by] = SPR.TREX_BASE[s - 1];
      let sx, sy = by, sw = 44 * s, sh = 47 * s;

      if (game.state === 'CRASHED') {
        sx = bx + SPR.TREX_CRASH[s - 1][0] * s;
      } else if (this.jumping) {
        sx = bx + SPR.TREX_JUMP[s - 1][0] * s;
      } else if (this.ducking) {
        sw = 59 * s; sh = 25 * s;
        sx = bx + SPR.TREX_DUCK[s - 1][this.frameAlt] * s;
        sy = by + SPR.TREX_DUCK_Y[s - 1] * s;
        ctx.drawImage(game.sprite, sx, sy, sw, sh, this.x, this.y + (this.h - 25), sw, sh);
        return;
      } else if (game.state === 'PLAYING') {
        sx = bx + SPR.TREX_RUN[s - 1][this.frameAlt] * s;
      } else {
        // 待机：站立 / 眨眼（帧 0 = 眨眼闭眼，帧 1 = 睁眼）
        sx = bx + (this.blink ? SPR.TREX_WAIT[s - 1][0] : SPR.TREX_WAIT[s - 1][1]) * s;
      }
      ctx.drawImage(game.sprite, sx, sy, sw, sh, this.x, this.y, sw, sh);
    }
  }

  /* ================================================================
   * 地平线：两块贴图循环滚动
   * ================================================================ */
  class Horizon {
    constructor() {
      this.x1 = 0;
      this.x2 = HORIZON_W;
    }
    update(dt) {
      const dx = game.speed * (dt / (1000 / FPS));
      this.x1 -= dx; this.x2 -= dx;
      if (this.x1 <= -HORIZON_W) this.x1 = this.x2 + HORIZON_W;
      if (this.x2 <= -HORIZON_W) this.x2 = this.x1 + HORIZON_W;
    }
    draw(ctx) {
      const s = game.scale;
      const [sx, sy, sw, sh] = SPR.HORIZON[s - 1];
      ctx.drawImage(game.sprite, sx, sy, sw, sh, this.x1, HORIZON_Y, HORIZON_W, HORIZON_H);
      ctx.drawImage(game.sprite, sx, sy, sw, sh, this.x2, HORIZON_Y, HORIZON_W, HORIZON_H);
    }
  }

  /* ================================================================
   * 云朵
   * ================================================================ */
  class Cloud {
    constructor() {
      this.w = 46; this.h = 14;
      this.x = CANVAS_W + rand(0, 120);
      this.y = rand(30, 90);
      this.gap = rand(150, 450);
    }
    update(dt) {
      this.x -= 0.05 * (dt / (1000 / FPS)) * game.speed * 1.2;
      if (this.x + this.w < 0) this.respawn();
    }
    respawn() {
      this.x = CANVAS_W + this.gap;
      this.y = rand(30, 90);
    }
    draw(ctx) {
      const s = game.scale;
      const [sx, sy, sw, sh] = SPR.CLOUD[s - 1];
      ctx.globalAlpha = 0.75;
      ctx.drawImage(game.sprite, sx, sy, sw, sh, this.x, this.y, this.w, this.h);
      ctx.globalAlpha = 1;
    }
  }

  /* ================================================================
   * 夜空：月亮（7 相位）+ 星星
   * ================================================================ */
  class NightSky {
    constructor() {
      this.opacity = 0;       // 0 白天 → 1 夜晚
      this.phase = 3;         // 月相 0-6，3 为满月
      this.moonX = 0; this.moonY = 0;
      this.stars = [];
      this.active = false;
    }
    update(dt, inverted) {
      const target = inverted ? 1 : 0;
      const step = dt / 2000; // 2 秒渐变
      this.opacity += Math.sign(target - this.opacity) * Math.min(step, Math.abs(target - this.opacity));

      if (inverted && !this.active && this.opacity > 0.9) this.enterNight();
      if (!inverted) this.active = false;

      if (!this.active) return;
      // 月亮与星星缓慢向左漂移 + 星星闪烁
      const f = dt / (1000 / FPS);
      this.moonX -= 0.06 * f * game.speed * 0.3;
      if (this.moonX + 20 < 0) { this.moonX = CANVAS_W; this.phase = randInt(0, 6); }
      for (const st of this.stars) {
        st.x -= (0.09 + st.par) * f * game.speed * 0.25;
        if (st.x < -9) { st.x = CANVAS_W + rand(0, 200); st.y = rand(10, 80); }
        st.twinkle += dt;
        if (st.twinkle > 500) { st.on ^= 1; st.twinkle = 0; }
      }
    }
    enterNight() {
      this.active = true;
      this.phase = randInt(0, 6);
      this.moonX = CANVAS_W - 60; this.moonY = rand(20, 45);
      this.stars = [];
      const n = randInt(1, 3);
      for (let i = 0; i < n; i++) {
        this.stars.push({
          x: rand(0, CANVAS_W), y: rand(10, 85),
          par: rand(0, 0.06), on: true, twinkle: randInt(0, 500),
        });
      }
    }
    draw(ctx) {
      if (this.opacity <= 0.01) return;
      const s = game.scale;
      ctx.globalAlpha = this.opacity;
      const [mx, my, mw, mh] = SPR.MOON[s - 1];
      ctx.drawImage(game.sprite, mx + this.phase * 20 * s, my, mw, mh,
        this.moonX, this.moonY, 20, 40);
      for (const st of this.stars) {
        if (!st.on) continue;
        const [sx, sy, sw, sh] = SPR.STAR[s - 1];
        ctx.drawImage(game.sprite, sx, sy, sw, sh, st.x, st.y, 9, 9);
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ================================================================
   * 障碍物：仙人掌（小/大，1~3 连）与翼龙
   * ================================================================ */
  const OBSTACLE_TYPES = [
    { key: 'CACTUS_S', w: 17, h: 35, y: GROUND_Y - 35, minSpeed: 0,   multipleSpeed: 4, minGap: 120, boxes: CACTUS_S_BOXES },
    { key: 'CACTUS_L', w: 25, h: 50, y: GROUND_Y - 50, minSpeed: 0,   multipleSpeed: 7, minGap: 120, boxes: CACTUS_L_BOXES },
    { key: 'PTERO',    w: 46, h: 40, y: 0,             minSpeed: 8.5, multipleSpeed: 999, minGap: 150, boxes: PTERO_BOXES, fly: true },
  ];

  class Obstacle {
    constructor(type) {
      this.type = type;
      // 组合数量（小仙人掌在低速时最多 2 连，高速最多 3 连）
      let size = 1;
      if (!type.fly && game.speed >= type.multipleSpeed) {
        size = randInt(1, game.speed > 8 ? 3 : 2);
      }
      this.size = size;
      this.w = type.w * size;
      this.h = type.h;
      // 翼龙三档高度（矩阵模拟验证，speed 6~13 全区间结论一致）：
      //   y=100 低空：滑铲撞，必须跳跃
      //   y=78  中空：跳跃或滑铲均可
      //   y=60  高空：站立即可通过（纯压气氛，不影响手感）
      this.y = type.fly ? [GROUND_Y - 40, GROUND_Y - 62, GROUND_Y - 80][randInt(0, 2)] : type.y;
      this.x = CANVAS_W + 20;
      this.speedOffset = type.fly ? rand(-0.8, 0.4) : 0; // 翼龙相对地面速度偏移
      this.frame = 0;
      this.animTimer = 0;
    }
    update(dt) {
      const f = dt / (1000 / FPS);
      this.x -= (game.speed + this.speedOffset) * f; // 向左移动
      if (this.type.fly) {
        this.animTimer += dt;
        if (this.animTimer > 1000 / 6) { this.frame ^= 1; this.animTimer = 0; }
      }
    }
    getBoxes() {
      const out = [];
      for (let i = 0; i < this.size; i++) {
        for (const b of this.type.boxes) {
          out.push({ x: this.x + i * this.type.w + b.x, y: this.y + b.y, w: b.w, h: b.h });
        }
      }
      return out;
    }
    draw(ctx) {
      const s = game.scale;
      let sx, sy, sw, sh;
      if (this.type.fly) {
        [sx, sy, sw, sh] = SPR.PTERO[s - 1];
        sx += this.frame * 46 * s;
      } else if (this.type.key === 'CACTUS_S') {
        [sx, sy, sw, sh] = SPR.CACTUS_S[s - 1];
        sw = this.w * s;
      } else {
        [sx, sy, sw, sh] = SPR.CACTUS_L[s - 1];
        sw = this.w * s;
      }
      ctx.drawImage(game.sprite, sx, sy, sw, sh, this.x, this.y, this.w, this.h);
    }
  }

  /* ================================================================
   * 记分牌：HI 高分（半透明）+ 当前分，字形取自精灵表
   * ================================================================ */
  class ScoreBoard {
    constructor() {
      this.maxDigits = 5;
      this.flashTimer = 0; this.flashOn = true; this.flashing = false;
    }
    /** 把数字字符串从 xRight 向左展开绘制 */
    drawNum(ctx, str, xRight, alpha) {
      const s = game.scale;
      const d = SPR.DIGITS;
      const pitch = d.pitch[s - 1], h = d.h[s - 1];
      let x = xRight - pitch;
      ctx.globalAlpha = alpha;
      for (let i = str.length - 1; i >= 0; i--) {
        const ch = str[i];
        if (ch !== ' ') {
          const idx = ch === 'H' ? 10 : ch === 'I' ? 11 : +ch;
          const gx = d.x[s - 1][idx], gw = d.w[s - 1][idx];
          const ox = x + (pitch - gw / s); // 字形在 11px 槽位内右对齐
          ctx.drawImage(game.sprite, gx, 2, gw, h, ox, 12, gw / s, h / s);
        }
        x -= pitch;
      }
      ctx.globalAlpha = 1;
    }
    update(dt) {
      if (!this.flashing) return;
      this.flashTimer += dt;
      this.flashOn = Math.floor(this.flashTimer / 250) % 2 === 0;
      if (this.flashTimer > 1200) { this.flashing = false; this.flashOn = true; }
    }
    startFlash() { this.flashing = true; this.flashTimer = 0; }
    draw(ctx) {
      const hi = String(game.hiScore).padStart(this.maxDigits, '0');
      const cur = String(game.score).padStart(this.maxDigits, '0');
      const right = CANVAS_W - 12;
      this.drawNum(ctx, hi, right - 7 * SPR.DIGITS.pitch[game.scale - 1] - 4, 0.5);
      this.drawNum(ctx, cur, right, this.flashOn ? 1 : 0);
    }
  }

  /* ================================================================
   * 游戏结束面板：GAME OVER 横幅 + 重开按钮
   * ================================================================ */
  class GameOverPanel {
    constructor() { this.btn = null; }
    draw(ctx) {
      const s = game.scale;
      const [tx, ty, tw, th] = SPR.GAMEOVER[s - 1];
      ctx.drawImage(game.sprite, tx, ty, tw, th,
        (CANVAS_W - tw / s) / 2, 36, tw / s, th / s);
      const [rx, ry, rw, rh] = SPR.RESTART[s - 1];
      this.btn = { x: (CANVAS_W - rw / s) / 2, y: 78, w: rw / s, h: rh / s };
      ctx.drawImage(game.sprite, rx, ry, rw, rh, this.btn.x, this.btn.y, this.btn.w, this.btn.h);
    }
    hitBtn(x, y) {
      if (!this.btn) return false;
      const pad = 8;
      return x >= this.btn.x - pad && x <= this.btn.x + this.btn.w + pad &&
             y >= this.btn.y - pad && y <= this.btn.y + this.btn.h + pad;
    }
  }

  /* ================================================================
   * 主控制器（Runner）
   * ================================================================ */
  const Runner = {
    init() {
      game.canvas = document.getElementById('game-canvas');
      game.ctx = game.canvas.getContext('2d');
      game.cardEl = document.getElementById('game-card');

      // HiDPI：>1 使用 2x 精灵图
      game.scale = window.devicePixelRatio > 1 ? 2 : 1;
      game.sprite = new Image();
      game.sprite.src = game.scale === 2 ? SPRITE_2X : SPRITE_1X;
      game.sprite.onload = () => this.loopOnce();

      game.trex = new Trex();
      game.horizon = new Horizon();
      game.night = new NightSky();
      game.board = new ScoreBoard();
      game.over = new GameOverPanel();
      game.clouds = [new Cloud()];

      this.resize();
      window.addEventListener('resize', () => this.resize());
      this.bindInput();
      this.bindTouchUI();
      this.makeFavicon();

      requestAnimationFrame(t => { game.lastTime = t; this.loop(t); });
    },

    /**
     * 画布尺寸自适应容器 + devicePixelRatio
     *
     * 重要：游戏世界坐标恒为 600×150（CANVAS_W/CANVAS_H），
     * 这里只改变“显示像素尺寸 + 缩放矩阵”，世界坐标恒为 CANVAS_W×CANVAS_H。
     */
    resize() {
      const card = game.cardEl;
      const cssW = Math.max(240, Math.min(960, card.clientWidth - 12));
      const dpr = window.devicePixelRatio || 1;
      game.canvas.style.height = (cssW * CANVAS_H / CANVAS_W) + 'px';
      game.canvas.width = Math.round(cssW * dpr);
      game.canvas.height = Math.round(cssW * CANVAS_H / CANVAS_W * dpr);
      const k = dpr * cssW / CANVAS_W;
      game.ctx.setTransform(k, 0, 0, k, 0, 0);
      game.ctx.imageSmoothingEnabled = false;
    },

    /* ---------------- 输入 ---------------- */
    bindInput() {
      const primary = (srcEvent) => {
        SFX.ensure();
        if (game.state === 'WAITING') { this.start(); }
        else if (game.state === 'PLAYING') { game.trex.startJump(); }
        else if (game.state === 'CRASHED' && (!srcEvent || srcEvent.type !== 'keydown')) { this.restart(); }
      };
      document.addEventListener('keydown', (e) => {
        if (e.code === 'Space' || e.code === 'ArrowUp') {
          e.preventDefault();
          if (game.state === 'CRASHED') this.restart(); else primary(e);
        } else if (e.code === 'ArrowDown') {
          e.preventDefault();
          if (game.state === 'PLAYING') game.trex.setDuck(true);
        } else if (e.code === 'Enter' && game.state === 'CRASHED') {
          this.restart();
        } else if (e.code === 'KeyM') {
          SFX.toggleMute();
        }
      });
      document.addEventListener('keyup', (e) => {
        if (e.code === 'Space' || e.code === 'ArrowUp') game.trex.endJump();
        if (e.code === 'ArrowDown') game.trex.setDuck(false);
      });
      // 触摸：游戏卡片内任意点按 = 跳跃 / 重开（虚拟按键 / 全屏按钮自己处理）
      const card = game.cardEl;
      card.addEventListener('touchstart', (e) => {
        // 虚拟按键与全屏按钮在自己的处理器里处理，这里忽略
        if (e.target.closest && e.target.closest('.fs-btn, .touch-controls, .ctl-btn')) return;
        e.preventDefault(); // 阻止页面滚动/双击缩放/鼠标模拟事件
        primary(e);
      }, { passive: false });
      card.addEventListener('touchend', (e) => {
        if (e.target.closest && e.target.closest('.fs-btn, .touch-controls, .ctl-btn')) return;
        if (game.state === 'PLAYING') game.trex.endJump();
      }, { passive: false });
      // 鼠标：仅用于点重开按钮（桌面端）
      game.canvas.addEventListener('mousedown', (e) => {
        const r = game.canvas.getBoundingClientRect();
        const x = (e.clientX - r.left) * (CANVAS_W / r.width);
        const y = (e.clientY - r.top) * (CANVAS_W / r.width);
        if (game.state === 'CRASHED' && game.over.hitBtn(x, y)) this.restart();
      });
      // 切到后台时重置时钟（回来不瞬移）
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) game.lastTime = 0;
      });
    },

    /** 移动端虚拟按键（跳跃/下蹲）+ 全屏切换 */
    bindTouchUI() {
      const jumpBtn = document.getElementById('btn-jump');
      const duckBtn = document.getElementById('btn-duck');
      const fsBtn = document.getElementById('btn-fs');

      const jump = (down) => {
        SFX.ensure();
        if (down) {
          if (game.state === 'WAITING') this.start();
          else if (game.state === 'PLAYING') game.trex.startJump();
          else if (game.state === 'CRASHED') this.restart();
        } else {
          game.trex.endJump();
        }
      };
      // 用 Pointer Events 并捕获指针，保证按住后滑出按钮仍能收到 up
      jumpBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { jumpBtn.setPointerCapture(e.pointerId); } catch (_) {}
        jump(true);
      });
      ['pointerup', 'pointercancel'].forEach(ev =>
        jumpBtn.addEventListener(ev, (e) => { e.preventDefault(); jump(false); }));
      jumpBtn.addEventListener('lostpointercapture', () => jump(false));

      const duck = (down) => {
        SFX.ensure();
        if (game.state === 'PLAYING') game.trex.setDuck(down);
      };
      duckBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { duckBtn.setPointerCapture(e.pointerId); } catch (_) {}
        duck(true);
      });
      ['pointerup', 'pointercancel'].forEach(ev =>
        duckBtn.addEventListener(ev, (e) => { e.preventDefault(); duck(false); }));
      duckBtn.addEventListener('lostpointercapture', () => duck(false));

      // 长按不弹系统菜单
      [jumpBtn, duckBtn, fsBtn].forEach(b =>
        b.addEventListener('contextmenu', e => e.preventDefault()));

      // 全屏：优先 Fullscreen API，不支持/被拒时退化为“沉浸模式”（隐藏页面杂项）
      const setFsUI = (on) => {
        fsBtn.textContent = on ? '✕' : '⛶';
        game.cardEl.classList.toggle('fs-on', on);
      };
      const isFsActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement ||
        document.body.classList.contains('immersive'));

      fsBtn.addEventListener('click', () => {
        SFX.ensure();
        const card = game.cardEl;
        if (isFsActive()) {
          document.body.classList.remove('immersive');
          if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
          setFsUI(false);
          setTimeout(() => this.resize(), 80);
          return;
        }
        const req = card.requestFullscreen || card.webkitRequestFullscreen;
        if (!req) { // iOS Safari 等：直接沉浸模式
          document.body.classList.add('immersive');
          setFsUI(true);
          setTimeout(() => this.resize(), 80);
          return;
        }
        try {
          const p = req.call(card);
          if (p && typeof p.then === 'function') {
            p.then(() => setFsUI(true))
             .catch(() => { // 被拒（iPad Safari 等）→ 降级沉浸模式
               document.body.classList.add('immersive');
               setFsUI(true);
               setTimeout(() => this.resize(), 80);
             });
          } else {
            setFsUI(true);
          }
        } catch (_) {
          document.body.classList.add('immersive');
          setFsUI(true);
        }
        // 兼容旧版同步 API：首次点击先给予视觉反馈
        setFsUI(true);
        setTimeout(() => this.resize(), 80);
      });

      const syncFs = () => {
        setFsUI(isFsActive());
        this.resize();
      };
      document.addEventListener('fullscreenchange', syncFs);
      document.addEventListener('webkitfullscreenchange', syncFs);
    },

    /* ---------------- 流程 ---------------- */
    start() {
      game.state = 'PLAYING';
      game.trex.startJump();
    },

    restart() {
      // 刚撞棺不超过 400ms 时忽略重开，避免死亡瞬间误触跳过结算画面
      if (game.state === 'CRASHED' && performance.now() - (game.crashTime || 0) < 400) return;
      game.state = 'PLAYING';
      game.speed = START_SPEED;
      game.score = 0;
      game.distanceRan = 0;
      game.obstacles = [];
      game.inverted = false;
      game.invertCount = 0;
      game.cardEl.classList.remove('night');
      game.trex.reset();
      game.clouds = [new Cloud()];
      SFX.press();
    },

    gameOver() {
      game.state = 'CRASHED';
      game.crashTime = performance.now();
      SFX.hit();
      if (game.score > game.hiScore) {
        game.hiScore = game.score;
        localStorage.setItem('dino-hiscore', String(game.hiScore));
      }
    },

    /* ---------------- 障碍物生成 ---------------- */
    maybeAddObstacle() {
      if (game.obstacles.length === 0) {
        if (game.score > 5) this.addObstacle();
        return;
      }
      const last = game.obstacles[game.obstacles.length - 1];
      const minGap = Math.round(last.w * game.speed + 120 * 0.6);
      const maxGap = Math.round(minGap * 1.5);
      if (last.x + last.w + rand(minGap, maxGap) < CANVAS_W) this.addObstacle();
    },

    addObstacle() {
      const pool = OBSTACLE_TYPES.filter(t => game.speed >= t.minSpeed);
      let type = pool[randInt(0, pool.length - 1)];
      // 同类障碍屏上最多 2 组，避免连续刷屏
      const dup = game.obstacles.filter(o => o.type.key === type.key).length;
      if (dup >= 2) {
        const others = pool.filter(t => t.key !== type.key);
        if (others.length) type = others[randInt(0, others.length - 1)];
      }
      game.obstacles.push(new Obstacle(type));
    },

    /* ---------------- 每帧更新 ---------------- */
    /**
     * 把一帧拆成若干固定小步（≤ STEP_MS），防止高刷/掉帧时单帧位移过大
     * 导致碰撞盒隧穿（穿透窄仙人掌）。dt 已在外层钳到 MAX_FRAME_MS。
     */
    update(dt) {
      game.board.update(dt);
      game.night.update(dt, game.inverted);
      for (const c of game.clouds) c.update(dt);
      if (game.clouds.length < 3 && Math.random() < 0.006) game.clouds.push(new Cloud());
      game.clouds = game.clouds.filter(c => c.x + c.w > -60);

      if (game.state !== 'PLAYING') { game.trex.update(dt); return; }

      let remain = dt;
      while (remain > 0) {
        const step = Math.min(remain, STEP_MS);
        remain -= step;
        if (!this.step(step)) return; // 撞毁后中止本帧后续子步
      }
    },

    /** 单个物理子步；返回 false 表示已撞毁 */
    step(dt) {
      const f = dt / (1000 / FPS);

      // 速度与里程
      game.speed = Math.min(MAX_SPEED, game.speed + ACCELERATION * f);
      game.distanceRan += game.speed * f;
      const newScore = Math.round(game.distanceRan * DIST_COEFF);
      if (Math.floor(newScore / 100) > Math.floor(game.score / 100)) {
        SFX.point();
        game.board.startFlash();
      }
      game.score = newScore;

      // 昼夜切换（每 INVERT_EVERY 分翻转一次）
      if (Math.floor(game.score / INVERT_EVERY) > game.invertCount) {
        game.invertCount = Math.floor(game.score / INVERT_EVERY);
        game.inverted = !game.inverted;
        game.cardEl.classList.toggle('night', game.inverted);
      }

      game.trex.update(dt);
      game.horizon.update(dt);
      for (const o of game.obstacles) o.update(dt);

      this.maybeAddObstacle();
      game.obstacles = game.obstacles.filter(o => o.x + o.w > -20);

      // 碰撞检测（多碰撞盒 AABB）
      const tBoxes = game.trex.getBoxes();
      for (const o of game.obstacles) {
        for (const tb of tBoxes) {
          for (const ob of o.getBoxes()) {
            if (boxHit(tb, ob)) { this.gameOver(); return false; }
          }
        }
      }
      return true;
    },

    /* ---------------- 渲染 ---------------- */
    render() {
      const ctx = game.ctx;
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      game.night.draw(ctx);
      game.horizon.draw(ctx);
      for (const c of game.clouds) c.draw(ctx);
      for (const o of game.obstacles) o.draw(ctx);
      game.trex.draw(ctx);
      game.board.draw(ctx);
      if (game.state === 'CRASHED') game.over.draw(ctx);
    },

    loop(t) {
      if (!game.lastTime) game.lastTime = t;
      const dt = Math.min(t - game.lastTime, MAX_FRAME_MS); // 钳制最大帧间隔，防瞬移
      game.lastTime = t;
      this.update(dt);
      this.render();
      requestAnimationFrame(tt => this.loop(tt));
    },
    loopOnce() { this.render(); }, // 精灵图加载完成后先画一帧

    /** 用小恐龙头部生成网站 favicon（零资源文件） */
    makeFavicon() {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const cx = c.getContext('2d');
      cx.imageSmoothingEnabled = false;
      const s = game.scale;
      const [bx, by] = SPR.TREX_BASE[s - 1];
      cx.drawImage(game.sprite, bx, by, 44 * s, 47 * s, 0, 0, 32, 34);
      let link = document.querySelector('link[rel="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = c.toDataURL('image/png');
    },
  };

  // 启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => Runner.init());
  } else {
    Runner.init();
  }

  // 调试句柄（控制台可用 __DINO__.game 查看状态，例如无敌：__DINO__.game.obstacles = []）
  globalThis.__DINO__ = { game, Runner, SFX, Obstacle, OBSTACLE_TYPES, Trex };
})();
