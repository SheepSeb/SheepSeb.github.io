/*
 * Pixel society background.
 * A multi-agent world in the page margins. Robots chop wood, mine stone, farm,
 * plant trees, build and upgrade houses, and trade between towns. Drones scout
 * and airlift materials to any town's construction site, talking to nearby
 * agents over comm links. Finished tasks pop a "+1" reward.
 * Paths walked often wear into dirt roads.
 */
(function () {
  'use strict';

  var canvas = document.getElementById('bg-canvas');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var P = 3, TS = 8; // screen px per art px, art px per tile
  var GRASS = 0, TREE = 1, ROCK = 2, WATER = 3, FIELD = 4, ROAD = 5, HOUSE = 6, SITE = 7, CENTER = 8;
  var W = 0, H = 0, C = 0, R = 0, tiles = [], agents = [], drones = [], pops = [], towns = [], parts = [], pal, now = 0, maxAgents = 0;

  var PAL = {
    light: {
      tuft: '#d5e3cb', trunk: '#9b7653', leaf: '#86b56f', leafDark: '#628f50',
      rock: '#aab0ba', rockDark: '#80868f', water: '#a6c8e8', waterHi: '#dbeaf7',
      soil: '#dcc7a8', crop: '#8fbf6a', ripe: '#e3b84b', road: '#ebe1d1',
      wall: '#e4d5bf', wallDark: '#bfac93', door: '#8a6a4d', window: '#9fb6d9',
      scaffold: '#b89470', metal: '#9aa3b5', legs: '#6b6b78', shadow: '#c8c8c8', smoke: '#cfcfcf', spark: '#f0b429',
      towns: ['#2f5fd6', '#c94f4f', '#3f8f5f', '#8a5fc9']
    },
    dark: {
      tuft: '#1f2a22', trunk: '#6b4f38', leaf: '#3f6b47', leafDark: '#2d4f35',
      rock: '#4f5562', rockDark: '#393e49', water: '#22385a', waterHi: '#3b5a85',
      soil: '#3d3226', crop: '#4f7a3f', ripe: '#c9a143', road: '#2a2721',
      wall: '#4a4552', wallDark: '#36323d', door: '#221e28', window: '#ffd166',
      scaffold: '#7a6248', metal: '#8a93a6', legs: '#5a5a6a', shadow: '#0c0c10', smoke: '#3a3a46', spark: '#ffd166',
      towns: ['#7ea2ff', '#ff8a75', '#5fbf8f', '#c49bff']
    }
  };

  /* ---------- helpers ---------- */

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function T(x, y) { return x >= 0 && y >= 0 && x < C && y < R ? tiles[y * C + x] : null; }
  function rect(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
  function dist(t, tw) { return Math.abs(t.x - tw.x) + Math.abs(t.y - tw.y); }

  // Nearest tile within rmax that passes pred (random tie-break so towns don't grow in a line).
  function pick(tw, pred, rmax, rmin) {
    var best = null, bs = 1e9;
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i], d = dist(t, tw);
      if (d > rmax || d < (rmin || 0) || !pred(t)) continue;
      var s = d + Math.random() * 1.5;
      if (s < bs) { bs = s; best = t; }
    }
    return best;
  }

  function crowded(t) {
    var n = [T(t.x + 1, t.y), T(t.x - 1, t.y), T(t.x, t.y + 1), T(t.x, t.y - 1)];
    for (var i = 0; i < 4; i++) if (n[i] && n[i].t >= HOUSE) return true;
    return false;
  }

  function burst(x, y, c, n, up) {
    for (var i = 0; i < n; i++) {
      parts.push({ x: x * TS + 4, y: y * TS + 3, vx: rnd(-8, 8), vy: rnd(-14, -4) - (up || 0),
        life: 0.8, max: 0.8, c: c, g: !up });
    }
  }

  /* ---------- plans: an agent runs a queue of go / work / act steps ---------- */

  function go(x, y) { return { k: 'go', x: x, y: Math.min(y, R - 1) }; }
  function work(t, fx) { return { k: 'work', t: t, fx: fx }; }
  function act(f) { return { k: 'act', f: f }; }
  function home(a, tw, res) {
    return [go(tw.x, tw.y), act(function () { if (a.carry) { tw[res]++; reward(a.x, a.y, tw.col); } a.carry = null; })];
  }

  function chop(a, tw) {
    var t = pick(tw, function (t) { return t.t === TREE && t.g >= 1 && !t.res; }, 16);
    if (!t) return null;
    t.res = a;
    return [go(t.x, t.y + 1), work(2.4, 'chop'), act(function () {
      t.res = null; t.t = GRASS; t.wear = 0; a.carry = 'wood'; burst(t.x, t.y, pal.leaf, 6);
    })].concat(home(a, tw, 'wood'));
  }

  function mine(a, tw) {
    var t = pick(tw, function (t) { return t.t === ROCK && !t.res; }, 18);
    if (!t) return null;
    t.res = a;
    return [go(t.x, t.y + 1), work(2.8, 'mine'), act(function () {
      t.res = null; a.carry = 'stone'; burst(t.x, t.y, pal.rockDark, 4);
      if (--t.hp <= 0) { t.t = GRASS; spawnRock(); }
    })].concat(home(a, tw, 'stone'));
  }

  function farm(a, tw) {
    var f = pick(tw, function (t) { return t.t === FIELD && t.g >= 1 && !t.res; }, 10);
    if (f) {
      f.res = a;
      return [go(f.x, f.y), work(1.6, 'farm'), act(function () {
        f.res = null; f.g = 0; a.carry = 'food';
      })].concat(home(a, tw, 'food'));
    }
    if (tw.fields >= 2 + tw.houses.length) return null;
    var g = pick(tw, function (t) { return t.t === GRASS && !t.res && !crowded(t); }, 7, 2);
    if (!g) return null;
    g.res = a;
    return [go(g.x, g.y), work(2, 'farm'), act(function () {
      g.res = null;
      if (g.t === GRASS) { g.t = FIELD; g.g = 0; tw.fields++; }
    })];
  }

  function plant(a, tw) {
    var trees = 0;
    for (var i = 0; i < tiles.length; i++) if (tiles[i].t === TREE) trees++;
    if (trees > tiles.length * 0.12) return null;
    var g = pick(tw, function (t) { return t.t === GRASS && t.wear < 2 && !t.res && !crowded(t); }, 14, 6);
    if (!g) return null;
    g.res = a;
    return [go(g.x, g.y), work(1, 'farm'), act(function () {
      g.res = null;
      if (g.t === GRASS) { g.t = TREE; g.g = 0.05; }
    })];
  }

  function trade(a, tw) {
    if (towns.length < 2) return null;
    var other = towns[(towns.indexOf(tw) + 1 + Math.floor(Math.random() * (towns.length - 1))) % towns.length];
    var res = ['wood', 'stone', 'food'].sort(function (p, q) { return tw[q] - tw[p]; })[0];
    if (tw[res] < 4) return null;
    tw[res]--;
    return [go(tw.x, tw.y), act(function () { a.carry = res; }), go(other.x, other.y), act(function () {
      other[res]++; a.carry = null; burst(other.x, other.y, pal.spark, 8, 6);
    }), go(tw.x, tw.y)];
  }

  function build(a, tw) {
    var s = tw.site;
    if (!s) return null;
    var res = s.need.wood > 0 && tw.wood > 0 ? 'wood' : s.need.stone > 0 && tw.stone > 0 ? 'stone' : null;
    if (!res) return null;
    tw[res]--; s.need[res]--;
    return [go(tw.x, tw.y), act(function () { a.carry = res; }), go(s.x, s.y + 1), work(1.4, 'build'),
      act(function () {
        a.carry = null;
        if (++s.prog >= s.total) finish(tw, s);
      })];
  }

  function wander(a, tw) {
    var x = Math.max(0, Math.min(C - 1, tw.x + Math.round(rnd(-3, 3))));
    var y = Math.max(0, Math.min(R - 1, tw.y + Math.round(rnd(-3, 3))));
    return [go(x, y), work(rnd(1, 3), null)];
  }

  function chooseJob(a) {
    var tw = a.town;
    var plan = Math.random() < 0.7 ? build(a, tw) : null;
    if (!plan) {
      var jobs = [[chop, tw.wood < 10 ? 3 : 0.6], [mine, tw.stone < 8 ? 2 : 0.4], [farm, 2],
        [plant, 0.8], [trade, 0.35], [wander, 0.3]];
      var sum = 0, i;
      for (i = 0; i < jobs.length; i++) sum += jobs[i][1];
      var r = Math.random() * sum;
      for (i = 0; i < jobs.length && (r -= jobs[i][1]) > 0; i++);
      plan = jobs[Math.min(i, jobs.length - 1)][0](a, tw);
    }
    a.plan = plan || wander(a, tw);
  }

  /* ---------- towns ---------- */

  function planSite(tw) {
    var grow = tw.houses.length < 5 || Math.random() < 0.4;
    var s = grow ? pick(tw, function (t) { return t.t === GRASS && !t.res && !crowded(t); }, 8, 1) : null;
    var lvl = 1;
    if (!s) {
      s = null;
      for (var i = 0; i < tw.houses.length; i++) {
        var h = tw.houses[i];
        if (h.lvl < 3 && (!s || h.lvl < s.lvl)) s = h;
      }
      if (!s) return;
      lvl = s.lvl + 1;
    }
    s.prev = s.t === HOUSE ? s.lvl : 0;
    s.t = SITE; s.target = lvl; s.prog = 0; s.tw = tw.col;
    s.need = { wood: 2 + lvl, stone: 1 + lvl };
    s.total = s.need.wood + s.need.stone;
    tw.site = s;
  }

  function reward(x, y, col) { pops.push({ x: x * TS + 2, y: y * TS - 4, life: 1.2, c: col }); }

  /* ---------- drones: fly straight, airlift to any site, else scout ---------- */

  function spawnDrone(tw) {
    drones.push({ town: tw, x: tw.x, y: tw.y, tx: tw.x, ty: tw.y, wait: 0, carry: null, scan: false,
      onArrive: null, ph: rnd(0, 10) });
  }

  function droneJob(d) {
    var tw = d.town, start = Math.floor(Math.random() * towns.length);
    for (var i = 0; i < towns.length; i++) {
      var o = towns[(start + i) % towns.length], s = o.site;
      if (!s) continue;
      var res = s.need.wood > 0 && tw.wood > 3 ? 'wood' : s.need.stone > 0 && tw.stone > 3 ? 'stone' : null;
      if (!res) continue;
      tw[res]--; s.need[res]--;
      d.tx = tw.x; d.ty = tw.y;
      d.onArrive = function () {
        d.carry = res; d.wait = 0.6; d.tx = s.x; d.ty = s.y - 0.5;
        d.onArrive = function () {
          d.carry = null; d.wait = 0.8; reward(s.x, s.y, tw.col);
          if (++s.prog >= s.total) finish(o, s);
        };
      };
      return;
    }
    d.tx = Math.max(0, Math.min(C - 1, tw.x + rnd(-10, 10)));
    d.ty = Math.max(1, Math.min(R - 1, tw.y + rnd(-8, 8)));
    d.onArrive = function () { d.scan = true; d.wait = rnd(1.5, 3); };
  }

  function updateDrone(d, dt) {
    if (d.wait > 0) { d.wait -= dt; return; }
    d.scan = false;
    var dx = d.tx - d.x, dy = d.ty - d.y, l = Math.sqrt(dx * dx + dy * dy);
    if (l > 0.05) { var m = Math.min(l, 3.2 * dt); d.x += dx / l * m; d.y += dy / l * m; return; }
    if (d.onArrive) { var f = d.onArrive; d.onArrive = null; f(); } else droneJob(d);
  }

  function finish(tw, s) {
    s.t = HOUSE; s.lvl = s.target; tw.site = null;
    if (s.prev === 0) tw.houses.push(s);
    burst(s.x, s.y, tw.col, 12, 8);
    reward(s.x, s.y - 1, tw.col);
  }

  function spawnAgent(tw, x, y) {
    agents.push({ town: tw, x: x, y: y, ix: x, iy: y, plan: [], carry: null, fx: null,
      moving: false, sp: rnd(1.5, 2.1), ph: rnd(0, 10) });
  }

  function spawnRock() {
    for (var k = 0; k < 40; k++) {
      var t = T(Math.floor(rnd(0, C)), Math.floor(rnd(0, R)));
      if (t.t !== GRASS || t.wear > 0 || t.res) continue;
      var far = true;
      for (var i = 0; i < towns.length; i++) if (dist(t, towns[i]) < 7) far = false;
      if (far) { t.t = ROCK; t.hp = 3; return; }
    }
  }

  /* ---------- world ---------- */

  function blob(n, rmax, prob, fn) {
    for (var k = 0; k < n; k++) {
      var cx = rnd(0, C), cy = rnd(0, R), r = rnd(1, rmax);
      for (var y = Math.floor(cy - r); y <= cy + r; y++) {
        for (var x = Math.floor(cx - r); x <= cx + r; x++) {
          var t = T(x, y);
          if (t && (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r && Math.random() < prob) fn(t);
        }
      }
    }
  }

  function gen() {
    C = Math.ceil(W / (P * TS)); R = Math.ceil(H / (P * TS));
    tiles = []; agents = []; drones = []; pops = []; towns = []; parts = [];
    maxAgents = Math.max(12, Math.min(60, Math.round(C * R / 50)));
    for (var y = 0; y < R; y++) for (var x = 0; x < C; x++) {
      tiles.push({ x: x, y: y, t: GRASS, g: 1, wear: 0, h: (x * 73856093 ^ y * 19349663) >>> 0 });
    }
    blob(Math.round(C * R / 110), 3.5, 0.7, function (t) { t.t = TREE; t.g = 1; });
    blob(Math.round(C * R / 170), 1.6, 0.6, function (t) { t.t = ROCK; t.hp = 3; });
    blob(2, 2.2, 1, function (t) { t.t = WATER; });

    // Towns sit in the side margins beside the 720px content column.
    var margin = (W - 760) / 2, spots;
    if (margin >= 180) {
      var lx = margin / 2 / W, rx = 1 - lx;
      spots = [[lx, 0.28], [rx, 0.68]];
      if (H > 760) spots.push([lx, 0.82], [rx, 0.18]);
    } else {
      spots = [[0.2, 0.08], [0.8, 0.93]];
    }
    spots.forEach(function (sp, i) {
      var tw = { x: Math.round(sp[0] * (C - 1)), y: Math.round(sp[1] * (R - 1)),
        col: i, wood: 6, stone: 4, food: 2, houses: [], fields: 0, site: null };
      for (var yy = tw.y - 3; yy <= tw.y + 3; yy++) for (var xx = tw.x - 3; xx <= tw.x + 3; xx++) {
        var t = T(xx, yy);
        if (t) t.t = GRASS;
      }
      T(tw.x, tw.y).t = CENTER; T(tw.x, tw.y).tw = i;
      towns.push(tw);
      for (var k = 0; k < 2; k++) {
        planSite(tw);
        if (tw.site) { tw.site.prog = tw.site.total; finish(tw, tw.site); }
      }
      for (k = 0; k < 3; k++) spawnAgent(tw, tw.x, tw.y);
      spawnDrone(tw);
    });
  }

  /* ---------- simulation ---------- */

  function step(dt) {
    now += dt;
    var i;
    for (i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      if ((t.t === TREE && t.g < 1) || t.t === FIELD) t.g = Math.min(1, t.g + dt / (t.t === TREE ? 45 : 25));
    }
    for (i = 0; i < towns.length; i++) {
      var tw = towns[i];
      if (!tw.site && tw.wood + tw.stone >= 3) planSite(tw);
      var pop = 0;
      for (var j = 0; j < agents.length; j++) if (agents[j].town === tw) pop++;
      if (tw.food >= 3 && pop < tw.houses.length * 2 + 1 && agents.length < maxAgents) {
        tw.food -= 3;
        var h = tw.houses[Math.floor(Math.random() * tw.houses.length)];
        spawnAgent(tw, h.x, Math.min(h.y + 1, R - 1));
        burst(h.x, h.y, pal.spark, 6, 6);
      }
    }
    for (i = 0; i < towns.length; i++) {
      var fleet = 0;
      for (var k = 0; k < drones.length; k++) if (drones[k].town === towns[i]) fleet++;
      if (fleet < 1 + Math.floor(towns[i].houses.length / 4) && drones.length < 14) spawnDrone(towns[i]);
    }
    for (i = 0; i < agents.length; i++) updateAgent(agents[i], dt);
    for (i = 0; i < drones.length; i++) updateDrone(drones[i], dt);
    for (i = pops.length - 1; i >= 0; i--) {
      pops[i].y -= 6 * dt;
      if ((pops[i].life -= dt) <= 0) pops.splice(i, 1);
    }
    for (i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      if ((p.life -= dt) <= 0) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.g) p.vy += 40 * dt;
    }
  }

  function updateAgent(a, dt) {
    if (!a.plan.length) chooseJob(a);
    var s = a.plan[0];
    a.moving = false; a.fx = null;
    if (s.k === 'go') {
      var d = a.sp * dt, dx = s.x - a.x, dy = s.y - a.y;
      if (Math.abs(dx) > 1e-3) { a.x += Math.sign(dx) * Math.min(Math.abs(dx), d); a.moving = true; }
      else if (Math.abs(dy) > 1e-3) { a.x = s.x; a.y += Math.sign(dy) * Math.min(Math.abs(dy), d); a.moving = true; }
      else { a.x = s.x; a.y = s.y; a.plan.shift(); }
      var ix = Math.round(a.x), iy = Math.round(a.y);
      if (ix !== a.ix || iy !== a.iy) {
        a.ix = ix; a.iy = iy;
        var t = T(ix, iy);
        if (t && t.t === GRASS && ++t.wear >= 10 && !t.res) t.t = ROAD;
      }
    } else if (s.k === 'work') {
      a.fx = s.fx;
      if (s.fx && Math.random() < dt * 3) {
        var c = s.fx === 'chop' ? pal.trunk : s.fx === 'mine' ? pal.rockDark : s.fx === 'build' ? pal.spark : pal.soil;
        burst(a.x, a.y - (s.fx === 'farm' ? 0 : 1), c, 1);
      }
      if ((s.t -= dt) <= 0) a.plan.shift();
    } else {
      a.plan.shift();
      s.f();
    }
  }

  /* ---------- drawing ---------- */

  function drawHouse(ox, oy, lvl, roof) {
    if (lvl === 1) {
      rect(ox + 1, oy + 4, 6, 4, pal.wall);
      rect(ox + 1, oy + 3, 6, 1, roof); rect(ox + 2, oy + 2, 4, 1, roof); rect(ox + 3, oy + 1, 2, 1, roof);
      rect(ox + 3, oy + 6, 2, 2, pal.door);
    } else if (lvl === 2) {
      rect(ox, oy + 3, 8, 5, pal.wall);
      rect(ox + 6, oy, 1, 2, pal.wallDark);
      rect(ox, oy + 2, 8, 1, roof); rect(ox + 1, oy + 1, 6, 1, roof); rect(ox + 2, oy, 4, 1, roof);
      rect(ox + 1, oy + 4, 2, 2, pal.window); rect(ox + 5, oy + 4, 2, 2, pal.window);
      rect(ox + 3, oy + 5, 2, 3, pal.door);
    } else {
      rect(ox + 1, oy + 1, 6, 7, pal.wall);
      rect(ox, oy, 8, 1, roof);
      rect(ox, oy - 1, 2, 1, roof); rect(ox + 3, oy - 1, 2, 1, roof); rect(ox + 6, oy - 1, 2, 1, roof);
      rect(ox + 2, oy + 2, 1, 2, pal.window); rect(ox + 5, oy + 2, 1, 2, pal.window);
      rect(ox + 2, oy + 5, 1, 1, pal.window); rect(ox + 5, oy + 5, 1, 1, pal.window);
      rect(ox + 3, oy + 5, 2, 3, pal.door);
    }
  }

  function drawTile(t) {
    var ox = t.x * TS, oy = t.y * TS, i;
    switch (t.t) {
      case GRASS:
        if (t.h % 9 === 0) { rect(ox + t.h % 6 + 1, oy + t.h % 5 + 2, 1, 2, pal.tuft); rect(ox + t.h % 6 + 2, oy + t.h % 5 + 3, 1, 1, pal.tuft); }
        if (t.wear >= 3) rect(ox + 2, oy + 3, 3, 2, pal.road);
        break;
      case ROAD: rect(ox, oy, TS, TS, pal.road); break;
      case WATER:
        rect(ox, oy, TS, TS, pal.water);
        rect(ox + Math.floor(now * 2 + t.h % 8) % 7, oy + t.h % 6 + 1, 2, 1, pal.waterHi);
        break;
      case TREE:
        if (t.g < 1) {
          var s = 1 + Math.floor(t.g * 4);
          rect(ox + 4, oy + 8 - s, 1, s, pal.leaf);
          if (s > 2) rect(ox + 3, oy + 8 - s, 3, 1, pal.leaf);
        } else {
          rect(ox + 3, oy + 5, 2, 3, pal.trunk);
          rect(ox + 2, oy, 4, 1, pal.leaf); rect(ox + 1, oy + 1, 6, 3, pal.leaf); rect(ox + 1, oy + 4, 6, 1, pal.leafDark);
        }
        break;
      case ROCK:
        rect(ox + 2, oy + 3, 4, 1, pal.rock); rect(ox + 1, oy + 4, 6, 3, pal.rock); rect(ox + 1, oy + 7, 6, 1, pal.rockDark);
        rect(ox + 3, oy + 5, 1, 1, pal.rockDark);
        break;
      case FIELD:
        rect(ox, oy + 1, TS, 7, pal.soil);
        var h = Math.ceil(t.g * 4);
        for (i = 0; i < 4; i++) rect(ox + 1 + i * 2, oy + 7 - h, 1, h, t.g >= 1 ? pal.ripe : pal.crop);
        break;
      case HOUSE: drawHouse(ox, oy, t.lvl, pal.towns[t.tw]); break;
      case SITE:
        if (t.prev) drawHouse(ox, oy, t.prev, pal.towns[t.tw]);
        var c = pal.towns[t.tw], f = t.prog / t.total, sh = Math.max(1, Math.round(f * 8));
        rect(ox, oy, 2, 1, c); rect(ox + 6, oy, 2, 1, c); rect(ox, oy + 7, 2, 1, c); rect(ox + 6, oy + 7, 2, 1, c);
        rect(ox, oy, 1, 2, c); rect(ox + 7, oy, 1, 2, c); rect(ox, oy + 6, 1, 2, c); rect(ox + 7, oy + 6, 1, 2, c);
        rect(ox + 1, oy + 8 - sh, 1, sh, pal.scaffold); rect(ox + 6, oy + 8 - sh, 1, sh, pal.scaffold);
        for (i = 7; i >= 8 - sh; i -= 3) rect(ox + 1, oy + i, 6, 1, pal.scaffold);
        break;
      case CENTER:
        rect(ox + 2, oy + 5, 5, 3, pal.rock); rect(ox + 3, oy + 6, 3, 1, pal.water);
        rect(ox + 1, oy, 1, 8, pal.trunk);
        var wv = Math.floor(now * 3) % 2;
        rect(ox + 2, oy + wv, 3, 2, pal.towns[t.tw]); rect(ox + 5, oy + 1 - wv, 1, 1, pal.towns[t.tw]);
        break;
    }
  }

  function drawAgent(a) {
    var px = Math.round(a.x * TS) + 2, py = Math.round(a.y * TS) + 1, f = Math.floor((now + a.ph) * 8) % 2;
    var c = pal.towns[a.town.col];
    // robot: antenna, boxy head with town-coloured eye, body, tread
    rect(px + 1, py - 1, 1, 1, Math.floor((now + a.ph) * 2) % 2 ? c : pal.metal);
    rect(px, py, 4, 2, pal.metal);
    rect(px + 2, py + 1, 1, 1, c);
    rect(px, py + 2, 4, 3, c);
    rect(px + 1, py + 3, 2, 1, pal.metal);
    rect(px, py + 5, 4, 2, pal.legs);
    rect(px + (a.moving ? f * 2 : 1), py + 6, 1, 1, pal.metal);
    if (a.carry) {
      var cc = a.carry === 'wood' ? pal.trunk : a.carry === 'stone' ? pal.rock : pal.ripe;
      rect(px, py - 3, 4, 2, cc);
    }
    if (a.fx) {
      var sw = Math.floor((now + a.ph) * 5) % 2;
      rect(px + 4, py + (sw ? 0 : 2), 1, 2, a.fx === 'build' ? pal.rockDark : pal.trunk);
    }
  }

  function dronePos(d) {
    return { x: Math.round(d.x * TS) + 4, y: Math.round(d.y * TS) - 4 + Math.round(Math.sin((now + d.ph) * 3)) };
  }

  function drawDrone(d) {
    var gx = Math.round(d.x * TS) + 2, gy = Math.round(d.y * TS) + 7, p = dronePos(d), c = pal.towns[d.town.col];
    var blink = Math.floor((now + d.ph) * 12) % 2;
    rect(gx, gy, 5, 1, pal.shadow);
    if (d.scan) {
      ctx.globalAlpha = 0.35;
      for (var i = 2; i < gy - p.y; i += 2) rect(p.x - (i >> 2), p.y + i, (i >> 1) | 1, 1, pal.spark);
      ctx.globalAlpha = 1;
    }
    rect(p.x - 3, p.y, 7, 1, pal.legs);
    rect(p.x - 4, p.y - 1, 2, 1, blink ? pal.metal : pal.legs);
    rect(p.x + 3, p.y - 1, 2, 1, blink ? pal.legs : pal.metal);
    rect(p.x - 1, p.y - 1, 3, 2, c);
    rect(p.x, p.y, 1, 1, pal.spark);
    if (d.carry) { rect(p.x, p.y + 1, 1, 1, pal.legs); rect(p.x - 1, p.y + 2, 3, 2, d.carry === 'wood' ? pal.trunk : pal.rock); }
  }

  // Dotted comm link with packets travelling along it.
  function link(x0, y0, x1, y1, c) {
    var dx = x1 - x0, dy = y1 - y0, n = Math.floor(Math.sqrt(dx * dx + dy * dy) / 3), off = Math.floor(now * 8);
    for (var k = 1; k < n; k++) {
      var hot = (k + off) % 6 === 0;
      ctx.globalAlpha = hot ? 0.8 : 0.25;
      rect(Math.round(x0 + dx * k / n), Math.round(y0 + dy * k / n), 1, 1, hot ? pal.spark : c);
    }
    ctx.globalAlpha = 1;
  }

  function drawLinks() {
    for (var i = 0; i < drones.length; i++) {
      var d = drones[i], p = dronePos(d), c = pal.towns[d.town.col], n = 0, j;
      for (j = i + 1; j < drones.length; j++) {
        var e = drones[j], q = dronePos(e);
        if (Math.abs(d.x - e.x) + Math.abs(d.y - e.y) < 9) link(p.x, p.y, q.x, q.y, c);
      }
      for (j = 0; j < agents.length && n < 3; j++) {
        var a = agents[j];
        if (a.town === d.town && Math.abs(d.x - a.x) + Math.abs(d.y - a.y) < 4) {
          link(p.x, p.y, Math.round(a.x * TS) + 3, Math.round(a.y * TS), c); n++;
        }
      }
    }
  }

  function drawReward(r) {
    ctx.globalAlpha = Math.min(1, r.life * 2);
    var x = Math.round(r.x), y = Math.round(r.y), c = pal.towns[r.c];
    rect(x, y + 2, 3, 1, c); rect(x + 1, y + 1, 1, 3, c);
    rect(x + 5, y, 1, 5, c); rect(x + 4, y + 1, 1, 1, c);
    ctx.globalAlpha = 1;
  }

  function render() {
    var dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(P * dpr, 0, 0, P * dpr, 0, 0);
    var i;
    for (i = 0; i < tiles.length; i++) drawTile(tiles[i]);
    for (i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      if (t.t === HOUSE && t.lvl >= 2 && Math.random() < 0.02) {
        parts.push({ x: t.x * TS + 6.5, y: t.y * TS - 1, vx: rnd(-1, 1), vy: -4, life: 2, max: 2, c: pal.smoke });
      }
    }
    agents.sort(function (p, q) { return p.y - q.y; });
    for (i = 0; i < agents.length; i++) drawAgent(agents[i]);
    drawLinks();
    for (i = 0; i < drones.length; i++) drawDrone(drones[i]);
    for (i = 0; i < pops.length; i++) drawReward(pops[i]);
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      rect(Math.round(p.x), Math.round(p.y), 1, 1, p.c);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- setup ---------- */

  function currentTheme() {
    try { var s = localStorage.getItem('theme'); if (s) return s; } catch (e) { /* storage unavailable */ }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyTheme() {
    pal = PAL[currentTheme() === 'dark' ? 'dark' : 'light'];
    if (reduced) render();
  }

  function resize() {
    var w = window.innerWidth, h = window.innerHeight, dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    // Mobile URL bars change height constantly; only rebuild the world on real layout changes.
    if (w !== W || Math.abs(h - H) > 120) {
      W = w; H = h;
      gen();
      for (var i = 0; i < (reduced ? 1800 : 900); i++) step(0.1); // start with an established village
      parts = []; pops = [];
    }
    if (reduced) render();
  }

  var last = 0;
  function frame(ts) {
    step(last ? Math.min(0.05, (ts - last) / 1000) : 0.016);
    last = ts;
    render();
    requestAnimationFrame(frame);
  }

  pal = PAL[currentTheme() === 'dark' ? 'dark' : 'light'];
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  window.addEventListener('resize', resize);
  resize();
  if (!reduced) requestAnimationFrame(frame);
})();
