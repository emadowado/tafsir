import * as THREE from "three";
import gsap from "gsap";

export const BASMALA = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";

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

function glowTexture(inner, mid) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, inner);
  g.addColorStop(0.55, mid);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function segment(a, b, color, opacity) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(dir.length(), 0.001);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, len, 5),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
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
  const aspect = h / w;
  for (let i = 0; i < count; i += 1) {
    const p = pts[Math.floor(rand() * pts.length)] || [w / 2, h / 2];
    out[i * 3] = (p[0] / w - 0.5) * 3.6;
    out[i * 3 + 1] = (0.5 - p[1] / h) * 3.6 * aspect;
    out[i * 3 + 2] = (rand() - 0.5) * 0.05;
  }
  return out;
}

function makePoints(positions, color, size, map) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    map,
    color,
    size,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  return new THREE.Points(geo, mat);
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
  renderer.setClearColor(0x02010c, 1);
  renderer.setPixelRatio(options.dpr);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 280);
  scene.add(camera);

  const homeTarget = new THREE.Vector3(0, 0.4, -42);
  let yaw = 0;
  let pitch = 0.06;
  let distance = 32;
  let mode = "boot";
  let motion = 0;

  const sprite = glowTexture("rgba(255,236,200,0.95)", "rgba(170,120,255,0.28)");
  const soloSprite = glowTexture("rgba(255,248,220,1)", "rgba(255,190,90,0.45)");

  const nebula = new THREE.Mesh(
    new THREE.SphereGeometry(90, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 }
      },
      vertexShader: "varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `
        varying vec3 vPos;
        uniform float uTime;
        uniform float uOpacity;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
        float noise(vec3 p){
          vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
        }
        float fbm(vec3 p){ float v=0.0; float a=0.5; for(int i=0;i<4;i++){ v+=a*noise(p); p=p*2.02+3.1; a*=0.5;} return v; }
        void main(){
          vec3 p = normalize(vPos);
          float n = fbm(p * 2.4 + vec3(uTime * 0.012, uTime * 0.008, 0.0));
          float n2 = fbm(p * 5.0 - vec3(uTime * 0.01, 0.0, uTime * 0.015));
          vec3 purple = vec3(0.32, 0.06, 0.48);
          vec3 blue = vec3(0.05, 0.12, 0.42);
          vec3 magenta = vec3(0.62, 0.08, 0.42);
          vec3 col = mix(blue, purple, n);
          col = mix(col, magenta, smoothstep(0.45, 0.85, n2));
          float above = smoothstep(-0.1, 0.75, p.y);
          col = mix(col, vec3(0.45, 0.72, 0.95), above * 0.42);
          float dens = smoothstep(0.25, 0.8, n) * 0.85;
          gl_FragColor = vec4(col * (0.55 + dens), uOpacity * (0.35 + dens));
        }
      `,
      transparent: true
    })
  );
  nebula.renderOrder = -2;
  nebula.frustumCulled = false;
  scene.add(nebula);

  const bgCount = mobile ? 2200 : 5200;
  const bgRand = mulberry32(77);
  const bgBase = new Float32Array(bgCount * 3);
  const bgPos = new Float32Array(bgCount * 3);
  for (let i = 0; i < bgCount; i += 1) {
    const r = 18 + bgRand() * 78;
    const theta = bgRand() * Math.PI * 2;
    const y = (bgRand() - 0.45) * 46;
    bgBase[i * 3] = Math.cos(theta) * r * 0.55;
    bgBase[i * 3 + 1] = y;
    bgBase[i * 3 + 2] = -18 - Math.abs(Math.sin(theta) * r) - bgRand() * 20;
  }
  bgPos.set(bgBase);
  const bgPoints = makePoints(bgPos, 0xf4efe4, mobile ? 0.14 : 0.2, sprite);
  scene.add(bgPoints);

  const stars = [];
  const lineGroup = new THREE.Group();
  scene.add(lineGroup);
  const placed = [];
  const seriesList = [];
  const soloList = [];

  function register(verse, pos, series) {
    const star = {
      id: verse.id,
      position: pos.clone(),
      home: pos.clone(),
      seriesId: series ? series.id : null,
      kind: series ? series.kind : "solo"
    };
    stars.push(star);
    placed.push(pos.clone());
    (series ? seriesList : soloList).push(star);
  }

  const awham = catalog.series.filter((item) => item.kind === "awham");
  const rest = catalog.series.filter((item) => item.kind !== "awham");
  const awhamPoints = [];
  awham.forEach((series, index) => {
    const t = awham.length === 1 ? 0.5 : index / (awham.length - 1);
    const center = new THREE.Vector3(-26 + Math.sin(t * 2.2) * 5, (t - 0.5) * 18, -36 + Math.cos(t * 2) * 4);
    series.entries.forEach((id, entryIndex) => {
      const pos = center.clone();
      if (series.entries.length > 1) pos.y += (entryIndex / (series.entries.length - 1) - 0.5) * 3.2;
      register(catalog.byId[id], pos, series);
      awhamPoints.push(pos.clone());
    });
  });
  for (let i = 0; i < awhamPoints.length - 1; i += 1) {
    lineGroup.add(segment(awhamPoints[i], awhamPoints[i + 1], 0xf0d7a6, 0.7));
  }
  rest.forEach((series, index) => {
    const t = rest.length === 1 ? 0.5 : index / (rest.length - 1);
    const ang = -1.05 + t * 2.15;
    const center = new THREE.Vector3(Math.sin(ang) * (16 + (index % 4) * 6), ((index * 3) % 9) - 4, -28 - (index % 5) * 6);
    const span = 4 + series.entries.length * 0.55;
    const pts = series.entries.map((id, entryIndex) => {
      const u = series.entries.length === 1 ? 0.5 : entryIndex / (series.entries.length - 1);
      const pos = center.clone();
      pos.x += (u - 0.5) * span;
      pos.y += Math.sin(u * Math.PI) * span * 0.22;
      pos.z += (u - 0.5) * 2.2;
      register(catalog.byId[id], pos, series);
      return pos.clone();
    });
    for (let i = 0; i < pts.length - 1; i += 1) {
      const mesh = segment(pts[i], pts[i + 1], 0xb79cff, 0.45);
      mesh.userData.seriesId = series.id;
      mesh.userData.index = i;
      lineGroup.add(mesh);
    }
  });
  const rand = mulberry32(99);
  catalog.verses.filter((verse) => !verse.seriesId).forEach((verse) => {
    let pos = new THREE.Vector3();
    for (let attempt = 0; attempt < 40; attempt += 1) {
      pos = new THREE.Vector3((rand() - 0.35) * 62, (rand() - 0.5) * 24, -22 - rand() * 36);
      if (pos.x < -12) continue;
      if (!placed.some((p) => p.distanceToSquared(pos) < 6)) break;
    }
    register(verse, pos, null);
  });

  function cloud(list, color, size, map) {
    const arr = new Float32Array(list.length * 3);
    list.forEach((star, i) => arr.set([star.home.x, star.home.y, star.home.z], i * 3));
    const pts = makePoints(arr, color, size, map);
    scene.add(pts);
    return { pts, arr, list };
  }
  const seriesCloud = cloud(seriesList, 0xd7c8ff, mobile ? 0.62 : 0.78, sprite);
  const soloCloud = cloud(soloList, 0xfff4d2, mobile ? 1.55 : 2.05, soloSprite);
  soloCloud.pts.material.opacity = 0;
  seriesCloud.pts.material.opacity = 0;

  const pickGeo = new THREE.SphereGeometry(mobile ? 1.45 : 1.05, 8, 6);
  const pick = new THREE.InstancedMesh(pickGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }), stars.length);
  const dummy = new THREE.Object3D();
  function syncPick() {
    stars.forEach((star, i) => {
      dummy.position.copy(star.position);
      dummy.scale.setScalar(star.kind === "solo" ? 1.35 : 1);
      dummy.updateMatrix();
      pick.setMatrixAt(i, dummy.matrix);
    });
    pick.instanceMatrix.needsUpdate = true;
  }
  stars.forEach((star) => { star.position.copy(star.home); });
  syncPick();
  scene.add(pick);

  const logoCount = mobile ? 800 : 1500;
  const logoGeo = new THREE.BufferGeometry();
  const logoPos = new Float32Array(logoCount * 3);
  logoGeo.setAttribute("position", new THREE.BufferAttribute(logoPos, 3));
  const logoMat = new THREE.PointsMaterial({
    map: sprite,
    color: 0xf7f2ff,
    size: 0.05,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const logoPoints = new THREE.Points(logoGeo, logoMat);
  logoPoints.position.set(0, 0.2, -4.2);
  logoPoints.scale.setScalar(0.42);
  camera.add(logoPoints);

  const hole = new THREE.Group();
  const holeCore = new THREE.Mesh(new THREE.SphereGeometry(0.28, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  const holeGlow = new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 14), new THREE.MeshBasicMaterial({
    color: 0x9a44ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  const holeRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.06, 10, 40), new THREE.MeshBasicMaterial({
    color: 0xd9a6ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  holeRing.rotation.x = 1.1;
  hole.add(holeGlow, holeRing, holeCore);
  hole.visible = false;
  hole.position.set(0, 0.2, -4.2);
  camera.add(hole);

  const meteors = [];
  const meteorGroup = new THREE.Group();
  scene.add(meteorGroup);
  let meteorTimer = 2.5;

  function spawnMeteor() {
    if (meteors.length > 2 || mode === "black" || mode === "boot") return;
    const start = new THREE.Vector3((Math.random() - 0.5) * 70, 8 + Math.random() * 16, -20 - Math.random() * 40);
    const vel = new THREE.Vector3(-8 - Math.random() * 10, -4 - Math.random() * 6, -2);
    const count = 10;
    const arr = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      map: sprite, color: 0xfff6ea, size: 0.22, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    meteorGroup.add(pts);
    meteors.push({ pts, arr, start, vel, life: 0, count });
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const clock = new THREE.Clock();
  let rush = 0;
  let suck = 0;
  let onBasmala = () => {};
  const tmp = new THREE.Vector3();

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function applyHome() {
    const cp = Math.cos(pitch);
    camera.position.set(
      Math.sin(yaw) * cp * distance,
      Math.sin(pitch) * distance * 0.55,
      homeTarget.z + Math.cos(yaw) * cp * distance
    );
    camera.lookAt(homeTarget);
    camera.up.set(0, 1, 0);
  }

  function writeCloud(cloud) {
    cloud.list.forEach((star, i) => {
      cloud.arr[i * 3] = star.position.x;
      cloud.arr[i * 3 + 1] = star.position.y;
      cloud.arr[i * 3 + 2] = star.position.z;
    });
    cloud.pts.geometry.attributes.position.needsUpdate = true;
  }

  function restoreHomes() {
    stars.forEach((star) => star.position.copy(star.home));
    bgPos.set(bgBase);
    bgPoints.geometry.attributes.position.needsUpdate = true;
    writeCloud(seriesCloud);
    writeCloud(soloCloud);
    syncPick();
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
    if (mode !== "home") return null;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(pick);
    if (!hits.length) return null;
    return stars[hits[0].instanceId] || null;
  }

  function poseFor(pos) {
    return new THREE.Vector3(pos.x, pos.y + 1.2, pos.z + 7.4);
  }

  function tweenCamera(toPos, toLook, duration) {
    const state = {
      x: camera.position.x, y: camera.position.y, z: camera.position.z,
      lx: homeTarget.x, ly: homeTarget.y, lz: homeTarget.z
    };
    const token = motion;
    return new Promise((resolve) => {
      gsap.to(state, {
        x: toPos.x, y: toPos.y, z: toPos.z,
        lx: toLook.x, ly: toLook.y, lz: toLook.z,
        duration,
        ease: "power2.inOut",
        onUpdate() {
          if (token !== motion) return;
          camera.position.set(state.x, state.y, state.z);
          camera.lookAt(state.lx, state.ly, state.lz);
        },
        onComplete: () => resolve(token === motion)
      });
    });
  }

  async function flyTo(pos) {
    const token = ++motion;
    mode = "fly";
    gsap.killTweensOf(camera.position);
    const back = camera.position.clone().add(camera.position.clone().sub(homeTarget).normalize().multiplyScalar(Math.max(18, distance * 0.9)));
    const backOk = await tweenCamera(back, homeTarget, reduced ? 0.05 : 0.7);
    if (!backOk || token !== motion) return false;
    rush = 1;
    const arrive = poseFor(pos);
    const ok = await tweenCamera(arrive, pos, reduced ? 0.08 : 3.25);
    rush = 0;
    bgPos.set(bgBase);
    bgPoints.geometry.attributes.position.needsUpdate = true;
    if (!ok || token !== motion) return false;
    mode = "verse";
    return true;
  }

  function snapHome() {
    motion += 1;
    gsap.killTweensOf(camera.position);
    rush = 0;
    suck = 0;
    hole.visible = false;
    restoreHomes();
    seriesCloud.pts.material.opacity = 1;
    soloCloud.pts.material.opacity = 1;
    bgPoints.material.opacity = 0.9;
    logoMat.opacity = 1;
    logoPoints.scale.setScalar(0.42);
    nebula.material.uniforms.uOpacity.value = 1;
    lineGroup.visible = true;
    mode = "home";
    applyHome();
  }

  function showField(opacity) {
    seriesCloud.pts.material.opacity = opacity;
    soloCloud.pts.material.opacity = opacity;
    bgPoints.material.opacity = opacity * 0.9;
    lineGroup.visible = opacity > 0.4;
  }

  async function runRebirth() {
    const token = ++motion;
    mode = "boot";
    restoreHomes();
    showField(0);
    logoMat.opacity = 0;
    nebula.material.uniforms.uOpacity.value = 0;
    lineGroup.visible = false;
    hole.visible = false;
    applyHome();
    if (reduced) {
      snapHome();
      return;
    }
    const right = new THREE.Vector3(16, 2, -36);
    const left = new THREE.Vector3(-16, 1, -36);
    const birth = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints([right, left]),
      new THREE.PointsMaterial({ map: soloSprite, color: 0xfff6dd, size: 0.2, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    scene.add(birth);
    birth.geometry.setDrawRange(0, 1);
    birth.material.size = 1.5;
    await new Promise((resolve) => gsap.to(birth.material, { opacity: 1, duration: 0.45, onComplete: resolve }));
    await new Promise((r) => setTimeout(r, 420));
    birth.geometry.setDrawRange(0, 2);
    await new Promise((r) => setTimeout(r, 420));
    const steps = 18;
    for (let s = 1; s <= steps; s += 1) {
      if (token !== motion) { scene.remove(birth); return; }
      bgPoints.material.opacity = (s / steps) * 0.55;
      await new Promise((r) => setTimeout(r, 70));
    }
    const gather = { k: 0 };
    await new Promise((resolve) => gsap.to(gather, {
      k: 1, duration: 1.15, onUpdate() {
        for (let i = 0; i < bgCount; i += 1) {
          bgPos[i * 3] = bgBase[i * 3] * (1 - gather.k);
          bgPos[i * 3 + 1] = bgBase[i * 3 + 1] * (1 - gather.k);
          bgPos[i * 3 + 2] = THREE.MathUtils.lerp(bgBase[i * 3 + 2], homeTarget.z, gather.k);
        }
        bgPoints.geometry.attributes.position.needsUpdate = true;
      },
      onComplete: resolve
    }));
    await new Promise((resolve) => gsap.to(nebula.material.uniforms.uOpacity, { value: 1, duration: 1.3, onComplete: resolve }));
    onBasmala(true);
    await new Promise((r) => setTimeout(r, 1600));
    if (token !== motion) { onBasmala(false); scene.remove(birth); return; }
    onBasmala(false);
    scene.remove(birth);
    birth.geometry.dispose();
    seriesList.forEach((star) => star.position.copy(homeTarget));
    soloList.forEach((star) => star.position.copy(homeTarget));
    writeCloud(seriesCloud);
    writeCloud(soloCloud);
    seriesCloud.pts.material.opacity = 1;
    soloCloud.pts.material.opacity = 1;
    const spread = { k: 0 };
    lineGroup.visible = true;
    await new Promise((resolve) => gsap.to(spread, {
      k: 1, duration: 1.35, ease: "power2.out",
      onUpdate() {
        stars.forEach((star) => star.position.lerpVectors(homeTarget, star.home, spread.k));
        writeCloud(seriesCloud);
        writeCloud(soloCloud);
        syncPick();
      },
      onComplete: resolve
    }));
    bgPos.set(bgBase);
    bgPoints.geometry.attributes.position.needsUpdate = true;
    bgPoints.material.opacity = 0.9;
    logoPoints.scale.setScalar(1.3);
    await new Promise((resolve) => gsap.to(logoMat, { opacity: 1, duration: 0.45, onComplete: resolve }));
    await new Promise((resolve) => gsap.to(logoPoints.scale, { x: 0.42, y: 0.42, z: 0.42, duration: 0.7, onComplete: resolve }));
    if (token !== motion) return;
    mode = "home";
    applyHome();
  }

  async function blackHole() {
    const token = ++motion;
    mode = "black";
    hole.visible = true;
    hole.scale.setScalar(0.2);
    gsap.to(hole.scale, { x: 1.8, y: 1.8, z: 1.8, duration: reduced ? 0.2 : 5, ease: "power1.in" });
    const state = { k: 0 };
    await new Promise((resolve) => gsap.to(state, {
      k: 1,
      duration: reduced ? 0.25 : 5,
      ease: "power2.in",
      onUpdate() {
        suck = state.k;
        hole.getWorldPosition(tmp);
        stars.forEach((star) => star.position.lerp(tmp, 0.04 + state.k * 0.2));
        writeCloud(seriesCloud);
        writeCloud(soloCloud);
        for (let i = 0; i < bgCount; i += 1) {
          bgPos[i * 3] = THREE.MathUtils.lerp(bgBase[i * 3], tmp.x, state.k);
          bgPos[i * 3 + 1] = THREE.MathUtils.lerp(bgBase[i * 3 + 1], tmp.y, state.k);
          bgPos[i * 3 + 2] = THREE.MathUtils.lerp(bgBase[i * 3 + 2], tmp.z, state.k);
        }
        bgPoints.geometry.attributes.position.needsUpdate = true;
        nebula.material.uniforms.uOpacity.value = 1 - state.k;
        logoMat.opacity = 1 - state.k;
      },
      onComplete: resolve
    }));
    if (token !== motion) return false;
    return true;
  }

  resize();
  applyHome();
  renderer.setAnimationLoop(() => {
    if (document.hidden) return;
    const t = clock.getElapsedTime();
    nebula.material.uniforms.uTime.value = t;
    if (mode === "home") applyHome();
    if (soloCloud.pts.material.opacity > 0) {
      soloCloud.pts.material.size = (mobile ? 1.55 : 2.05) * (0.82 + 0.18 * Math.sin(t * 2.3));
    }
    if (hole.visible) holeRing.rotation.z = t * 1.4;
    if (rush > 0) {
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      for (let i = 0; i < bgCount; i += 1) {
        const speed = 6 + (i % 9);
        bgPos[i * 3] = bgBase[i * 3] - forward.x * rush * speed;
        bgPos[i * 3 + 1] = bgBase[i * 3 + 1] - forward.y * rush * speed;
        bgPos[i * 3 + 2] = bgBase[i * 3 + 2] - forward.z * rush * speed;
      }
      bgPoints.geometry.attributes.position.needsUpdate = true;
    }
    meteorTimer -= 1 / 60;
    if (meteorTimer <= 0) {
      spawnMeteor();
      meteorTimer = 4 + Math.random() * 6;
    }
    for (let i = meteors.length - 1; i >= 0; i -= 1) {
      const m = meteors[i];
      m.life += 0.016;
      if (suck > 0) {
        hole.getWorldPosition(tmp);
        m.vel.lerp(tmp.clone().sub(m.start).normalize().multiplyScalar(30), suck);
      }
      if (m.life > 2.4) {
        meteorGroup.remove(m.pts);
        m.pts.geometry.dispose();
        m.pts.material.dispose();
        meteors.splice(i, 1);
        continue;
      }
      for (let k = 0; k < m.count; k += 1) {
        const along = m.life * 18 - k * 0.7;
        m.arr[k * 3] = m.start.x + m.vel.x * along * 0.08;
        m.arr[k * 3 + 1] = m.start.y + m.vel.y * along * 0.08;
        m.arr[k * 3 + 2] = m.start.z + m.vel.z * along * 0.08;
      }
      m.pts.geometry.attributes.position.needsUpdate = true;
      m.pts.material.opacity = m.life < 1.8 ? 0.9 : 0.9 * (1 - (m.life - 1.8) / 0.6);
    }
    renderer.render(scene, camera);
  });

  const awhamCenter = awhamPoints.reduce((acc, p) => acc.add(p), new THREE.Vector3()).multiplyScalar(awhamPoints.length ? 1 / awhamPoints.length : 0);

  return {
    stars,
    awhamCenter,
    resize,
    drag(dx, dy) {
      if (mode !== "home") return;
      yaw -= dx * 0.0052;
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.0032, -0.55, 0.55);
    },
    zoomBy(amount) {
      if (mode !== "home" && mode !== "verse") return;
      distance = THREE.MathUtils.clamp(distance * amount, 14, 80);
      if (mode === "home") applyHome();
    },
    setGyro(gamma, beta) {
      if (mode !== "home") return;
      yaw = THREE.MathUtils.clamp(gamma / 38, -1.35, 1.35);
      pitch = THREE.MathUtils.clamp((beta - 42) / 55, -0.5, 0.45);
    },
    project,
    projectVec,
    pickAt,
    setBasmala(fn) { onBasmala = fn; },
    setLogo(image) {
      logoPos.set(sampleLogo(image, logoCount));
      logoGeo.attributes.position.needsUpdate = true;
    },
    flyTo,
    snapHome,
    runRebirth,
    blackHole,
    mode: () => mode,
    ready() { mode = "home"; applyHome(); }
  };
}
