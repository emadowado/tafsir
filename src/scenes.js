import * as THREE from "three";
import gsap from "gsap";

function basic(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: false
  });
}

function dispose(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => mat.dispose());
    }
  });
}

function burst(parent, origin, color, count, reduced) {
  const positions = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    color,
    size: reduced ? 0.08 : 0.16,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  points.position.copy(origin);
  parent.add(points);
  const dirs = Array.from({ length: count }, () => new THREE.Vector3(
    Math.random() - 0.5,
    Math.random() - 0.5,
    Math.random() - 0.5
  ).normalize().multiplyScalar(0.4 + Math.random()));
  return {
    update(k) {
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = dirs[i].x * k;
        positions[i * 3 + 1] = dirs[i].y * k;
        positions[i * 3 + 2] = dirs[i].z * k;
      }
      geo.attributes.position.needsUpdate = true;
      points.material.opacity = 1 - k / 8;
    }
  };
}

function finish(root, reduced, motion) {
  return new Promise((resolve) => {
    if (reduced) {
      root.visible = false;
      resolve();
      return;
    }
    motion();
    gsap.delayedCall(0.85, resolve);
  });
}

function sun(root, reduced) {
  const mat = basic(0xff4a1a);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2.3, 40, 28), mat);
  mesh.position.set(0, reduced ? 0 : -7, -2.2);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(3.4, 24, 16), basic(0xff7a2a, 0.28));
  mesh.add(glow);
  root.add(mesh);
  let boom = null;
  if (!reduced) {
    gsap.to(mesh.position, { y: 0, duration: 1.5, ease: "power2.out" });
    gsap.from(mesh.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 1.5, ease: "power2.out" });
  }
  return {
    update(t) {
      mesh.rotation.y = t * 0.15;
      if (boom) boom.update(t % 8);
    },
    exit() {
      return finish(root, reduced, () => {
        boom = burst(root, mesh.position, 0xffb15a, 220, false);
        gsap.to(mesh.scale, { x: 6, y: 6, z: 6, duration: 0.55, ease: "power2.in" });
        gsap.to(mat, { opacity: 0, duration: 0.6 });
        gsap.to(glow.material, { opacity: 0, duration: 0.4 });
        let k = 0;
        const tick = () => {
          k += 0.35;
          if (boom) boom.update(k);
        };
        gsap.ticker.add(tick);
        gsap.delayedCall(0.85, () => gsap.ticker.remove(tick));
      });
    }
  };
}

function moon(root, reduced) {
  const mat = basic(0xf4f1e6);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.7, 36, 24), mat);
  const shade = new THREE.Mesh(new THREE.SphereGeometry(1.68, 36, 24), basic(0x070814, 0.92));
  shade.scale.set(1, 1, 0.25);
  shade.position.x = reduced ? -0.7 : -1.8;
  root.add(mesh, shade);
  if (!reduced) gsap.to(shade.position, { x: 0.85, duration: 2.4, ease: "sine.inOut" });
  return {
    update(t) { mesh.rotation.y = t * 0.1; },
    exit() {
      return finish(root, reduced, () => {
        burst(root, mesh.position, 0xf4f1e6, 140, false);
        gsap.to(mesh.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.7 });
        gsap.to(mat, { opacity: 0, duration: 0.7 });
      });
    }
  };
}

function orbit(root, reduced) {
  const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(1.1, 24, 16), basic(0xff5a22));
  const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), basic(0xf3efe2));
  const pivot = new THREE.Group();
  sunMesh.position.set(-1.5, 0, -1);
  moonMesh.position.set(1.8, 0.2, -1);
  pivot.add(sunMesh, moonMesh);
  root.add(pivot);
  return {
    update(t) { if (!reduced) pivot.rotation.y = t * 0.35; },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(sunMesh.material, { opacity: 0, duration: 0.5 });
        gsap.to(moonMesh.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.6 });
      });
    }
  };
}

function buruj(root, reduced) {
  const group = new THREE.Group();
  const mat = basic(0xd8c6ff);
  for (let ring = 0; ring < 2; ring += 1) {
    const pts = [];
    const count = 7;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * (3.2 + ring), Math.sin(a) * (1.6 + ring * 0.4), -2));
    }
    for (let i = 0; i < count; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % count];
      const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
      group.add(new THREE.Line(geo, mat));
    }
  }
  root.add(group);
  return {
    update(t) { if (!reduced) group.rotation.z = t * 0.08; },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(group.rotation, { z: group.rotation.z + 1.4, duration: 0.6 });
        gsap.to(group.scale, { x: 2.4, y: 2.4, z: 2.4, duration: 0.6 });
        group.traverse((obj) => {
          if (obj.material) gsap.to(obj.material, { opacity: 0, duration: 0.55 });
        });
      });
    }
  };
}

function abyss(root, reduced) {
  const group = new THREE.Group();
  const colors = [0x041426, 0x062033, 0x02060f];
  for (let i = 0; i < 3; i += 1) {
    const geo = new THREE.PlaneGeometry(16, 3.2, 28, 1);
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v += 1) {
      const x = pos.getX(v);
      pos.setZ(v, Math.sin(x * 0.7 + i) * 0.35);
    }
    const mesh = new THREE.Mesh(geo, basic(colors[i], 0.85));
    mesh.position.set(0, 1.4 - i * 1.15, -3 - i * 0.4);
    group.add(mesh);
  }
  root.add(group);
  return {
    update(t) {
      if (reduced) return;
      group.children.forEach((mesh, i) => {
        const pos = mesh.geometry.attributes.position;
        for (let v = 0; v < pos.count; v += 1) {
          pos.setZ(v, Math.sin(pos.getX(v) * 0.7 + t * 0.8 + i) * 0.35);
        }
        pos.needsUpdate = true;
      });
    },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(group.position, { y: 6, duration: 0.7, ease: "power2.in" });
        group.children.forEach((mesh) => gsap.to(mesh.material, { opacity: 0, duration: 0.6 }));
      });
    }
  };
}

function mountains(root, reduced) {
  const group = new THREE.Group();
  for (let i = 0; i < 7; i += 1) {
    const h = 1.2 + (i % 3) * 0.7;
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.7 + (i % 2) * 0.3, h, 5), basic(0x2a3350));
    mesh.position.set(-4.2 + i * 1.4, -1.4, -3 - (i % 3) * 0.5);
    group.add(mesh);
  }
  root.add(group);
  if (!reduced) {
    gsap.to(group.position, { x: 1.6, duration: 6, yoyo: true, repeat: -1, ease: "sine.inOut" });
  }
  return {
    update() {},
    exit() {
      return finish(root, reduced, () => {
        gsap.killTweensOf(group.position);
        group.children.forEach((mesh, i) => {
          gsap.to(mesh.position, { y: -6, duration: 0.55 + i * 0.03, ease: "power2.in" });
          gsap.to(mesh.rotation, { z: (i % 2 ? 1 : -1) * 0.6, duration: 0.5 });
        });
      });
    }
  };
}

function rain(root, reduced) {
  const count = reduced ? 80 : 260;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * 12;
    positions[i * 3 + 1] = Math.random() * 8 - 2;
    positions[i * 3 + 2] = -1 - Math.random() * 4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xcfe7ff,
    size: 0.06,
    transparent: true,
    opacity: 0.8,
    depthWrite: false
  }));
  root.add(points);
  return {
    update() {
      if (reduced) return;
      for (let i = 0; i < count; i += 1) {
        positions[i * 3 + 1] -= 0.04;
        if (positions[i * 3 + 1] < -3) positions[i * 3 + 1] = 5;
      }
      geo.attributes.position.needsUpdate = true;
    },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(points.material, { opacity: 0, duration: 0.45 });
        burst(root, new THREE.Vector3(0, 0, -2), 0xcfe7ff, 80, false);
      });
    }
  };
}

function palms(root, reduced) {
  const group = new THREE.Group();
  for (let i = 0; i < 5; i += 1) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 2.2, 5), basic(0x6a4b2c));
    trunk.position.set(-3 + i * 1.5, -0.2, -3);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.9, 6), basic(0x1f6b45));
    crown.position.y = 1.3;
    trunk.add(crown);
    group.add(trunk);
  }
  root.add(group);
  if (!reduced) gsap.from(group.scale, { y: 0.05, duration: 1.1, ease: "power2.out" });
  return {
    update(t) {
      if (reduced) return;
      group.children.forEach((trunk, i) => { trunk.rotation.z = Math.sin(t + i) * 0.04; });
    },
    exit() {
      return finish(root, reduced, () => {
        group.children.forEach((trunk) => {
          const crown = trunk.children[0];
          gsap.to(crown.position, { x: (Math.random() - 0.5) * 4, y: 3, duration: 0.6 });
          gsap.to(crown.material, { opacity: 0, duration: 0.6 });
        });
      });
    }
  };
}

function bee(root, reduced) {
  const hive = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), basic(0xd8a24a));
  hive.scale.y = 1.3;
  hive.position.set(0, 0.2, -2);
  const count = 18;
  const positions = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const swarm = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xffe08a,
    size: 0.12,
    transparent: true,
    depthWrite: false
  }));
  root.add(hive, swarm);
  return {
    update(t) {
      for (let i = 0; i < count; i += 1) {
        const a = t * 0.8 + i;
        positions[i * 3] = Math.cos(a) * (1.1 + (i % 3) * 0.25);
        positions[i * 3 + 1] = Math.sin(a * 1.3) * 0.6;
        positions[i * 3 + 2] = -2 + Math.sin(a) * 0.4;
      }
      geo.attributes.position.needsUpdate = true;
    },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(swarm.material, { opacity: 0, duration: 0.5 });
        gsap.to(hive.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.5 });
      });
    }
  };
}

function garden(root, reduced) {
  const group = new THREE.Group();
  const trees = [];
  for (let i = 0; i < 8; i += 1) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.8, 4), basic(0x5a3b24));
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), basic(0x1e8a4c));
    top.position.y = 0.7;
    trunk.add(top);
    trunk.position.set(-3.2 + (i % 4) * 2.1, -1.3, -2.4 - Math.floor(i / 4) * 1.2);
    trees.push(top);
    group.add(trunk);
  }
  root.add(group);
  if (!reduced) {
    gsap.delayedCall(0.8, () => {
      trees.forEach((top, i) => gsap.to(top.material.color, { r: 0.9, g: 0.25, b: 0.05, duration: 1.2, delay: i * 0.05 }));
    });
  }
  return {
    update() {},
    exit() {
      return finish(root, reduced, () => {
        burst(root, new THREE.Vector3(0, 0, -2), 0xff5a1f, 160, false);
        gsap.to(group.position, { y: -3, duration: 0.6 });
      });
    }
  };
}

function caravan(root, reduced) {
  const group = new THREE.Group();
  const dune = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 8, 0, Math.PI * 2, 0, 1.1), basic(0x3a2a18, 0.9));
  dune.position.set(0, -4.2, -4);
  group.add(dune);
  const lamps = [];
  for (let i = 0; i < 6; i += 1) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), basic(i < 3 ? 0x9fd4ff : 0xffb15a));
    lamp.position.set(-2.4 + i * 0.8, -0.7, -2.5);
    lamps.push(lamp);
    group.add(lamp);
  }
  root.add(group);
  return {
    update(t) {
      if (reduced) return;
      lamps.forEach((lamp, i) => { lamp.position.x = -2.4 + ((i * 0.8 + t * 0.35) % 4.8); });
    },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(group.position, { x: 8, duration: 0.7, ease: "power1.in" });
        lamps.forEach((lamp) => gsap.to(lamp.material, { opacity: 0, duration: 0.6 }));
      });
    }
  };
}

function paths(root, reduced) {
  const group = new THREE.Group();
  const mat = basic(0xf2e2ff);
  for (let i = 0; i < 5; i += 1) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4, -1 + i * 0.45, -3),
      new THREE.Vector3(-1, 0.4 + i * 0.2, -3.4),
      new THREE.Vector3(2, -0.2 + i * 0.15, -2.8),
      new THREE.Vector3(4.2, 0.6 + i * 0.1, -3)
    ]);
    const pts = curve.getPoints(24);
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }
  root.add(group);
  return {
    update(t) { if (!reduced) group.rotation.z = Math.sin(t * 0.3) * 0.08; },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(group.scale, { x: 0.01, y: 1, z: 1, duration: 0.55 });
        gsap.to(mat, { opacity: 0, duration: 0.5 });
      });
    }
  };
}

function split(root, reduced) {
  const matA = basic(0x6e8cff);
  const matB = basic(0xc4a27a);
  const a = new THREE.Mesh(new THREE.SphereGeometry(1.3, 24, 16, 0, Math.PI), matA);
  const b = new THREE.Mesh(new THREE.SphereGeometry(1.3, 24, 16, Math.PI, Math.PI), matB);
  root.add(a, b);
  if (!reduced) {
    gsap.to(a.position, { x: -1.1, duration: 1.3, ease: "power2.out" });
    gsap.to(b.position, { x: 1.1, duration: 1.3, ease: "power2.out" });
  } else {
    a.position.x = -0.8;
    b.position.x = 0.8;
  }
  return {
    update() {},
    exit() {
      return finish(root, reduced, () => {
        gsap.to(a.position, { x: -6, duration: 0.6 });
        gsap.to(b.position, { x: 6, duration: 0.6 });
        gsap.to(matA, { opacity: 0, duration: 0.55 });
        gsap.to(matB, { opacity: 0, duration: 0.55 });
      });
    }
  };
}

function skyfall(root, reduced) {
  const slab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 1.2), basic(0xd7e4f5));
  slab.position.set(0, reduced ? 0.4 : 3.2, -3);
  root.add(slab);
  if (!reduced) gsap.to(slab.position, { y: 0.2, duration: 1.6, ease: "bounce.out" });
  return {
    update() {},
    exit() {
      return finish(root, reduced, () => {
        gsap.to(slab.material, { opacity: 0, duration: 0.4 });
        burst(root, slab.position, 0xd7e4f5, 60, false);
      });
    }
  };
}

function khunnas(root, reduced) {
  const count = 40;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * 8;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 3;
    positions[i * 3 + 2] = -2 - Math.random() * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xfff6dd,
    size: 0.09,
    transparent: true,
    depthWrite: false
  }));
  root.add(points);
  return {
    update(t) {
      if (reduced) return;
      points.material.opacity = 0.35 + Math.abs(Math.sin(t * 0.7)) * 0.65;
    },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(points.material, { opacity: 0, duration: 0.7 });
        gsap.to(points.position, { y: 1.5, duration: 0.7 });
      });
    }
  };
}

function rivers(root, reduced) {
  const group = new THREE.Group();
  const colors = [0x7fd0ff, 0xf2f2f2, 0xf0c56e, 0xe7e7e7];
  colors.forEach((color, i) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4, -1.2 + i * 0.45, -2.5),
      new THREE.Vector3(0, -0.8 + i * 0.45, -3),
      new THREE.Vector3(4, -1.3 + i * 0.45, -2.4)
    ]);
    group.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(curve.getPoints(20)),
      basic(color)
    ));
  });
  root.add(group);
  return {
    update(t) { if (!reduced) group.position.x = Math.sin(t * 0.4) * 0.2; },
    exit() {
      return finish(root, reduced, () => {
        gsap.to(group.scale, { x: 1.4, y: 0.01, z: 1, duration: 0.55 });
      });
    }
  };
}

const makers = { sun, moon, orbit, buruj, abyss, mountains, rain, palms, bee, garden, caravan, paths, split, skyfall, khunnas, rivers };

export function mountScene(type, parent, reduced) {
  const make = makers[type];
  if (!make) return null;
  const root = new THREE.Group();
  parent.add(root);
  const scene = make(root, reduced);
  return {
    update: (t) => scene.update(t),
    async exit() {
      await scene.exit();
      parent.remove(root);
      dispose(root);
    }
  };
}
