import * as THREE from "three";
import gsap from "gsap";
import { mountScene } from "./scenes.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function glowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,244,220,0.9)");
  g.addColorStop(0.55, "rgba(170,130,255,0.25)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function segment(a, b, color, opacity) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(dir.length(), 0.001);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, len, 5),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

export function sampleLogo(image, count) {
  const w = 220;
  const h = Math.max(20, Math.round(w * (image.height / image.width)));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const pts = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (pixels[i + 3] > 28 && pixels[i] + pixels[i + 1] + pixels[i + 2] > 90) pts.push([x, y]);
    }
  }
  const rand = mulberry32(11);
  const out = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const aspect = h / w;
  for (let i = 0; i < count; i += 1) {
    const p = pts[Math.floor(rand() * pts.length)] || [w / 2, h / 2];
    out[i * 3] = (p[0] / w - 0.5) * 3.6;
    out[i * 3 + 1] = (0.5 - p[1] / h) * 3.6 * aspect;
    out[i * 3 + 2] = (rand() - 0.5) * 0.08;
    phases[i] = rand() * Math.PI * 2;
  }
  return { positions: out, phases };
}

export function createUniverse(canvas, catalog, options) {
  const reduced = options.reduced;
  const mobile = options.mobile;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !mobile,
    alpha: false,
    powerPreference: "high-performance"
  });
  renderer.setClearColor(0x00010c, 1);
  renderer.setPixelRatio(options.dpr);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x00010c, 0.016);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 240);
  scene.add(camera);

  const homeTarget = new THREE.Vector3(0, 0.5, -42);
  const yaw = { value: 0, target: 0 };
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  const mode = { value: "home" };
  const sprite = glowTexture();

  const bgCount = mobile ? 2600 : 6200;
  const bgRand = mulberry32(77);
  const bgPos = new Float32Array(bgCount * 3);
  const bgPhase = new Float32Array(bgCount);
  for (let i = 0; i < bgCount; i += 1) {
    const r = 30 + bgRand() * 90;
    const theta = bgRand() * Math.PI * 2;
    const phi = Math.acos(2 * bgRand() - 1);
    bgPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    bgPos[i * 3 + 1] = (bgRand() - 0.4) * 40;
    bgPos[i * 3 + 2] = -20 - Math.abs(r * Math.cos(phi));
    bgPhase[i] = bgRand() * Math.PI * 2;
  }
  const bgGeo = new THREE.BufferGeometry();
  bgGeo.setAttribute("position", new THREE.BufferAttribute(bgPos, 3));
  bgGeo.setAttribute("phase", new THREE.BufferAttribute(bgPhase, 1));
  const bgMat = new THREE.PointsMaterial({
    map: sprite,
    color: 0xf7f1e4,
    size: mobile ? 0.16 : 0.22,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.85
  });
  const bgPoints = new THREE.Points(bgGeo, bgMat);
  scene.add(bgPoints);

  const stars = [];
  const lineGroup = new THREE.Group();
  scene.add(lineGroup);
  const placed = [];

  function tooClose(pos, min) {
    return placed.some((p) => p.distanceToSquared(pos) < min * min);
  }

  function register(verse, pos, series) {
    stars.push({
      id: verse.id,
      position: pos.clone(),
      seriesId: series ? series.id : null,
      kind: series ? series.kind : "solo"
    });
    placed.push(pos.clone());
  }

  const awham = catalog.series.filter((item) => item.kind === "awham");
  const rest = catalog.series.filter((item) => item.kind !== "awham");
  const awhamPoints = [];

  awham.forEach((series, index) => {
    const t = awham.length === 1 ? 0.5 : index / (awham.length - 1);
    const arc = -0.9 + t * 1.8;
    const center = new THREE.Vector3(-24 + Math.sin(arc) * 4, (t - 0.5) * 16, -34 + Math.cos(arc) * 5);
    series.entries.forEach((id, entryIndex) => {
      const verse = catalog.byId[id];
      const pos = center.clone();
      if (series.entries.length > 1) {
        const u = entryIndex / (series.entries.length - 1);
        pos.y += (u - 0.5) * 3;
      }
      register(verse, pos, series);
      awhamPoints.push(pos.clone());
    });
  });
  for (let i = 0; i < awhamPoints.length - 1; i += 1) {
    lineGroup.add(segment(awhamPoints[i], awhamPoints[i + 1], 0xf0d7a6, 0.55));
  }

  rest.forEach((series, index) => {
    const t = rest.length === 1 ? 0.5 : index / (rest.length - 1);
    const ang = -1.05 + t * 2.15;
    const center = new THREE.Vector3(Math.sin(ang) * (18 + (index % 4) * 6), ((index * 3) % 9) - 4, -30 - (index % 5) * 6);
    const span = 4 + series.entries.length * 0.55;
    const pts = series.entries.map((id, entryIndex) => {
      const verse = catalog.byId[id];
      const u = series.entries.length === 1 ? 0.5 : entryIndex / (series.entries.length - 1);
      const pos = center.clone();
      pos.x += (u - 0.5) * span;
      pos.y += Math.sin(u * Math.PI) * span * 0.22;
      pos.z += (u - 0.5) * 2.2;
      register(verse, pos, series);
      return pos.clone();
    });
    for (let i = 0; i < pts.length - 1; i += 1) {
      const mesh = segment(pts[i], pts[i + 1], 0xb79cff, 0.38);
      mesh.userData.seriesId = series.id;
      mesh.userData.index = i;
      lineGroup.add(mesh);
    }
  });

  const rand = mulberry32(99);
  catalog.verses.filter((verse) => !verse.seriesId).forEach((verse) => {
    let pos = new THREE.Vector3();
    for (let attempt = 0; attempt < 40; attempt += 1) {
      pos = new THREE.Vector3((rand() - 0.42) * 70, (rand() - 0.5) * 26, -24 - rand() * 40);
      if (pos.x < -14) continue;
      if (!tooClose(pos, 2.4)) break;
    }
    register(verse, pos, null);
  });

  const vCount = stars.length;
  const vPos = new Float32Array(vCount * 3);
  const vPhase = new Float32Array(vCount);
  const vColor = new Float32Array(vCount * 3);
  stars.forEach((star, i) => {
    vPos.set([star.position.x, star.position.y, star.position.z], i * 3);
    vPhase[i] = rand() * Math.PI * 2;
    const color = star.kind === "awham" ? new THREE.Color(0xf0d7a6) : star.seriesId ? new THREE.Color(0xd2c4ff) : new THREE.Color(0xfcf4df);
    vColor.set([color.r, color.g, color.b], i * 3);
    star.baseColor = color.clone();
  });
  const vGeo = new THREE.BufferGeometry();
  vGeo.setAttribute("position", new THREE.BufferAttribute(vPos, 3));
  vGeo.setAttribute("phase", new THREE.BufferAttribute(vPhase, 1));
  vGeo.setAttribute("color", new THREE.BufferAttribute(vColor, 3));
  const vMat = new THREE.PointsMaterial({
    map: sprite,
    size: mobile ? 0.55 : 0.72,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0
  });
  const versePoints = new THREE.Points(vGeo, vMat);
  scene.add(versePoints);

  const pickGeo = new THREE.SphereGeometry(mobile ? 1.35 : 0.9, 8, 6);
  const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const pick = new THREE.InstancedMesh(pickGeo, pickMat, vCount);
  const dummy = new THREE.Object3D();
  stars.forEach((star, i) => {
    dummy.position.copy(star.position);
    dummy.updateMatrix();
    pick.setMatrixAt(i, dummy.matrix);
    star.pickIndex = i;
  });
  pick.instanceMatrix.needsUpdate = true;
  scene.add(pick);

  const logoCount = mobile ? 900 : 1700;
  const logoGeo = new THREE.BufferGeometry();
  const logoPos = new Float32Array(logoCount * 3);
  const logoPhase = new Float32Array(logoCount);
  logoGeo.setAttribute("position", new THREE.BufferAttribute(logoPos, 3));
  logoGeo.setAttribute("phase", new THREE.BufferAttribute(logoPhase, 1));
  const logoMat = new THREE.PointsMaterial({
    map: sprite,
    color: 0xf7f2ff,
    size: 0.045,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const logoPoints = new THREE.Points(logoGeo, logoMat);
  logoPoints.position.set(0, 0.15, -4.2);
  logoPoints.scale.setScalar(3.4);
  camera.add(logoPoints);

  const streakCount = bgCount + vCount;
  const streakPos = new Float32Array(streakCount * 2 * 3);
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
  const streakLines = new THREE.LineSegments(streakGeo, new THREE.LineBasicMaterial({
    color: 0xf4fbff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  }));
  scene.add(streakLines);
  const allPos = new Float32Array(streakCount * 3);
  allPos.set(bgPos, 0);
  allPos.set(vPos, bgCount * 3);

  const journey = new THREE.Group();
  scene.add(journey);
  let activeScene = null;
  let sceneType = null;
  let warpAmount = 0;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const look = new THREE.Vector3();
  let running = true;

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function applyHome() {
    const orbit = yaw.value;
    camera.position.set(
      Math.sin(orbit) * 30 + tilt.y * 1.4,
      7.2 + tilt.x * 2.4,
      homeTarget.z + Math.cos(orbit) * 30
    );
    look.set(homeTarget.x + tilt.y * 4, homeTarget.y + tilt.x * 1.6, homeTarget.z);
    camera.lookAt(look);
    camera.up.set(0, 1, 0);
  }

  function project(id) {
    const star = stars.find((item) => item.id === id);
    if (!star) return null;
    const v = star.position.clone().project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-v.y * 0.5 + 0.5) * canvas.clientHeight,
      behind: v.z > 1
    };
  }

  function projectVec(vec) {
    const v = vec.clone().project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-v.y * 0.5 + 0.5) * canvas.clientHeight,
      behind: v.z > 1
    };
  }

  function pickAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(pick);
    if (!hits.length) return null;
    return stars[hits[0].instanceId] || null;
  }

  function updateStreaks() {
    const len = warpAmount * 14;
    for (let i = 0; i < streakCount; i += 1) {
      const x = allPos[i * 3];
      const y = allPos[i * 3 + 1];
      const z = allPos[i * 3 + 2];
      const dx = x - camera.position.x;
      const dy = y - camera.position.y;
      const dz = z - camera.position.z;
      const mag = Math.hypot(dx, dy, dz) || 1;
      streakPos[i * 6] = x;
      streakPos[i * 6 + 1] = y;
      streakPos[i * 6 + 2] = z;
      streakPos[i * 6 + 3] = x - (dx / mag) * len;
      streakPos[i * 6 + 4] = y - (dy / mag) * len;
      streakPos[i * 6 + 5] = z - (dz / mag) * len;
    }
    streakGeo.attributes.position.needsUpdate = true;
    streakLines.material.opacity = Math.min(0.9, warpAmount);
    bgMat.opacity = 0.85 * (1 - warpAmount * 0.85);
    vMat.opacity = 0.35 + (1 - warpAmount) * 0.65;
  }

  function poseFor(pos) {
    return {
      x: pos.x,
      y: pos.y + 1.35,
      z: pos.z + 7.2,
      lx: pos.x,
      ly: pos.y + 0.35,
      lz: pos.z
    };
  }

  function moveCamera(to, duration) {
    const state = {
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
      lx: look.x,
      ly: look.y,
      lz: look.z
    };
    return new Promise((resolve) => {
      gsap.to(state, {
        ...to,
        duration: reduced ? 0.2 : duration,
        ease: "power2.inOut",
        onUpdate() {
          camera.position.set(state.x, state.y, state.z);
          look.set(state.lx, state.ly, state.lz);
          camera.lookAt(look);
        },
        onComplete: resolve
      });
    });
  }

  async function warp() {
    mode.value = "warp";
    const state = { w: 0, fov: camera.fov, roll: 0 };
    await new Promise((resolve) => {
      gsap.to(state, {
        w: 1,
        fov: reduced ? camera.fov : 88,
        roll: reduced ? 0 : 0.55,
        duration: reduced ? 0.18 : 1.05,
        ease: "power2.in",
        onUpdate() {
          warpAmount = state.w;
          camera.fov = state.fov;
          camera.updateProjectionMatrix();
          camera.rotateZ(reduced ? 0 : 0.01);
          updateStreaks();
        },
        onComplete: resolve
      });
    });
    warpAmount = 0;
    streakLines.material.opacity = 0;
    camera.fov = 55;
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
  }

  const awhamCenter = awhamPoints.reduce((acc, p) => acc.add(p), new THREE.Vector3()).multiplyScalar(awhamPoints.length ? 1 / awhamPoints.length : 0);

  let logoReady = false;
  function setLogo(image) {
    const sampled = sampleLogo(image, logoCount);
    logoPos.set(sampled.positions);
    logoPhase.set(sampled.phases);
    logoGeo.attributes.position.needsUpdate = true;
    logoGeo.attributes.phase.needsUpdate = true;
    logoReady = true;
  }

  function setSearch(ids) {
    const allow = ids ? new Set(ids) : null;
    stars.forEach((star, i) => {
      const color = !allow || allow.has(star.id) ? star.baseColor : star.baseColor.clone().multiplyScalar(0.15);
      vColor[i * 3] = color.r;
      vColor[i * 3 + 1] = color.g;
      vColor[i * 3 + 2] = color.b;
    });
    vGeo.attributes.color.needsUpdate = true;
  }

  function highlightSeries(seriesId, upto) {
    lineGroup.children.forEach((mesh) => {
      if (!mesh.userData.seriesId) return;
    if (!seriesId) {
      mesh.material.opacity = 0.38;
      return;
    }
    const on = mesh.userData.seriesId === seriesId && mesh.userData.index < upto;
    mesh.material.opacity = on ? 0.95 : mesh.userData.seriesId === seriesId ? 0.3 : 0.16;
    });
  }

  async function showScene(type) {
    if (type === sceneType) return;
    if (activeScene) await activeScene.exit();
    activeScene = null;
    journey.clear();
    sceneType = type || null;
    if (!type) return;
    activeScene = mountScene(type, journey, reduced);
  }

  function anchorScene(pos) {
    journey.position.copy(pos);
  }

  resize();
  applyHome();

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    if (!running || document.hidden) return;
    const t = clock.getElapsedTime();
    yaw.value += (yaw.target - yaw.value) * (reduced ? 1 : 0.06);
    tilt.x += (tilt.tx - tilt.x) * 0.08;
    tilt.y += (tilt.ty - tilt.y) * 0.08;
    if (mode.value === "home") applyHome();
    bgMat.opacity = 0.55 + Math.sin(t * 0.6) * 0.08;
    if (logoReady) {
      const phases = logoGeo.attributes.phase.array;
      const positions = logoGeo.attributes.position.array;
      for (let i = 0; i < logoCount; i += 1) {
        const base = sampledBase(i);
        positions[i * 3 + 2] = base + Math.sin(t * 2.2 + phases[i]) * 0.03;
      }
      logoGeo.attributes.position.needsUpdate = true;
    }
    if (activeScene) activeScene.update(t);
    if (warpAmount > 0) updateStreaks();
    renderer.render(scene, camera);
  });

  const logoBaseZ = new Float32Array(logoCount);
  function sampledBase(i) { return logoBaseZ[i]; }
  const origUpdate = logoGeo.attributes.position.needsUpdate;
  void origUpdate;

  return {
    stars,
    awhamCenter,
    resize,
    setLook(nx, ny) {
      if (mode.value !== "home") {
        tilt.tx = ny * 0.35;
        tilt.ty = nx * 0.35;
        return;
      }
      yaw.target = THREE.MathUtils.clamp(nx, -1, 1) * (Math.PI / 2);
      tilt.tx = ny * 0.8;
      tilt.ty = nx * 0.25;
    },
    tilt() { return { x: tilt.x, y: tilt.y }; },
    setLogo(image) {
      const sampled = sampleLogo(image, logoCount);
      logoPos.set(sampled.positions);
      logoPhase.set(sampled.phases);
      for (let i = 0; i < logoCount; i += 1) logoBaseZ[i] = sampled.positions[i * 3 + 2];
      logoGeo.attributes.position.needsUpdate = true;
      logoReady = true;
    },
    async intro() {
      logoMat.opacity = 0;
      logoPoints.scale.setScalar(reduced ? 0.42 : 2.8);
      await new Promise((resolve) => {
        gsap.to(logoMat, { opacity: 1, duration: reduced ? 0.15 : 0.45, onComplete: resolve });
      });
      if (reduced) {
        logoPoints.scale.setScalar(0.42);
        gsap.to(vMat, { opacity: 1, duration: 0.25 });
        return;
      }
      await new Promise((resolve) => {
        gsap.to(logoPoints.scale, {
          x: 1.15,
          y: 1.15,
          z: 1.15,
          duration: 0.55,
          ease: "power2.inOut",
          onComplete: resolve
        });
      });
      await new Promise((resolve) => {
        gsap.to(logoPoints.scale, {
          x: 0.42,
          y: 0.42,
          z: 0.42,
          duration: 0.95,
          ease: "power2.inOut",
          onComplete: resolve
        });
      });
      gsap.to(vMat, { opacity: 1, duration: 0.7 });
    },
    pickAt,
    project,
    projectVec,
    async openAt(pos) {
      anchorScene(pos);
      await warp();
      mode.value = "verse";
      const pose = poseFor(pos);
      camera.position.set(pose.x, pose.y, pose.z);
      look.set(pose.lx, pose.ly, pose.lz);
      camera.lookAt(look);
      vMat.opacity = 0.35;
      bgMat.opacity = 0.45;
      gsap.to(logoMat, { opacity: 0, duration: 0.25 });
    },
    async glideTo(pos) {
      mode.value = "verse";
      anchorScene(pos);
      const pose = poseFor(pos);
      await moveCamera(pose, 0.8);
    },
    async returnHome() {
      if (activeScene) {
        const leaving = activeScene;
      activeScene = null;
      sceneType = null;
      await leaving.exit();
      }
      journey.clear();
      mode.value = "warp";
      if (!reduced) await warp();
      mode.value = "home";
      applyHome();
      gsap.to(vMat, { opacity: 1, duration: 0.4 });
      gsap.to(bgMat, { opacity: 0.85, duration: 0.4 });
      gsap.to(logoMat, { opacity: 1, duration: 0.4 });
      highlightSeries(null, 0);
    },
    async showScene(type) {
      await showScene(type);
    },
    highlightSeries,
    setSearch,
    mode: () => mode.value
  };
}
