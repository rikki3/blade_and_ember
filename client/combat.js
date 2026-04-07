import * as THREE from "three";

export function makeFireball() {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xff9b45, emissive: 0xff5c1c, emissiveIntensity: 1.8 })
  );
  mesh.add(new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.22 })
  ));
  return mesh;
}

export function pulseFireball(mesh, dt) {
  mesh.rotation.y += dt * 8;
  mesh.scale.setScalar(1 + Math.sin(performance.now() * 0.02) * 0.08);
}

export function burst(scene, list, pos) {
  for (let i = 0; i < 10; i++) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.07 + Math.random() * 0.05, 8, 8),
      new THREE.MeshBasicMaterial({ color: i < 4 ? 0xfff0b0 : 0xff8a3b, transparent: true })
    );
    mesh.position.copy(pos);
    scene.add(mesh);
    list.push({
      mesh,
      life: 0.45 + Math.random() * 0.2,
      vel: new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5)
    });
  }
}

export function bloodBurst(scene, list, pos) {
  for (let i = 0; i < 16; i++) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.04 + Math.random() * 0.04, 7, 7),
      new THREE.MeshBasicMaterial({ color: i < 5 ? 0xd93a3a : i < 11 ? 0x8f141c : 0x4f0710, transparent: true })
    );
    mesh.position.copy(pos);
    scene.add(mesh);
    list.push({
      mesh,
      life: 0.28 + Math.random() * 0.18,
      vel: new THREE.Vector3((Math.random() - 0.5) * 3.6, Math.random() * 2.4 - 0.15, (Math.random() - 0.5) * 3.6)
    });
  }
}

export function stepBursts(scene, list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    b.life -= dt;
    b.mesh.position.addScaledVector(b.vel, dt);
    b.vel.y -= dt * 8;
    b.mesh.scale.multiplyScalar(1 + dt * 4);
    b.mesh.material.opacity = Math.max(0, b.life * 2.5);
    if (b.life <= 0) {
      scene.remove(b.mesh);
      list.splice(i, 1);
    }
  }
}
