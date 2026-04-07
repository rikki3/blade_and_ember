import * as THREE from "three";
import { GLTFLoader } from "/vendor/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "/vendor/examples/jsm/utils/SkeletonUtils.js";

const FALLBACK = 1;
const SWORD_ANIM_SPEED = 1.15 * 1.15;
const FIREBALL_ANIM_SPEED = 1.35;
const HIT_FLASH_MS = 140;
const HIT_FLASH_COLOR = 0xd93a3a;
const DEFAULT_BODY_MID_Y = 1.1;
const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const clips = {};
let pack = null;
const ready = Promise.all([
  load("/assets/Meshes/PT_Plague_Doctor.glb"),
  load("/assets/Animations/Idle.glb"),
  load("/assets/Animations/Walk.glb"),
  load("/assets/Animations/Jump.glb"),
  load("/assets/Animations/Attack - Sword.glb"),
  load("/assets/Animations/Attack - Fireball.glb"),
  load("/assets/Animations/Dodge.glb"),
  load("/assets/Animations/Hit.glb"),
  load("/assets/Animations/Death.glb"),
  tex("/assets/Textures/PT_texture.png")
]).then(([base, idle, walk, jump, sword, fireball, dodge, hit, death, texture]) => {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  const box = new THREE.Box3().setFromObject(base.scene);
  const center = box.getCenter(new THREE.Vector3());
  pack = {
    base,
    texture,
    center,
    minY: box.min.y,
    midY: center.y - box.min.y
  };
  clips.idle = idle.animations[0];
  clips.walk = walk.animations[0];
  clips.jump = jump.animations[0];
  clips.sword = sword.animations[0];
  clips.fireball = fireball.animations[0];
  clips.dodge = THREE.AnimationUtils.subclip(dodge.animations[0], "dodgeShort", 0, 22, 30);
  clips.hit = hit.animations[0];
  clips.death = death.animations[0];
});

function load(url) {
  return loader.loadAsync(url);
}

function tex(url) {
  return texLoader.loadAsync(url);
}

function paint(root, color, texture) {
  root.traverse(obj => {
    if (!obj.isMesh) return;
    obj.castShadow = obj.receiveShadow = false;
    obj.frustumCulled = false;
    obj.material = obj.material.clone();
    obj.material.map = texture;
    obj.material.color.setHex(0xffffff);
    obj.material.emissive = new THREE.Color(0x000000);
    obj.material.needsUpdate = true;
  });
}

function buildActions(mixer) {
  const actions = {};
  for (const [name, clip] of Object.entries(clips)) {
    const action = mixer.clipAction(clip);
    action.enabled = true;
    action.clampWhenFinished = true;
    if (["jump", "sword", "fireball", "dodge", "hit", "death"].includes(name)) action.setLoop(THREE.LoopOnce, 1);
    actions[name] = action;
  }
  return actions;
}

function swap(mesh, name, hold = 0, { interrupt = false, restart = false, timeScale = 1 } = {}) {
  const a = mesh.userData.actions?.[name];
  if (!a || (mesh.userData.current === name && !restart)) return;
  const prev = mesh.userData.actions[mesh.userData.current];
  if (interrupt) {
    for (const action of Object.values(mesh.userData.actions)) {
      if (action === a) continue;
      action.stop();
    }
  } else if (prev) {
    prev.fadeOut(0.12);
  }
  a.reset();
  a.enabled = true;
  a.setEffectiveWeight(1);
  a.setEffectiveTimeScale(timeScale);
  a.fadeIn(0.12).play();
  mesh.userData.current = name;
  mesh.userData.lockedUntil = hold ? performance.now() + hold * 1000 / timeScale : 0;
}

function trigger(mesh, name, holdScale = 0.82, options) {
  const clip = clips[name];
  if (!clip || !mesh.userData.actions?.[name]) return;
  swap(mesh, name, clip.duration * holdScale, options);
}

function mountCharacter(mesh, color) {
  if (!pack || mesh.userData.character) return;
  mesh.remove(mesh.userData.fallback);
  const pivot = new THREE.Group();
  const actor = clone(pack.base.scene);
  actor.position.set(-pack.center.x * FALLBACK, -pack.minY * FALLBACK, -pack.center.z * FALLBACK);
  actor.scale.setScalar(FALLBACK);
  paint(actor, color, pack.texture);
  pivot.add(actor);
  const mixer = new THREE.AnimationMixer(pivot);
  mesh.add(pivot);
  mesh.userData.character = pivot;
  mesh.userData.model = actor;
  mesh.userData.mixer = mixer;
  mesh.userData.actions = buildActions(mixer);
  mesh.userData.current = "";
  mesh.userData.lockedUntil = 0;
  mesh.userData.modelMidY = pack.midY;
  swap(mesh, "idle");
}

function fallback(color) {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, emissive: 0x000000 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.1, 4, 8), mat);
  body.position.y = 1;
  body.castShadow = body.receiveShadow = false;
  root.add(body);
  return root;
}

function locomotion(mesh, data, dt) {
  const last = mesh.userData.lastPos || mesh.position.clone();
  const speed = mesh.position.distanceTo(last) / Math.max(dt, 0.0001);
  mesh.userData.lastPos = mesh.position.clone();
  if (data.hp <= 0) return swap(mesh, "death", 999);
  if (performance.now() < (mesh.userData.lockedUntil || 0)) return;
  if (speed > 0.35) return swap(mesh, "walk");
  swap(mesh, "idle");
}

export function preloadPlayerAssets() {
  return ready;
}

export function makePlayer(color) {
  const root = new THREE.Group();
  root.userData = { color, fallback: fallback(color), prevHp: 100, prevFireCd: 0, prevSwing: 0, prevJumping: false, hitFlashUntil: 0, modelMidY: DEFAULT_BODY_MID_Y };
  root.add(root.userData.fallback);
  ready.then(() => mountCharacter(root, color)).catch(() => {});
  return root;
}

export function playerMidpoint(mesh, out = new THREE.Vector3()) {
  mesh.updateWorldMatrix(true, false);
  return mesh.localToWorld(out.set(0, mesh.userData.modelMidY ?? DEFAULT_BODY_MID_Y, 0));
}

export function syncPlayer(mesh, data, dt, local, onLoseHp) {
  const now = performance.now();
  const lostHp = data.hp < (mesh.userData.prevHp ?? data.hp);
  const k = local ? 0.22 : 0.12;
  mesh.position.lerp(new THREE.Vector3(data.x, data.y - 1, data.z), 1 - Math.pow(1 - k, dt * 60));
  mesh.rotation.y += Math.atan2(Math.sin(data.yaw - mesh.rotation.y), Math.cos(data.yaw - mesh.rotation.y)) * 0.2;
  if (!mesh.userData.character && pack) mountCharacter(mesh, mesh.userData.color);
  if (mesh.userData.mixer) mesh.userData.mixer.update(dt);
  if (lostHp) {
    mesh.userData.hitFlashUntil = now + HIT_FLASH_MS;
    onLoseHp?.(mesh);
  }

  const actions = mesh.userData.actions;
  if (actions) {
    const triggeredJump = data.jumping && !mesh.userData.prevJumping;
    const triggeredSwing = data.swing > 0.86 && (mesh.userData.prevSwing || 0) < 0.25;
    const triggeredFire = data.fireCd > 0.95 && (mesh.userData.prevFireCd || 0) < 0.25;
    const tookHit = lostHp && data.hp > 0;
    const animationLocked = now < (mesh.userData.lockedUntil || 0);
    if (data.hp <= 0 && mesh.userData.current !== "death") trigger(mesh, "death", 1, { interrupt: true, restart: true });
    else if (tookHit) trigger(mesh, "hit", 1, { interrupt: true, restart: true });
    else if (!animationLocked && triggeredJump) trigger(mesh, "jump", 1);
    else if (!animationLocked && data.dashing) trigger(mesh, "dodge");
    else if (!animationLocked && triggeredFire) trigger(mesh, "fireball", 0.82, { timeScale: FIREBALL_ANIM_SPEED });
    else if (!animationLocked && triggeredSwing) trigger(mesh, "sword", 0.82, { timeScale: SWORD_ANIM_SPEED });
    locomotion(mesh, data, dt);
  }

  const flashColor = now < (mesh.userData.hitFlashUntil || 0) ? HIT_FLASH_COLOR : 0x000000;
  mesh.traverse(obj => obj.isMesh && obj.material?.emissive?.setHex(flashColor));
  mesh.userData.prevHp = data.hp;
  mesh.userData.prevFireCd = data.fireCd;
  mesh.userData.prevJumping = data.jumping;
  mesh.userData.prevSwing = data.swing;
}
