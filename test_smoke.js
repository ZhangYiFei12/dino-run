// Node 冒烟测试：stub DOM/Canvas，跑游戏逻辑若干虚拟时间
'use strict';
const fs = require('fs');

// ---- stubs ----
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
};

function mkCtx() {
  return new Proxy({}, {
    get(t, p) {
      if (p === 'canvas') return {};
      if (!(p in t)) t[p] = (...a) => {
        // drawImage 校验源坐标非负
        if (p === 'drawImage') {
          for (const v of a.slice(1, 5)) {
            if (typeof v === 'number' && (v < 0 || !isFinite(v))) {
              throw new Error('drawImage bad source rect: ' + a.join(','));
            }
          }
        }
        return undefined;
      };
      return t[p];
    },
    set() { return true; },
  });
}
const canvasEl = {
  width: 600, height: 150, style: {},
  getContext: () => mkCtx(),
  addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 150 }),
};
const listeners = {};
const cardEl = {
  clientWidth: 612, style: {},
  addEventListener: (ev, fn) => { (listeners['card:' + ev] = listeners['card:' + ev] || []).push(fn); },
  classList: {
    _s: new Set(),
    toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); },
    remove(c) { this._s.delete(c); },
    add(c) { this._s.add(c); },
  },
};
const headEl = { appendChild: () => {} };
global.document = {
  readyState: 'complete',
  getElementById: id => (id === 'game-canvas' ? canvasEl : cardEl),
  body: { classList: { contains: () => false, add() {}, remove() {} } },
  addEventListener: (ev, fn) => { (listeners['doc:' + ev] = listeners['doc:' + ev] || []).push(fn); },
  createElement: tag => (tag === 'canvas'
    ? { width: 0, height: 0, getContext: () => mkCtx(), toDataURL: () => 'data:,' }
    : { rel: '', href: '', }),
  querySelector: () => null,
  head: headEl,
};
global.window = {
  devicePixelRatio: 1,
  addEventListener: (ev, fn) => { (listeners['win:' + ev] = listeners['win:' + ev] || []).push(fn); },
  AudioContext: undefined,
  webkitAudioContext: undefined,
};
let rafCb = null;
global.requestAnimationFrame = cb => { rafCb = cb; };
global.Image = class {
  set src(v) { this.onload && this.onload(); }
};

// ---- load game ----
// 注意：sprites.js 用 const 声明，eval 作用域不外泄，改为挂到 global
eval(fs.readFileSync(__dirname + '/sprites.js', 'utf8')
  .replace('const SPRITE_1X', 'global.SPRITE_1X')
  .replace('const SPRITE_2X', 'global.SPRITE_2X'));
eval(fs.readFileSync(__dirname + '/game.js', 'utf8'));

// ---- helpers ----
let vtime = 0;
function frames(n, step = 16.7) {
  for (let i = 0; i < n; i++) {
    vtime += step;
    const cb = rafCb; rafCb = null;
    if (!cb) throw new Error('no rAF scheduled');
    cb(vtime);
  }
}
function key(code) {
  (listeners['doc:keydown'] || []).forEach(fn => fn({ code, preventDefault() {} }));
}
function keyUp(code) {
  (listeners['doc:keyup'] || []).forEach(fn => fn({ code }));
}

const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('PASS:', msg); };

// ---- tests ----
frames(30); // 待机
assert(__DINO__.game.state === 'WAITING', '初始处于待机状态');

key('Space'); keyUp('Space'); // 开局
assert(__DINO__.game.state === 'PLAYING', '按空格进入 PLAYING');
assert(__DINO__.game.trex.jumping || __DINO__.game.trex.y < __DINO__.game.trex.groundY, '开局起跳');

frames(120); // 落地
assert(!__DINO__.game.trex.jumping && __DINO__.game.trex.y === __DINO__.game.trex.groundY, '跳跃后落地');
assert(__DINO__.game.score > 0, '开始计分 score=' + __DINO__.game.score);

// 长跑到 100 分验证加检测分音效/闪烁不崩溃，同时自动跳障碍
for (let i = 0; i < 4000 && __DINO__.game.state === 'PLAYING' && __DINO__.game.score < 120; i++) {
  frames(1);
  // 简单AI：检测前方障碍并跳跃
  const o = __DINO__.game.obstacles[0];
  if (o && !__DINO__.game.trex.jumping && o.x - __DINO__.game.trex.x < 60 + __DINO__.game.speed * 8) {
    key('Space'); frames(10); keyUp('Space');
  }
}
assert(__DINO__.game.score >= 100, '跑到 100+ 分，当前 score=' + __DINO__.game.score + ' state=' + __DINO__.game.state);

// 碰撞测试：不跳，等撞击
if (__DINO__.game.state === 'PLAYING') {
  let guard = 0;
  while (__DINO__.game.state === 'PLAYING' && guard++ < 3000) frames(1);
  assert(__DINO__.game.state === 'CRASHED', '不操作最终撞上障碍进入 CRASHED (guard=' + guard + ')');
}

// 重开（等过 400ms 防误触保护期）
if (__DINO__.game.state === 'CRASHED') {
  const hs = __DINO__.game.hiScore;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 450); // 同步休眠 450ms
  key('Enter');
  assert(__DINO__.game.state === 'PLAYING' && __DINO__.game.score === 0, 'Enter 重开成功');
  assert(hs > 0 && store['dino-hiscore'] == hs, '最高分已持久化 hi=' + hs);
}

// 静音切换
key('KeyM');
assert(__DINO__.SFX.muted === true, 'M 键静音生效');

// ---- 全屏回归测试 ----
// 过去 bug：resize 把显示宽度写入 game.width，全屏（宽阔显示）时
// 障碍物生成判定被拉大，障碍会堆叠到几乎贴合，根本没法玩。
cardEl.clientWidth = 1400;          // 模拟全屏宽屏
__DINO__.Runner.resize();
assert(__DINO__.game.width === 600, '全屏 resize 后逻辑宽度仍恒为 600');
assert(__DINO__.game.obstacles.every(o => o.x >= 600), '障碍物均在屏幕外(x≥600)生成');

let minGapSeen = Infinity;
for (let i = 0; i < 1500 && __DINO__.game.state === 'PLAYING'; i++) {
  frames(1);
  const list = __DINO__.game.obstacles.slice().sort((a, b) => a.x - b.x);
  for (let j = 1; j < list.length; j++) {
    const prev = list[j - 1], cur = list[j];
    if (prev.x >= 0 && prev.x + prev.w <= 600) {   // 前一个已在屏内
      minGapSeen = Math.min(minGapSeen, cur.x - (prev.x + prev.w));
    }
  }
  // 简单 AI 躲避
  const o = __DINO__.game.obstacles.filter(k => k.x + k.w > 24).sort((a, b) => a.x - b.x)[0];
  if (o && !__DINO__.game.trex.jumping && o.x - __DINO__.game.trex.x < 60 + __DINO__.game.speed * 8) {
    key('Space'); frames(8); keyUp('Space');
  }
}
assert(__DINO__.game.width === 600, '全屏游玩期间逻辑宽度未被改写');
assert(minGapSeen === Infinity || minGapSeen >= 150,
  '全屏下障碍间距正常 minGap=' + (minGapSeen === Infinity ? '∞' : minGapSeen.toFixed(0)));

console.log('\n冒烟测试完成');
