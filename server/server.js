const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const root = path.join(__dirname, "..");
app.use(express.static(path.join(root, "client")));
app.use("/vendor", express.static(path.join(root, "node_modules/three")));
app.use("/assets", express.static(path.join(root, "assets")));

const cfg = {
  arena: 17,
  lava: 14.5,
  gravity: 28,
  moveSpeed: 4.5,
  dashSpeed: 16,
  fireCast: 370,
  swordHitDelay: 557, // Frame 34 of the 30fps sword clip at the current 1.3225x playback speed.
  fireSocketRight: 0,
  fireSocketForward: -1.3,
  fireSocketHeight: 0,
  jumpSpeed: 10.3,
  jumpWindup: 367, // About half of the 1.93s jump clip, so takeoff lands near the animation midpoint.
  swordCd: 500,
  fireCd: 3000,
  dashCd: 1200,
  botDelay: 5000,
  reset: 2500
};
const players = {};
const scores = {};
let projectiles = [];
let effects = [];
let nextProjectile = 1;
let nextEffect = 1;
let nextName = 1;
let nextJoin = 1;
let soloSince = 0;
let winner = null;
let resetAt = 0;
let fighterSig = "";

const humans = () => Object.values(players).filter(p => !p.bot).sort((a, b) => a.order - b.order);
const fighters = () => Object.values(players).filter(p => !p.spectator);
const alive = () => fighters().filter(p => p.hp > 0);
const spawn = i => [{ x: -3, z: 0, yaw: Math.PI / 2 }, { x: 3, z: 0, yaw: -Math.PI / 2 }][i % 2];
const cleanName = name => (String(name || "").replace(/[^\w -]/g, "").trim().slice(0, 12) || `P${nextName++}`);
const cd = (last, span, now) => Math.max(0, Math.min(1, (last + span - now) / span));

function makePlayer(id, bot, rawName) {
  const name = bot ? "BOT" : cleanName(rawName);
  scores[name] ??= 0;
  return {
    id, bot, name, order: bot ? 9999 : nextJoin++, spectator: false,
    x: 0, y: 1, z: 0, yaw: 0, vy: 0, kx: 0, kz: 0, dx: 0, dz: 0,
    hp: 100, swing: 0, dash: 0, ifr: 0, input: {}, lastAttack: 0, lastFire: 0, lastDash: 0, lastHazard: 0, pendingSwordAt: 0, pendingFireAt: 0, pendingJumpAt: 0
  };
}

function resetRound() {
  winner = null;
  resetAt = 0;
  projectiles = [];
  effects = [];
  fighters().forEach((p, i) => Object.assign(p, spawn(i), {
    y: 1, vy: 0, kx: 0, kz: 0, dx: 0, dz: 0, hp: 100, swing: 0, dash: 0, ifr: 0, input: {},
    lastAttack: 0, lastFire: 0, lastDash: 0, lastHazard: 0, pendingSwordAt: 0, pendingFireAt: 0, pendingJumpAt: 0
  }));
}

function assignRoles(now) {
  const list = humans();
  list.forEach((p, i) => p.spectator = i > 1);
  if (list.length === 1) {
    soloSince ||= now;
    if (!players.bot && now - soloSince > cfg.botDelay) players.bot = makePlayer("bot", true);
  } else {
    soloSince = 0;
    if (players.bot) delete players.bot;
  }
  if (players.bot) players.bot.spectator = false;
  const sig = fighters().map(p => p.id).sort().join(",");
  if (sig !== fighterSig) {
    fighterSig = sig;
    resetRound();
  }
}

function clampArena(p) {
  const d = Math.hypot(p.x, p.z);
  if (d > cfg.arena) {
    p.x = p.x / d * cfg.arena;
    p.z = p.z / d * cfg.arena;
  }
}

function impulse(p, dx, dz, power) {
  const d = Math.hypot(dx, dz) || 1;
  p.kx += dx / d * power;
  p.kz += dz / d * power;
}

function award(p) {
  if (!p || winner) return;
  winner = p.id;
  resetAt = Date.now() + cfg.reset;
  scores[p.name] = (scores[p.name] || 0) + 1;
}

function hurt(target, amount, owner) {
  if (!target || target.hp <= 0 || target.ifr > 0 || winner) return false;
  target.hp = Math.max(0, target.hp - amount);
  if (!target.hp && owner) award(owner);
  return true;
}

function wish(p) {
  let { mx = 0, mz = 0, yaw = p.yaw } = p.input;
  const len = Math.hypot(mx, mz);
  if (len > 1) [mx, mz] = [mx / len, mz / len];
  return { yaw, wx: Math.cos(yaw) * mx + Math.sin(yaw) * mz, wz: -Math.sin(yaw) * mx + Math.cos(yaw) * mz };
}

function actionLocked(p, now) {
  const startingSword = !!p.input.attack && now - p.lastAttack >= cfg.swordCd;
  const startingFire = !!p.input.fire && !p.pendingFireAt && now - p.lastFire >= cfg.fireCd;
  return startingSword || startingFire || p.swing > 0 || !!p.pendingSwordAt || !!p.pendingFireAt;
}

function move(p, dt, now) {
  if (p.spectator || p.hp <= 0) return;
  const dir = wish(p);
  const locked = actionLocked(p, now);
  p.yaw = dir.yaw;
  if (!locked && p.input.jump && p.y <= 1.001 && !p.pendingJumpAt) p.pendingJumpAt = now + cfg.jumpWindup;
  if (!locked && p.input.dash && now - p.lastDash >= cfg.dashCd) {
    p.lastDash = now;
    p.dash = 0.16;
    p.ifr = Math.max(p.ifr, 0.26);
    const len = Math.hypot(dir.wx, dir.wz);
    [p.dx, p.dz] = len > 0.12 ? [dir.wx / len, dir.wz / len] : [-Math.sin(p.yaw), -Math.cos(p.yaw)];
  }
  if (p.pendingJumpAt && now >= p.pendingJumpAt) {
    p.pendingJumpAt = 0;
    p.vy = cfg.jumpSpeed;
  }
  const speed = p.dash > 0 ? cfg.dashSpeed : cfg.moveSpeed;
  const moveX = locked || p.pendingJumpAt ? 0 : p.dash > 0 ? p.dx : dir.wx;
  const moveZ = locked || p.pendingJumpAt ? 0 : p.dash > 0 ? p.dz : dir.wz;
  p.x += (moveX * speed + p.kx) * dt;
  p.z += (moveZ * speed + p.kz) * dt;
  p.kx *= 0.82;
  p.kz *= 0.82;
  p.vy -= cfg.gravity * dt;
  p.y += p.vy * dt;
  if (p.y < 1) [p.y, p.vy] = [1, 0];
  p.ifr = Math.max(0, p.ifr - dt);
  p.dash = Math.max(0, p.dash - dt);
  p.swing = Math.max(0, p.swing - dt * 4.5);
  clampArena(p);
}

function sword(p, now) {
  if (p.spectator || p.hp <= 0 || p.pendingSwordAt || !p.input.attack || now - p.lastAttack < cfg.swordCd) return;
  p.lastAttack = now;
  p.swing = 1;
  p.pendingSwordAt = now + cfg.swordHitDelay;
}

function releaseSwordHits(now) {
  for (const p of fighters()) {
    if (!p.pendingSwordAt) continue;
    if (p.hp <= 0 || p.spectator || winner) {
      p.pendingSwordAt = 0;
      continue;
    }
    if (now < p.pendingSwordAt) continue;
    p.pendingSwordAt = 0;
    const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    let best = null, dist = 99;
    for (const q of fighters()) if (q.id !== p.id && q.hp > 0) {
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz), dot = (dx * f.x + dz * f.z) / Math.max(d, 0.01);
      if (d < 2.5 && dot > 0.1 && d < dist) [best, dist] = [q, d];
    }
    if (best && hurt(best, 20, p)) {
      impulse(best, best.x - p.x, best.z - p.z, 4);
    }
  }
}

function spawnFireball(p) {
  const forwardX = Math.sin(p.yaw);
  const forwardZ = Math.cos(p.yaw);
  const rightX = Math.cos(p.yaw);
  const rightZ = -Math.sin(p.yaw);
  const originX = p.x + rightX * cfg.fireSocketRight + forwardX * cfg.fireSocketForward;
  const originY = p.y + cfg.fireSocketHeight;
  const originZ = p.z + rightZ * cfg.fireSocketRight + forwardZ * cfg.fireSocketForward;
  const speed = 12;
  projectiles.push({
    id: nextProjectile++, owner: p.id, life: 2.4,
    x: originX,
    y: originY,
    z: originZ,
    vx: forwardX * speed,
    vy: 0,
    vz: forwardZ * speed
  });
}

function fireball(p, now) {
  if (p.spectator || p.hp <= 0 || p.pendingFireAt || !p.input.fire || now - p.lastFire < cfg.fireCd) return;
  p.lastFire = now;
  p.pendingFireAt = now + cfg.fireCast;
}

function releaseFireballs(now) {
  for (const p of fighters()) {
    if (!p.pendingFireAt) continue;
    if (p.hp <= 0 || p.spectator || winner) {
      p.pendingFireAt = 0;
      continue;
    }
    if (now < p.pendingFireAt) continue;
    spawnFireball(p);
    p.pendingFireAt = 0;
  }
}

function stepProjectiles(dt) {
  projectiles = projectiles.filter(s => {
    s.life -= dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
    if (s.life <= 0 || s.y < 0.2 || s.y > 20 || Math.hypot(s.x, s.z) > cfg.arena + 0.6) return false;
    for (const p of fighters()) if (p.id !== s.owner && p.hp > 0 && Math.hypot(p.x - s.x, p.y + 0.2 - s.y, p.z - s.z) < 0.78) {
      if (hurt(p, 15, players[s.owner])) {
        impulse(p, p.x - s.x, p.z - s.z, 8);
      }
      effects.push({ id: nextEffect++, x: s.x, y: s.y, z: s.z });
      return false;
    }
    return true;
  });
}

function hazards(now) {
  for (const p of fighters()) if (p.hp > 0 && Math.hypot(p.x, p.z) > cfg.lava) {
    impulse(p, -p.x, -p.z, 1.2);
    if (now - p.lastHazard > 450) {
      p.lastHazard = now;
      p.vy = Math.max(p.vy, 2.2);
      if (hurt(p, 6, null)) effects.push({ id: nextEffect++, x: p.x, y: 0.45, z: p.z });
    }
  }
}

function botBrain(now) {
  const bot = players.bot;
  const target = fighters().find(p => !p.bot);
  if (!bot || !target || winner) return;
  const dx = target.x - bot.x, dz = target.z - bot.z, d = Math.hypot(dx, dz);
  bot.input = {
    yaw: Math.atan2(dx, dz),
    mz: d > 2.4 ? 1 : d < 1.7 ? -0.3 : 0,
    mx: d < 2.6 ? Math.sin(now * 0.006) : 0,
    jump: false,
    attack: d < 2.45,
    fire: d > 3.5 && d < 6.5,
    dash: d < 1.2
  };
}

function serialize(self, now) {
  return {
    winner,
    online: humans().length,
    botEta: humans().length === 1 && !players.bot ? Math.max(0, cfg.botDelay - (now - soloSince)) : 0,
    me: self ? { id: self.id, name: self.name, role: self.spectator ? "spectator" : "fighter", wins: scores[self.name] || 0 } : null,
    players: fighters().map(p => ({
      id: p.id, name: p.name, bot: p.bot, x: p.x, y: p.y, z: p.z, yaw: p.yaw, hp: p.hp, swing: p.swing,
      swordCd: cd(p.lastAttack, cfg.swordCd, now), fireCd: cd(p.lastFire, cfg.fireCd, now), dashCd: cd(p.lastDash, cfg.dashCd, now), dashing: p.dash > 0,
      jumping: !!p.pendingJumpAt || p.y > 1.001
    })),
    projectiles: projectiles.map(({ id, owner, x, y, z }) => ({ id, owner, x, y, z })),
    effects,
    scoreboard: Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, wins]) => ({ name, wins }))
  };
}

function emitState(now) {
  for (const socket of io.sockets.sockets.values()) socket.emit("state", serialize(players[socket.id], now));
  effects = [];
}

io.on("connection", socket => {
  players[socket.id] = makePlayer(socket.id, false, socket.handshake.auth?.name);
  assignRoles(Date.now());
  socket.emit("init", { id: socket.id, name: players[socket.id].name });
  socket.on("input", data => players[socket.id] && (players[socket.id].input = data || {}));
  socket.on("disconnect", () => {
    delete players[socket.id];
    assignRoles(Date.now());
  });
});

setInterval(() => {
  const now = Date.now(), dt = 1 / 30;
  assignRoles(now);
  if (winner) {
    if (now > resetAt) resetRound();
    return emitState(now);
  }
  botBrain(now);
  Object.values(players).forEach(p => move(p, dt, now));
  Object.values(players).forEach(p => { sword(p, now); fireball(p, now); });
  releaseSwordHits(now);
  releaseFireballs(now);
  stepProjectiles(dt);
  hazards(now);
  if (!winner && fighters().length > 1 && alive().length === 1) award(alive()[0]);
  emitState(now);
}, 1000 / 30);

server.listen(3000, () => console.log("http://localhost:3000"));
