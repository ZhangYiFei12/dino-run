// 翼龙三档高度可解决性验证：直接驱动真实游戏代码
'use strict';
const fs = require('fs');
const store = {};
global.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
function mkCtx() {
  return new Proxy({}, { get(t, p) { if (!(p in t)) t[p] = () => undefined; return t[p]; }, set() { return true; } });
}
const listeners = {};
const canvasEl = { width: 600, height: 150, style: {}, getContext: () => mkCtx(),
  addEventListener: (e, f) => { (listeners[e] = listeners[e] || []).push(f); },
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 150 }) };
const cardEl = { clientWidth: 612, style: {},
  addEventListener: (e, f) => { (listeners['card:' + e] = listeners['card:' + e] || []).push(f); },
  classList: { _s: new Set(), toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); },
    remove(c) { this._s.delete(c); }, add(c) { this._s.add(c); }, contains(c) { return this._s.has(c); } } };
const mkBtn = () => ({ textContent: '', _h: {}, addEventListener(e, f) { (this._h[e] = this._h[e] || []).push(f); }, setPointerCapture() {} });
const btnJump = mkBtn(), btnDuck = mkBtn(), btnFs = mkBtn();
const bodyCls = { _s: new Set(), contains(c) { return this._s.has(c); }, add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); } };
global.document = {
  readyState: 'complete',
  getElementById: id => id === 'game-canvas' ? canvasEl : id === 'btn-jump' ? btnJump
    : id === 'btn-duck' ? btnDuck : id === 'btn-fs' ? btnFs : cardEl,
  body: { classList: bodyCls },
  addEventListener: (e, f) => { (listeners['doc:' + e] = listeners['doc:' + e] || []).push(f); },
  createElement: t => (t === 'canvas' ? { width: 0, height: 0, getContext: () => mkCtx(), toDataURL: () => '' } : { rel: '', href: '' }),
  querySelector: () => null, head: { appendChild() {} },
};
global.window = { devicePixelRatio: 1, addEventListener: (e, f) => { (listeners['win:' + e] = listeners['win:' + e] || []).push(f); } };
let rafCb = null;
global.requestAnimationFrame = cb => { rafCb = cb; };
global.Image = class { set src(v) { this.onload && this.onload(); } };

eval(fs.readFileSync(__dirname + '/sprites.js', 'utf8').replace('const SPRITE_1X', 'global.SPRITE_1X').replace('const SPRITE_2X', 'global.SPRITE_2X'));
eval(fs.readFileSync(__dirname + '/game.js', 'utf8'));

const g = __DINO__.game;
let vt = 0;
const frame = () => { vt += 16.7; const cb = rafCb; rafCb = null; cb(vt); };
const key = c => (listeners['doc:keydown'] || []).forEach(f => f({ code: c, preventDefault() {} }));
const keyUp = c => (listeners['doc:keyup'] || []).forEach(f => f({ code: c }));

// 找到 Obstacle 构造器（通过真实生成路径拿到实例再克隆它的类型）
function spawnPteroAt(y) {
  g.obstacles = [];
  const PTERO = __DINO__.OBSTACLE_TYPES.find(t => t.key === 'PTERO');
  const ob = new __DINO__.Obstacle(PTERO);
  ob.y = y;
  ob.x = 620;
  g.obstacles.push(ob);
  return ob;
}

function run(pteroY, action) {
  g.state = 'PLAYING'; g.score = 0; g.distanceRan = 0; g.speed = 10;
  g.trex.reset(); g.obstacles = [];
  const ob = spawnPteroAt(pteroY);
  if (!ob) return 'skip';
  // 冻结自动生成，确保只测翼龙本身（否则新生成的仙人掌会干扰结果）
  const origAdd = __DINO__.Runner.maybeAddObstacle;
  __DINO__.Runner.maybeAddObstacle = () => {};
  let ducking = action === 'duck';
  g.trex.setDuck(ducking);
  let jumped = false;
  try {
    for (let i = 0; i < 6000; i++) {
      if (action === 'jump' && !jumped && ob.x < 24 + 44 + 90 && ob.x > 24) {
        g.trex.startJump(); jumped = true;
      }
      frame();
      if (g.state !== 'PLAYING') return 'CRASH';
      if (ob.x + ob.w < 0) return 'OK';
    }
  } finally {
    __DINO__.Runner.maybeAddObstacle = origAdd;
  }
  return 'TIMEOUT';
}

// 只保留翼龙：把速度调到 10 让 pool 含翼龙
console.log('三档高度（y=100 低 / 78 中 / 60 高）可行性：');
for (const [label, y] of [['低 y=100', 100], ['中 y=78', 78], ['高 y=60', 60]]) {
  const none = run(y, 'none'), duck = run(y, 'duck'), jump = run(y, 'jump');
  console.log(`  ${label}: 站立=${none} 滑铲=${duck} 跳跃=${jump}`);
}
