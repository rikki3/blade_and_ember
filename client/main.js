import * as THREE from "three";
import { connect } from "./network.js";
import { makePlayer, playerMidpoint, preloadPlayerAssets, syncPlayer } from "./player.js";
import { bloodBurst, makeFireball, pulseFireball, burst, stepBursts } from "./combat.js";

preloadPlayerAssets().catch(() => {});

const ARENA_RADIUS = 17;
const ARENA_INNER_RADIUS = 18;
const ARENA_OUTER_RADIUS = 20;
const LAVA_RING_RADIUS = 16.1;
const LAVA_RING_TUBE = 1.9;
const RIM_RADIUS = 18.3;
const RIM_TUBE = 0.36;
const LOCK_CAMERA_BACK = 4.9;
const LOCK_CAMERA_SIDE = 2.4;
const LOCK_CAMERA_HEIGHT = 2.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1724);
scene.fog = new THREE.Fog(0x0d1724, ARENA_RADIUS * 1.65, ARENA_RADIUS * 4);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(devicePixelRatio);
renderer.shadowMap.enabled = false;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0x8fb7ff, 0x18202e, 0.8));
const sun = new THREE.DirectionalLight(0xfff0d0, 1.6);
sun.position.set(6, 12, 4);
sun.castShadow = false;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);

const arena = new THREE.Mesh(
  new THREE.CylinderGeometry(ARENA_INNER_RADIUS, ARENA_OUTER_RADIUS, 1, 48),
  new THREE.MeshStandardMaterial({ color: 0x293646, roughness: 0.9 })
);
arena.receiveShadow = false;
arena.position.y = -0.5;
scene.add(arena);

const lava = new THREE.Mesh(
  new THREE.TorusGeometry(LAVA_RING_RADIUS, LAVA_RING_TUBE, 14, 72),
  new THREE.MeshStandardMaterial({ color: 0x4c1d0f, emissive: 0xff5c1c, emissiveIntensity: 0.75, roughness: 0.65 })
);
lava.rotation.x = Math.PI / 2;
lava.position.y = -0.42;
scene.add(lava);

const rim = new THREE.Mesh(
  new THREE.TorusGeometry(RIM_RADIUS, RIM_TUBE, 12, 64),
  new THREE.MeshStandardMaterial({ color: 0x95c6ff, emissive: 0x204060, emissiveIntensity: 0.6 })
);
rim.rotation.x = Math.PI / 2;
scene.add(rim);

const ui = {
  join: document.getElementById("join"),
  name: document.getElementById("name"),
  joinBtn: document.getElementById("joinBtn"),
  status: document.getElementById("status"),
  online: document.getElementById("online"),
  score: document.getElementById("scoreLines"),
  tags: document.getElementById("tags"),
  swordCd: document.getElementById("swordCd"),
  fireCd: document.getElementById("fireCd"),
  dashCd: document.getElementById("dashCd"),
  swordText: document.getElementById("swordText"),
  fireText: document.getElementById("fireText"),
  dashText: document.getElementById("dashText"),
  cooldowns: document.getElementById("cooldowns")
};

const world = { id: null, state: null, role: null, players: new Map(), shots: new Map(), tags: new Map(), bursts: [], seenFx: new Set() };
const input = {
  keys: {}, attack: false, fire: false, jump: false, dash: false, lock: false,
  yaw: 0, pitch: 0.35, orbit: 0, specPos: new THREE.Vector3(0, 6, ARENA_RADIUS + 7), prevPad: null
};
let net = null;
const up = new THREE.Vector3(0, 1, 0);
const lockFocus = new THREE.Vector3();
const lockBase = new THREE.Vector3();
const lockSide = new THREE.Vector3();
const lockCam = new THREE.Vector3();
const damageBurstPos = new THREE.Vector3();

ui.name.value = localStorage.getItem("blade-name") || "";
ui.joinBtn.onclick = () => {
  if (net) return;
  const name = ui.name.value.trim() || `P${Math.floor(Math.random() * 999)}`;
  localStorage.setItem("blade-name", name);
  ui.join.style.display = "none";
  net = connect(name, {
    init: data => world.id = data.id,
    state: state => {
      world.state = state;
      if (state.me?.role !== world.role) {
        world.role = state.me?.role || null;
        if (world.role === "spectator") input.specPos.set(0, 6, ARENA_RADIUS + 7);
      }
    }
  });
};
ui.name.addEventListener("keydown", e => e.key === "Enter" && ui.joinBtn.click());

const pointer = () => document.pointerLockElement === renderer.domElement;
renderer.domElement.addEventListener("click", () => renderer.domElement.requestPointerLock());
renderer.domElement.addEventListener("contextmenu", e => e.preventDefault());
addEventListener("mousemove", e => {
  if (!pointer()) return;
  if (world.role === "fighter" && input.lock && enemyState()) return;
  const turn = e.movementX * 0.0025;
  input.yaw -= turn;
  input.pitch = THREE.MathUtils.clamp(input.pitch - e.movementY * 0.002, -0.35, 0.95);
});
addEventListener("mousedown", e => {
  if (e.button === 0) input.attack = true;
  if (e.button === 2) input.fire = true;
});
addEventListener("keydown", e => {
  input.keys[e.code] = true;
  if (e.code === "Space") input.jump = true;
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") input.dash = true;
  if (e.code === "KeyQ" && world.role === "fighter") input.lock = !input.lock;
});
addEventListener("keyup", e => input.keys[e.code] = false);
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

function meState() {
  return world.state?.players.find(p => p.id === world.id);
}

function enemyState() {
  const foe = world.state?.players.find(p => p.id !== world.id);
  if (!foe) input.lock = false;
  return foe || null;
}

function tagFor(id) {
  if (world.tags.has(id)) return world.tags.get(id);
  const el = document.createElement("div");
  el.className = "tag";
  el.innerHTML = '<div class="name"></div><div class="mini"><i></i></div>';
  ui.tags.appendChild(el);
  world.tags.set(id, el);
  return el;
}

function syncState() {
  if (!world.state) return;
  const live = new Set();
  for (const p of world.state.players) {
    live.add(p.id);
    if (!world.players.has(p.id)) {
      const mesh = makePlayer(p.id === world.id ? 0x67b7ff : p.bot ? 0xffd166 : 0xff6b6b);
      world.players.set(p.id, mesh);
      scene.add(mesh);
    }
    world.players.get(p.id).userData.state = p;
    const tag = tagFor(p.id);
    tag.querySelector(".name").textContent = p.name;
    tag.querySelector("i").style.width = `${p.hp}%`;
  }
  for (const [id, mesh] of world.players) if (!live.has(id)) {
    scene.remove(mesh);
    world.players.delete(id);
    world.tags.get(id)?.remove();
    world.tags.delete(id);
  }

  const active = new Set();
  for (const s of world.state.projectiles) {
    active.add(s.id);
    if (!world.shots.has(s.id)) {
      const mesh = makeFireball();
      world.shots.set(s.id, mesh);
      scene.add(mesh);
    }
    world.shots.get(s.id).userData.state = s;
  }
  for (const [id, mesh] of world.shots) if (!active.has(id)) {
    scene.remove(mesh);
    world.shots.delete(id);
  }

  for (const fx of world.state.effects || []) if (!world.seenFx.has(fx.id)) {
    world.seenFx.add(fx.id);
    burst(scene, world.bursts, new THREE.Vector3(fx.x, fx.y, fx.z));
  }
}

function getPad() {
  const p = navigator.getGamepads?.()[0];
  if (!p) {
    input.prevPad = null;
    return null;
  }
  const x = Math.abs(p.axes[2]) > 0.15 ? p.axes[2] : 0;
  const y = Math.abs(p.axes[3]) > 0.15 ? p.axes[3] : 0;
  if (!(world.role === "fighter" && input.lock && enemyState())) {
    input.yaw -= x * 0.05;
    input.pitch = THREE.MathUtils.clamp(input.pitch - y * 0.04, -0.35, 0.95);
  }
  const buttons = p.buttons.map(b => b?.pressed || (b?.value || 0) > 0.2);
  const prev = input.prevPad || [];
  input.prevPad = buttons;
  return {
    mx: Math.abs(p.axes[0]) > 0.12 ? p.axes[0] : 0,
    mz: Math.abs(p.axes[1]) > 0.12 ? -p.axes[1] : 0,
    jump: buttons[0] && !prev[0],
    attack: buttons[7] && !prev[7],
    fire: buttons[6] && !prev[6],
    dash: buttons[1] && !prev[1],
    lock: buttons[3] && !prev[3]
  };
}

function sendInput() {
  if (!net || world.role !== "fighter") return resetPulses();
  const pad = getPad();
  const mx = pad ? -pad.mx : (input.keys.KeyA ? 1 : 0) - (input.keys.KeyD ? 1 : 0);
  const mz = pad ? pad.mz : (input.keys.KeyW ? 1 : 0) - (input.keys.KeyS ? 1 : 0);
  const me = meState();
  const foe = (input.lock || pad?.lock) ? enemyState() : null;
  const yaw = foe && me ? Math.atan2(foe.x - me.x, foe.z - me.z) : input.yaw;
  if (foe) input.yaw = yaw;
  net.send({
    mx, mz, yaw,
    attack: input.attack || pad?.attack,
    fire: input.fire || pad?.fire,
    jump: input.jump || pad?.jump,
    dash: input.dash || pad?.dash
  });
  resetPulses();
}

function resetPulses() {
  input.attack = false;
  input.fire = false;
  input.jump = false;
  input.dash = false;
}

function setCd(bar, text, remaining, total) {
  const ready = 1 - remaining;
  bar.style.setProperty("--ready", ready);
  text.textContent = remaining ? `${(remaining * total).toFixed(1)}s` : "Ready";
}

function updateHud() {
  const fighters = world.state?.players || [];
  const me = world.role === "fighter" ? fighters.find(p => p.id === world.id) : fighters[0];
  const foe = world.role === "fighter" ? fighters.find(p => p.id !== world.id) : fighters[1];
  ui.online.textContent = world.state ? `Online players: ${world.state.online}` : "";
  ui.score.innerHTML = (world.state?.scoreboard || []).map(s => `<div>${s.name} - ${s.wins} wins</div>`).join("");
  ui.cooldowns.style.display = world.role === "fighter" ? "block" : "none";
  setCd(ui.swordCd, ui.swordText, me?.swordCd || 0, 0.7);
  setCd(ui.fireCd, ui.fireText, me?.fireCd || 0, 3);
  setCd(ui.dashCd, ui.dashText, me?.dashCd || 0, 1.2);
  ui.status.className = world.state?.winner ? "win" : "";
  ui.status.textContent = world.state?.winner
    ? world.state.winner === world.id ? "Victory" : world.role === "spectator" ? "Round over" : "Defeat"
    : world.role === "spectator"
      ? "Spectator mode: free camera"
      : !pointer() ? "Click to lock mouse and duel." : input.lock && foe
        ? `Locked on ${foe.name}`
        : foe?.bot ? "Training duel live" : foe
          ? "Live duel in progress"
          : world.state?.botEta ? `Waiting for challenger... bot arrives in ${(world.state.botEta / 1000).toFixed(1)}s` : "Waiting for challenger...";
}

function updateTags() {
  for (const [id, mesh] of world.players) {
    const tag = world.tags.get(id);
    if (!tag) continue;
    const pos = mesh.position.clone().add(new THREE.Vector3(0, 2.6, 0)).project(camera);
    const visible = pos.z < 1 && pos.z > -1;
    tag.style.display = visible ? "block" : "none";
    tag.style.left = `${(pos.x * 0.5 + 0.5) * innerWidth}px`;
    tag.style.top = `${(-pos.y * 0.5 + 0.5) * innerHeight}px`;
    tag.style.opacity = id === enemyState()?.id && input.lock ? "1" : "0.88";
  }
}

function updateSpectator(dt) {
  const flat = new THREE.Vector3(Math.sin(input.yaw), 0, Math.cos(input.yaw));
  const right = new THREE.Vector3().crossVectors(up, flat).normalize();
  const move = new THREE.Vector3();
  move.addScaledVector(flat, (input.keys.KeyW ? 1 : 0) - (input.keys.KeyS ? 1 : 0));
  move.addScaledVector(right, (input.keys.KeyD ? 1 : 0) - (input.keys.KeyA ? 1 : 0));
  move.y += (input.keys.Space ? 1 : 0) - (input.keys.ControlLeft || input.keys.KeyC ? 1 : 0);
  if (move.lengthSq()) move.normalize();
  input.specPos.addScaledVector(move, dt * 9);
  camera.position.lerp(input.specPos, 0.25);
  const look = new THREE.Vector3(Math.sin(input.yaw) * Math.cos(input.pitch), Math.sin(input.pitch), Math.cos(input.yaw) * Math.cos(input.pitch));
  camera.lookAt(camera.position.clone().add(look));
}

function updateFighterCamera() {
  const me = world.players.get(world.id);
  if (!me) return;
  const target = me.position.clone().add(new THREE.Vector3(0, 1.7, 0));
  const foe = enemyState();
  const foeMesh = foe && world.players.get(foe.id);
  if (input.lock && foeMesh) {
    const other = foeMesh.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    lockBase.copy(target).sub(other).setY(0);
    if (lockBase.lengthSq() < 0.01) lockBase.set(0, 0, 1);
    lockBase.normalize();
    lockSide.crossVectors(up, lockBase).normalize();
    lockCam.copy(target).addScaledVector(lockBase, LOCK_CAMERA_BACK).addScaledVector(lockSide, LOCK_CAMERA_SIDE);
    lockCam.y += LOCK_CAMERA_HEIGHT;
    camera.position.lerp(lockCam, 0.14);
    lockFocus.copy(target).lerp(other, 0.54).add(new THREE.Vector3(0, 0.45, 0));
    camera.lookAt(lockFocus);
    return;
  }
  const dir = new THREE.Vector3(Math.sin(input.yaw), Math.sin(input.pitch) * 0.65, Math.cos(input.yaw)).normalize();
  const side = new THREE.Vector3().crossVectors(up, dir).normalize();
  const camPos = target.clone().addScaledVector(side, 1.1).addScaledVector(dir, -4.3).add(new THREE.Vector3(0, 1.1 + input.pitch, 0));
  camera.position.lerp(camPos, 0.12);
  camera.lookAt(target.clone().addScaledVector(dir, 1.2));
}

function spawnBlood(mesh) {
  bloodBurst(scene, world.bursts, playerMidpoint(mesh, damageBurstPos));
}

const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  syncState();
  updateHud();

  for (const [id, mesh] of world.players) if (mesh.userData.state) syncPlayer(mesh, mesh.userData.state, dt, id === world.id, spawnBlood);
  for (const mesh of world.shots.values()) if (mesh.userData.state) {
    mesh.position.lerp(new THREE.Vector3(mesh.userData.state.x, mesh.userData.state.y, mesh.userData.state.z), 0.35);
    pulseFireball(mesh, dt);
  }
  stepBursts(scene, world.bursts, dt);
  lava.material.emissiveIntensity = 0.65 + Math.sin(performance.now() * 0.004) * 0.18;
  world.role === "spectator" ? updateSpectator(dt) : updateFighterCamera();
  sendInput();
  updateTags();
  renderer.render(scene, camera);
}
frame();
