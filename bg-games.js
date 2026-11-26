/*
 * Pixel minigame background.
 * Tiny agents cooperate on small tasks in the corners of the page:
 * drones running deliveries, miners hauling ore to a hut, builders
 * raising a brick wall, and two paddles keeping a pong rally alive.
 */
(function () {
  'use strict';

  var canvas = document.getElementById('bg-canvas');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var W = 0, H = 0, CELL = 4, GW = 0, GH = 0;
  var palette = null;
  var games = [];
  var particles = [];
  var dust = [];

  /* ---------- theme ---------- */

  function currentTheme() {
    try {
      var saved = localStorage.getItem('theme');
      if (saved) return saved;
    } catch (e) { /* storage unavailable */ }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  var PALETTES = {
    light: {
      dust: '#cfcfcf', score: '#ababab',
      ground: '#e8e8e8', tuft: '#d2d2d2',
      drone: '#2f5fd6', rotor: '#b9cbf2', rotorHot: '#2f5fd6', eye: '#ffffff',
      crate: '#c98a3d', pad: '#d6d6d6', padHot: '#2f5fd6',
      hangar: '#b9c6e8', hangarDoor: '#8fa3d4',
      worker: '#c94f4f', helmet: '#8f3a3a',
      ore: '#f0b429', rock: '#9aa0aa', rockDark: '#6f7480',
      hut: '#b9b9b9', hutRoof: '#a3a3a3', hutDoor: '#8f8f8f',
      brick: '#c96f4a', post: '#dcdcdc', flag: '#2f5fd6',
      carrier: '#3f8f5f', carrierHelmet: '#2c6b46',
      paddle: '#2f5fd6', ball: '#e0533d', line: '#e2e2e2',
      spark: '#f0b429', plus: '#3f8f5f'
    },
    dark: {
      dust: '#2c2c36', score: '#5c5c6e',
      ground: '#1d1d25', tuft: '#2a2a34',
      drone: '#7ea2ff', rotor: '#33477e', rotorHot: '#7ea2ff', eye: '#14141a',
      crate: '#d29a4b', pad: '#2e2e3a', padHot: '#7ea2ff',
      hangar: '#39415e', hangarDoor: '#262c42',
      worker: '#ff8a75', helmet: '#c05a4a',
      ore: '#ffd166', rock: '#5d6470', rockDark: '#3f4450',
      hut: '#4a4a58', hutRoof: '#5c5c6e', hutDoor: '#33333f',
      brick: '#e08a63', post: '#3a3a48', flag: '#7ea2ff',
      carrier: '#5fbf8f', carrierHelmet: '#3f8f66',
      paddle: '#7ea2ff', ball: '#ff7a5c', line: '#262630',
      spark: '#ffd166', plus: '#5fbf8f'
    }
  };

  /* ---------- helpers ---------- */

  function rand(a, b) { return a + Math.random() * (b - a); }
  function irand(a, b) { return Math.floor(rand(a, b + 1)); }
  function choice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.round(x * CELL), Math.round(y * CELL),
      Math.max(1, Math.round(w * CELL)), Math.max(1, Math.round(h * CELL))
    );
  }

  var FONT = {
    '0': ['111', '101', '101', '101', '111'],
    '1': ['010', '110', '010', '010', '111'],
    '2': ['111', '001', '111', '100', '111'],
    '3': ['111', '001', '111', '001', '111'],
    '4': ['101', '101', '111', '001', '001'],
    '5': ['111', '100', '111', '001', '111'],
    '6': ['111', '100', '111', '101', '111'],
    '7': ['111', '001', '010', '010', '010'],
    '8': ['111', '101', '111', '101', '111'],
    '9': ['111', '101', '111', '001', '111']
  };

  function drawNum(n, x, y, color) {
    var s = String(n);
    ctx.fillStyle = color;
    for (var i = 0; i < s.length; i++) {
      var glyph = FONT[s.charAt(i)];
      if (!glyph) continue;
      var ox = Math.round(x) + i * 4;
      var oy = Math.round(y);
      for (var r = 0; r < 5; r++) {
        var row = glyph[r];
        for (var c = 0; c < 3; c++) {
          if (row.charAt(c) === '1') {
            ctx.fillRect((ox + c) * CELL, (oy + r) * CELL, CELL, CELL);
          }
        }
      }
    }
  }

  function spawn(x, y, vx, vy, life, color, grav) {
    particles.push({ x: x, y: y, vx: vx, vy: vy, life: life, maxLife: life, color: color, grav: !!grav });
  }

  function moveToward(e, tx, speed, dt) {
    var dx = tx - e.x;
    var d = Math.abs(dx);
    var step = speed * dt;
    if (d <= step) { e.x = tx; return true; }
    e.x += (dx / d) * step;
    return false;
  }

  /* ---------- game: delivery drones ---------- */

  function makeDrones(z) {
    var g = {
      x: z.x, y: z.y, w: z.w, h: z.h, t: 0, deliveries: 0,
      base: { x: z.x + 2, y: z.y + z.h - 4 },
      drops: [
        { x: z.x + z.w - 6, y: z.y + 2 },
        { x: z.x + z.w - 6, y: z.y + Math.floor(z.h / 2) - 1 },
        { x: z.x + z.w - 11, y: z.y + z.h - 4 }
      ],
      drones: []
    };

    function pickDrop(d) {
      var p = choice(g.drops);
      d.tx = p.x + 1;
      d.ty = p.y - 3;
    }

    for (var i = 0; i < 3; i++) {
      var d = {
        x: g.base.x + 1 + i, y: g.base.y - 3 - i,
        tx: 0, ty: 0, state: 'toDrop', timer: 0, crate: true,
        speed: rand(5.5, 7.5), bob: rand(0, 6.28)
      };
      pickDrop(d);
      g.drones.push(d);
    }

    return {
      update: function (dt) {
        g.t += dt;
        for (var i = 0; i < g.drones.length; i++) {
          var d = g.drones[i];
          d.bob += dt * 5;
          if (d.state === 'deliver' || d.state === 'load') {
            d.timer -= dt;
            if (d.timer > 0) continue;
            if (d.state === 'deliver') {
              d.crate = false;
              g.deliveries++;
              var dp = null;
              for (var k = 0; k < g.drops.length; k++) {
                if (Math.abs(g.drops[k].x + 1 - d.tx) < 0.5 && Math.abs(g.drops[k].y - 3 - d.ty) < 0.5) dp = g.drops[k];
              }
              if (dp) spawn(dp.x + 2, dp.y - 1, rand(-0.4, 0.4), -2, 0.8, palette.plus, false);
              d.state = 'toBase';
              d.tx = g.base.x + 2;
              d.ty = g.base.y - 3;
            } else {
              d.crate = true;
              pickDrop(d);
              d.state = 'toDrop';
            }
            continue;
          }
          var dx = d.tx - d.x, dy = d.ty - d.y;
          var dist = Math.sqrt(dx * dx + dy * dy);
          var step = d.speed * dt;
          if (dist <= step) {
            d.x = d.tx; d.y = d.ty;
            if (d.state === 'toDrop') { d.state = 'deliver'; d.timer = 0.6; }
            else { d.state = 'load'; d.timer = 0.5; }
          } else {
            d.x += (dx / dist) * step;
            d.y += (dy / dist) * step;
          }
        }
      },
      draw: function () {
        var p = palette;
        rect(g.x, g.y, 2, 2, p.crate);
        drawNum(g.deliveries, g.x + 3, g.y, p.score);

        rect(g.base.x - 1, g.base.y - 3, 6, 1, p.hangar);
        rect(g.base.x - 1, g.base.y - 2, 1, 2, p.hangar);
        rect(g.base.x + 4, g.base.y - 2, 1, 2, p.hangar);
        rect(g.base.x + 1, g.base.y - 1, 2, 1, p.hangarDoor);
        rect(g.base.x - 1, g.base.y, 6, 1, p.pad);

        for (var i = 0; i < g.drops.length; i++) {
          var dp = g.drops[i];
          rect(dp.x, dp.y, 4, 1, p.pad);
          if (Math.floor(g.t * 2 + i) % 2 === 0) rect(dp.x + 1, dp.y - 1, 2, 1, p.padHot);
        }

        for (i = 0; i < g.drones.length; i++) {
          var d = g.drones[i];
          var dx = Math.round(d.x);
          var dy = Math.round(d.y + Math.sin(d.bob) * 0.4);
          var frame = Math.floor(g.t * 12 + d.bob) % 5;
          rect(dx - 2, dy - 2, 5, 1, p.rotor);
          rect(dx - 2 + frame, dy - 2, 1, 1, p.rotorHot);
          rect(dx - 1, dy, 3, 2, p.drone);
          rect(dx + 1, dy, 1, 1, p.eye);
          if (d.crate) rect(dx - 1, dy + 2, 2, 2, p.crate);
        }
      }
    };
  }

  /* ---------- game: ore miners ---------- */

  function makeMiners(z) {
    var g = {
      x: z.x, y: z.y, w: z.w, h: z.h, t: 0, total: 0, pile: [],
      gy: z.y + z.h - 2,
      base: { x: z.x + 1 },
      rock: { x: z.x + z.w - 7, hp: 8, max: 8 },
      workers: [],
      tufts: []
    };
    for (var i = 0; i < 3; i++) {
      g.workers.push({ x: z.x + 3 + i * 2, state: 'toRock', ore: false, timer: 0, phase: rand(0, 6), speed: rand(3, 4.5) });
    }
    for (i = 0; i < z.w - 2; i++) {
      if (Math.random() < 0.12) g.tufts.push(z.x + 1 + i);
    }

    var CRACKS = [[1, 1], [2, 1], [0, 2], [3, 2], [1, 2], [2, 2], [0, 1], [3, 1]];

    function respawnRock() {
      g.rock.x = z.x + Math.floor(z.w * 0.45) + irand(0, Math.max(0, z.w - 14 - Math.floor(z.w * 0.45)));
      g.rock.hp = g.rock.max;
      for (var i = 0; i < 8; i++) {
        spawn(g.rock.x + rand(0, 4), g.gy - rand(0, 3), rand(-2, 2), rand(-3, -1), 0.5, palette.rockDark, true);
      }
    }

    return {
      update: function (dt) {
        g.t += dt;
        for (var i = 0; i < g.workers.length; i++) {
          var w = g.workers[i];
          w.phase += dt * 8;
          if (w.state === 'mine') {
            w.timer -= dt;
            if (Math.random() < dt * 12) {
              spawn(g.rock.x + rand(0, 4), g.gy - rand(1, 3), rand(-2, 2), rand(-4, -1), 0.4, palette.spark, true);
            }
            if (w.timer <= 0) {
              g.rock.hp--;
              w.timer = 0.35;
              if (g.rock.hp <= 0) {
                respawnRock();
                w.ore = true;
                w.state = 'toBase';
              }
            }
          } else if (w.state === 'deposit') {
            w.timer -= dt;
            if (w.timer <= 0) {
              w.ore = false;
              g.total++;
              g.pile.push(1);
              if (g.pile.length > 9) g.pile.shift();
              spawn(g.base.x + 6, g.gy - 2, rand(-0.5, 0.5), -2, 0.7, palette.plus, false);
              w.state = 'toRock';
            }
          } else if (w.state === 'toRock') {
            if (moveToward(w, g.rock.x - 3, w.speed, dt)) {
              w.state = 'mine';
              w.timer = rand(0.3, 0.6);
            }
          } else if (w.state === 'toBase') {
            if (moveToward(w, g.base.x + 6, w.speed, dt)) {
              w.state = 'deposit';
              w.timer = 0.3;
            }
          }
        }
      },
      draw: function () {
        var p = palette;
        var gy = g.gy;
        rect(g.x, g.y + 1, 2, 1, p.ore);
        drawNum(g.total, g.x + 3, g.y, p.score);

        rect(g.x, gy, g.w, 2, p.ground);
        for (var i = 0; i < g.tufts.length; i++) rect(g.tufts[i], gy - 1, 1, 1, p.tuft);

        rect(g.base.x, gy - 3, 5, 1, p.hutRoof);
        rect(g.base.x, gy - 2, 1, 2, p.hut);
        rect(g.base.x + 4, gy - 2, 1, 2, p.hut);
        rect(g.base.x + 2, gy - 1, 1, 1, p.hutDoor);

        for (i = 0; i < g.pile.length; i++) {
          rect(g.base.x + 6 + (i % 3), gy - 1 - Math.floor(i / 3), 1, 1, p.ore);
        }

        var r = g.rock;
        rect(r.x, gy - 3, 4, 3, p.rock);
        var cracks = r.max - r.hp;
        for (i = 0; i < cracks && i < CRACKS.length; i++) {
          rect(r.x + CRACKS[i][0], gy - 3 + CRACKS[i][1], 1, 1, p.rockDark);
        }

        for (i = 0; i < g.workers.length; i++) {
          var w = g.workers[i];
          var wx = Math.round(w.x);
          if (w.ore) rect(wx, gy - 4, 2, 1, p.ore);
          rect(wx, gy - 3, 2, 1, p.helmet);
          rect(wx, gy - 2, 2, 2, p.worker);
        }
      }
    };
  }

  /* ---------- game: brick builders ---------- */

  function makeBuilders(z) {
    var cols = 5, rows = 7;
    var g = {
      x: z.x, y: z.y, w: z.w, h: z.h, t: 0,
      gy: z.y + z.h - 2,
      cols: cols, rows: rows,
      site: { x: z.x + z.w - 2 - cols * 2 },
      pile: { x: z.x + 2, left: 8 },
      placed: 0, bricks: [], flagT: 0,
      agents: []
    };
    for (var i = 0; i < 2; i++) {
      g.agents.push({ x: g.pile.x + i, state: 'toPile', carrying: false, timer: 0, phase: rand(0, 6), speed: rand(3.5, 5) });
    }

    function slotPos() {
      var col = Math.floor(g.placed / rows);
      var row = g.placed % rows;
      return { x: g.site.x + col * 2, y: g.gy - 1 - row };
    }

    return {
      update: function (dt) {
        g.t += dt;
        if (g.flagT > 0) {
          g.flagT -= dt;
          if (g.flagT <= 0) {
            for (var i = 0; i < g.bricks.length; i++) {
              spawn(g.bricks[i].x + 1, g.bricks[i].y, rand(-2.5, 2.5), rand(-4, -1), rand(0.4, 0.8), palette.brick, true);
            }
            g.bricks = [];
            g.placed = 0;
          }
          return;
        }
        for (i = 0; i < g.agents.length; i++) {
          var a = g.agents[i];
          a.phase += dt * 8;
          if (a.state === 'pickup' || a.state === 'place') {
            a.timer -= dt;
            if (a.timer > 0) continue;
            if (a.state === 'pickup') {
              g.pile.left--;
              if (g.pile.left < 0) g.pile.left = 8;
              a.carrying = true;
              a.state = 'toSite';
            } else {
              var s = slotPos();
              g.bricks.push({ x: s.x, y: s.y });
              g.placed++;
              a.carrying = false;
              for (var k = 0; k < 4; k++) {
                spawn(s.x + rand(0, 2), s.y - rand(0, 1), rand(-1.5, 1.5), rand(-3, -1), 0.4, palette.post, true);
              }
              if (g.placed >= cols * rows) {
                g.flagT = 3;
              } else {
                a.state = 'toPile';
              }
            }
          } else if (a.state === 'toPile') {
            if (moveToward(a, g.pile.x + 1, a.speed, dt)) {
              a.state = 'pickup';
              a.timer = 0.3;
            }
          } else if (a.state === 'toSite') {
            var t = slotPos();
            if (moveToward(a, t.x, a.speed, dt)) {
              a.state = 'place';
              a.timer = 0.4;
            }
          }
        }
      },
      draw: function () {
        var p = palette;
        var gy = g.gy;
        rect(g.x, g.y + 1, 2, 1, p.brick);
        drawNum(g.placed, g.x + 3, g.y, p.score);

        rect(g.x, gy, g.w, 2, p.ground);

        for (var i = 0; i < g.pile.left; i++) {
          rect(g.pile.x + (i % 4) * 2, gy - 1 - Math.floor(i / 4), 2, 1, p.brick);
        }

        var sx = g.site.x, top = gy - g.rows;
        rect(sx - 1, gy - 1, 1, 1, p.post);
        rect(sx + g.cols * 2, gy - 1, 1, 1, p.post);
        rect(sx - 1, top, 1, 1, p.post);
        rect(sx + g.cols * 2, top, 1, 1, p.post);
        rect(sx - 1, gy, g.cols * 2 + 2, 1, p.post);

        for (i = 0; i < g.bricks.length; i++) {
          rect(g.bricks[i].x, g.bricks[i].y, 2, 1, p.brick);
        }

        if (g.flagT > 0) {
          var cx = sx + Math.floor(g.cols / 2) * 2;
          rect(cx, top - 2, 1, 2, p.post);
          var fw = 1 + (Math.floor(g.t * 6) % 2);
          rect(cx + 1, top - 2, fw, 1, p.flag);
        }

        for (i = 0; i < g.agents.length; i++) {
          var a = g.agents[i];
          var ax = Math.round(a.x);
          if (a.carrying) rect(ax, gy - 4, 2, 1, p.brick);
          rect(ax, gy - 3, 2, 1, p.carrierHelmet);
          rect(ax, gy - 2, 2, 2, p.carrier);
        }
      }
    };
  }

  /* ---------- game: pong rally ---------- */

  function makePong(z) {
    var g = {
      x: z.x, y: z.y, w: z.w, h: z.h, t: 0,
      rally: 0, best: 0, serve: 1.2,
      left: { x: z.x + 1, y: z.y + (z.h >> 1) },
      right: { x: z.x + z.w - 2, y: z.y + (z.h >> 1) },
      ball: { x: z.x + (z.w >> 1), y: z.y + (z.h >> 1), vx: 0, vy: 0, speed: 9 },
      errT: 0, errL: 0, errR: 0, trailT: 0
    };

    function serveBall() {
      var dir = Math.random() < 0.5 ? -1 : 1;
      var a = rand(-0.6, 0.6);
      g.ball.x = g.x + (g.w >> 1);
      g.ball.y = g.y + (g.h >> 1);
      g.ball.speed = 9;
      g.ball.vx = dir * g.ball.speed * Math.cos(a);
      g.ball.vy = g.ball.speed * Math.sin(a);
    }

    return {
      update: function (dt) {
        g.t += dt;
        var b = g.ball;
        if (g.serve > 0) {
          g.serve -= dt;
          if (g.serve <= 0) serveBall();
        } else {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.y < g.y + 1) { b.y = g.y + 1; b.vy = Math.abs(b.vy); }
          if (b.y > g.y + g.h - 2) { b.y = g.y + g.h - 2; b.vy = -Math.abs(b.vy); }

          if (b.vx < 0 && b.x <= g.left.x + 1 && Math.abs(b.y - g.left.y) <= 2.5) {
            b.x = g.left.x + 1;
            b.speed = Math.min(20, b.speed + 0.6);
            var off = clamp((b.y - g.left.y) / 2.5, -1, 1);
            var a = off * 1.0;
            b.vx = b.speed * Math.cos(a);
            b.vy = b.speed * Math.sin(a);
            g.rally++;
            if (g.rally > g.best) g.best = g.rally;
            spawn(b.x, b.y, -1, rand(-1, 1), 0.3, palette.spark, false);
          } else if (b.vx > 0 && b.x >= g.right.x && Math.abs(b.y - g.right.y) <= 2.5) {
            b.x = g.right.x;
            b.speed = Math.min(20, b.speed + 0.6);
            var off2 = clamp((b.y - g.right.y) / 2.5, -1, 1);
            var a2 = off2 * 1.0;
            b.vx = -b.speed * Math.cos(a2);
            b.vy = b.speed * Math.sin(a2);
            g.rally++;
            if (g.rally > g.best) g.best = g.rally;
            spawn(b.x, b.y, 1, rand(-1, 1), 0.3, palette.spark, false);
          } else if (b.x < g.x + 1 || b.x > g.x + g.w - 2) {
            g.rally = 0;
            g.serve = 0.9;
          }

          g.trailT -= dt;
          if (g.trailT <= 0) {
            g.trailT = 0.05;
            spawn(b.x, b.y, 0, 0, 0.25, palette.ball, false);
          }
        }

        g.errT -= dt;
        if (g.errT <= 0) {
          g.errT = 0.25;
          g.errL = rand(-3.5, 3.5);
          g.errR = rand(-3.5, 3.5);
        }
        var midY = g.y + (g.h >> 1);
        var dl = (b.vx < 0 && g.serve <= 0 ? b.y + g.errL : midY) - g.left.y;
        g.left.y += clamp(dl, -13 * dt, 13 * dt);
        var dr = (b.vx > 0 && g.serve <= 0 ? b.y + g.errR : midY) - g.right.y;
        g.right.y += clamp(dr, -13 * dt, 13 * dt);
        g.left.y = clamp(g.left.y, g.y + 3, g.y + g.h - 3);
        g.right.y = clamp(g.right.y, g.y + 3, g.y + g.h - 3);
      },
      draw: function () {
        var p = palette;
        rect(g.x, g.y, g.w, 1, p.line);
        rect(g.x, g.y + g.h - 1, g.w, 1, p.line);
        rect(g.x, g.y, 1, g.h, p.line);
        rect(g.x + g.w - 1, g.y, 1, g.h, p.line);
        var mx = g.x + (g.w >> 1);
        for (var yy = g.y + 2; yy < g.y + g.h - 1; yy += 2) rect(mx, yy, 1, 1, p.line);

        drawNum(g.rally, g.x + 2, g.y + 1, p.score);
        var bs = String(g.best);
        drawNum(g.best, g.x + g.w - 2 - bs.length * 4 + 1, g.y + 1, p.score);

        rect(g.left.x, g.left.y - 2, 1, 5, p.paddle);
        rect(g.right.x, g.right.y - 2, 1, 5, p.paddle);
        if (g.serve <= 0) rect(g.ball.x, g.ball.y, 1, 1, p.ball);
      }
    };
  }

  /* ---------- layout & loop ---------- */

  function layout() {
    var m = 2;
    var availW = GW - m * 2;
    var availH = GH - m * 2;
    var topH = clamp(Math.floor(availH * 0.36), 12, 20);
    var botH = clamp(Math.floor(availH * 0.30), 11, 18);
    if (topH + botH > availH - 1) {
      var s = (availH - 1) / (topH + botH);
      topH = Math.max(10, Math.floor(topH * s));
      botH = Math.max(10, Math.floor(botH * s));
    }
    var half = Math.floor((availW - 2) / 2);
    var lw = Math.min(30, half);
    var rw = Math.min(24, half);

    games = [];
    if (lw >= 20 && topH >= 12) games.push(makeDrones({ x: m, y: m, w: lw, h: topH }));
    if (rw >= 18 && topH >= 12) games.push(makeBuilders({ x: GW - m - rw, y: m, w: rw, h: topH }));
    if (lw >= 20 && botH >= 10) games.push(makeMiners({ x: m, y: GH - m - botH, w: lw, h: botH }));
    if (rw >= 18 && botH >= 10) games.push(makePong({ x: GW - m - rw, y: GH - m - botH, w: rw, h: botH }));
    particles = [];
  }

  function initDust() {
    dust = [];
    var n = clamp(Math.floor((GW * GH) / 120), 20, 60);
    for (var i = 0; i < n; i++) {
      dust.push({ x: rand(0, GW), y: rand(0, GH), vx: rand(-0.5, 0.5), vy: rand(-0.3, 0.1) });
    }
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    CELL = Math.max(3, Math.round(Math.min(W, H) / 150));
    GW = Math.ceil(W / CELL);
    GH = Math.ceil(H / CELL);
    layout();
    initDust();
  }

  function step(dt) {
    for (var i = 0; i < games.length; i++) games[i].update(dt);
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.grav) p.vy += 18 * dt;
    }
    for (i = 0; i < dust.length; i++) {
      var d = dust[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.x < 0) d.x += GW; else if (d.x > GW) d.x -= GW;
      if (d.y < 0) d.y += GH; else if (d.y > GH) d.y -= GH;
    }
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = 0.8;
    for (var i = 0; i < dust.length; i++) rect(dust[i].x, dust[i].y, 1, 1, palette.dust);
    ctx.globalAlpha = 1;
    for (i = 0; i < games.length; i++) games[i].draw();
    for (i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      rect(p.x, p.y, 1, 1, p.color);
    }
    ctx.globalAlpha = 1;
  }

  function applyTheme() {
    palette = currentTheme() === 'dark' ? PALETTES.dark : PALETTES.light;
    if (reducedMotion) {
      for (var i = 0; i < 240; i++) step(1 / 60);
      render();
    }
  }

  var last = 0;
  function frame(ts) {
    var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0.016;
    last = ts;
    step(dt);
    render();
    requestAnimationFrame(frame);
  }

  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(applyTheme).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });
  }
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  window.addEventListener('resize', function () {
    resize();
    if (reducedMotion) {
      for (var i = 0; i < 240; i++) step(1 / 60);
      render();
    }
  });

  resize();
  applyTheme();
  if (reducedMotion) {
    for (var i = 0; i < 240; i++) step(1 / 60);
    render();
  } else {
    requestAnimationFrame(frame);
  }
})();
