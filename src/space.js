import * as THREE from "three";
import gsap from "gsap";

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

function makeSprite() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.28, "rgba(255,255,255,0.55)");
  g.addColorStop(0.62, "rgba(255,255,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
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
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    lum[i] = pixels[i * 4] * 0.25 + pixels[i * 4 + 1] * 0.55 + pixels[i * 4 + 2] * 0.2;
  }
  const pts = [];
  const rad = 5;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (x < w * 0.07 || x > w * 0.93 || y < h * 0.16 || y > h * 0.84) continue;
      let sum = 0;
      let samples = 0;
      for (let yy = Math.max(0, y - rad); yy <= Math.min(h - 1, y + rad); yy += 2) {
        for (let xx = Math.max(0, x - rad); xx <= Math.min(w - 1, x + rad); xx += 2) {
          sum += lum[yy * w + xx];
          samples += 1;
        }
      }
      if (lum[y * w + x] > sum / samples + 14 && lum[y * w + x] > 80) pts.push([x, y]);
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

export function createSky(canvas, options) {
  const mobile = options.mobile;
  const reduced = options.reduced;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 1);
  renderer.setPixelRatio(options.dpr);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400);
  scene.add(camera);

  let lensStrength = 0;
  const lensRT = new THREE.WebGLRenderTarget(2, 2);
  const lensScene = new THREE.Scene();
  const lensCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const lensMat = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: lensRT.texture }, uStrength: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `
      varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uStrength;
      void main(){
        vec2 d = vUv - vec2(0.5);
        float warp = uStrength * 0.045 / (dot(d, d) + 0.018);
        gl_FragColor = texture2D(tDiffuse, clamp(vUv - d * warp, 0.001, 0.999));
      }`
  });
  lensScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lensMat));

  const sprite = makeSprite();
  const nebula = new THREE.Mesh(
    new THREE.SphereGeometry(90, mobile ? 20 : 28, mobile ? 14 : 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      transparent: true,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uMood: { value: 0 } },
      vertexShader: "varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `
        varying vec3 vPos; uniform float uTime; uniform float uOpacity; uniform float uMood;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
        float noise(vec3 p){
          vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
        }
        float fbm(vec3 p){ float v=0.0; float a=0.5; for(int i=0;i<4;i++){ v+=a*noise(p); p=p*2.02+3.1; a*=0.5;} return v; }
        void main(){
          vec3 p = normalize(vPos);
          float n = fbm(p * 2.3 + vec3(uTime * 0.012, uTime * 0.008, 0.0));
          vec3 purple = mix(vec3(0.05, 0.08, 0.28), vec3(0.42, 0.12, 0.58), n);
          vec3 red = mix(vec3(0.02, 0.0, 0.0), vec3(0.62, 0.04, 0.05), n);
          vec3 col = mix(purple, red, uMood);
          gl_FragColor = vec4(col, uOpacity * (0.45 + n));
        }`
    })
  );
  scene.add(nebula);

  const bgCount = mobile ? 900 : 2400;
  const bgRand = mulberry32(7);
  const bgBase = new Float32Array(bgCount * 3);
  const bgPos = new Float32Array(bgCount * 3);
  for (let i = 0; i < bgCount; i += 1) {
    const r = 18 + bgRand() * 70;
    const theta = bgRand() * Math.PI * 2;
    const phi = Math.acos(2 * bgRand() - 1);
    bgBase[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    bgBase[i * 3 + 1] = r * Math.cos(phi);
    bgBase[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  bgPos.set(bgBase);
  const bgGeo = new THREE.BufferGeometry();
  bgGeo.setAttribute("position", new THREE.BufferAttribute(bgPos, 3));
  const bgMat = new THREE.PointsMaterial({
    map: sprite, color: 0xf4efe4, size: mobile ? 0.16 : 0.22, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const bgPoints = new THREE.Points(bgGeo, bgMat);
  scene.add(bgPoints);

  const starGeo = new THREE.BufferGeometry();
  const starMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: sprite } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aSize; attribute vec3 aColor; varying vec3 vColor;
      void main(){
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (280.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D uMap; varying vec3 vColor;
      void main(){
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a < 0.04) discard;
        gl_FragColor = vec4(vColor, 1.0) * tex;
      }`
  });
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);
  const cloudGroup = new THREE.Group();
  scene.add(cloudGroup);
  const holeGroup = new THREE.Group();
  scene.add(holeGroup);

  const logoCount = mobile ? 700 : 1300;
  const logoGeo = new THREE.BufferGeometry();
  const logoPos = new Float32Array(logoCount * 3);
  logoGeo.setAttribute("position", new THREE.BufferAttribute(logoPos, 3));
  const logoMat = new THREE.PointsMaterial({
    map: sprite, color: 0xf7f2ff, size: 0.055, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const logoPoints = new THREE.Points(logoGeo, logoMat);
  logoPoints.position.set(0, 0.15, -4.3);
  logoPoints.scale.setScalar(0.62);
  camera.add(logoPoints);

  const scriptGroup = new THREE.Group();
  camera.add(scriptGroup);
  const hole = new THREE.Mesh(new THREE.SphereGeometry(0.34, 28, 20), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  hole.visible = false;
  hole.position.set(0, 0.1, -4.5);
  camera.add(hole);

  let yaw = 0.15;
  let pitch = 0.18;
  let distance = 34;
  const target = new THREE.Vector3(0, 0.4, 0);
  let control = "boot";
  let motion = 0;
  const clock = new THREE.Clock();
  let meteor = null;

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    const pr = renderer.getPixelRatio();
    lensRT.setSize(Math.max(2, Math.floor(w * pr)), Math.max(2, Math.floor(h * pr)));
  }

  function applyOrbit() {
    const cp = Math.cos(pitch);
    camera.position.set(
      target.x + Math.sin(yaw) * cp * distance,
      target.y + Math.sin(pitch) * distance * 0.72,
      target.z + Math.cos(yaw) * cp * distance
    );
    camera.lookAt(target);
  }

  function fillStars(list) {
    const n = list.length;
    const pos = new Float32Array(Math.max(1, n) * 3);
    const col = new Float32Array(Math.max(1, n) * 3);
    const size = new Float32Array(Math.max(1, n));
    list.forEach((star, i) => {
      pos[i * 3] = star.x;
      pos[i * 3 + 1] = star.y;
      pos[i * 3 + 2] = star.z;
      col[i * 3] = star.r;
      col[i * 3 + 1] = star.g;
      col[i * 3 + 2] = star.b;
      size[i] = star.size;
    });
    starGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    starGeo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    starGeo.setDrawRange(0, n);
  }

  function clearGroup(group) {
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      if (child.material) child.material.dispose();
    }
  }

  function setClouds(list) {
    clearGroup(cloudGroup);
    for (const cloud of list) {
      const material = new THREE.SpriteMaterial({
        map: sprite, color: cloud.color, transparent: true, opacity: cloud.opacity, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const orb = new THREE.Sprite(material);
      orb.position.set(cloud.x, cloud.y, cloud.z);
      orb.scale.setScalar(cloud.scale);
      cloudGroup.add(orb);
    }
  }

  function setHoles(list) {
    clearGroup(holeGroup);
    for (const item of list) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      mesh.position.set(item.x, item.y, item.z);
      mesh.scale.setScalar(item.scale || 1);
      holeGroup.add(mesh);
    }
  }

  function paint(list) {
    if (!starGeo.getAttribute("aColor")) return;
    const col = starGeo.getAttribute("aColor").array;
    const size = starGeo.getAttribute("aSize").array;
    list.forEach((star, i) => {
      col[i * 3] = star.r;
      col[i * 3 + 1] = star.g;
      col[i * 3 + 2] = star.b;
      size[i] = star.size;
    });
    starGeo.getAttribute("aColor").needsUpdate = true;
    starGeo.getAttribute("aSize").needsUpdate = true;
  }

  function project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-v.y * 0.5 + 0.5) * canvas.clientHeight,
      behind: v.z > 1
    };
  }

  function clearScript() {
    while (scriptGroup.children.length) {
      const pts = scriptGroup.children[0];
      scriptGroup.remove(pts);
      pts.geometry.dispose();
      pts.material.dispose();
    }
  }

  function phraseTargets(text, yOffset) {
    const w = mobile ? 720 : 980;
    const h = 200;
    const raster = document.createElement("canvas");
    raster.width = w;
    raster.height = h;
    const ctx = raster.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#fff";
    ctx.font = `600 ${mobile ? 72 : 92}px "Noto Naskh Arabic", "Scheherazade New", serif`;
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2);
    const image = ctx.getImageData(0, 0, w, h);
    const found = [];
    const step = mobile ? 3 : 2;
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        if (image.data[(y * w + x) * 4 + 3] > 40) found.push(x, y);
      }
    }
    const count = mobile ? 360 : 760;
    const to = new Float32Array(count * 3);
    const from = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const at = found.length ? (i * 2) % found.length : 0;
      const px = found.length ? found[at] : w / 2;
      const py = found.length ? found[at + 1] : h / 2;
      to[i * 3] = (px / w - 0.5) * 4.4;
      to[i * 3 + 1] = yOffset + (0.5 - py / h) * 0.95;
      to[i * 3 + 2] = -4.3;
      const r = 2.4 + Math.random() * 5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      from[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      from[i * 3 + 1] = r * Math.cos(phi);
      from[i * 3 + 2] = -4 + (Math.random() - 0.5);
    }
    return { from, to, count };
  }

  function addPhrase(text, yOffset, assembled) {
    const { from, to, count } = phraseTargets(text, yOffset);
    const pos = new Float32Array(assembled ? to : from);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: sprite, color: 0xfff8ea, size: 0.03, transparent: true, opacity: assembled ? 1 : 0, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(geo, mat);
    scriptGroup.add(pts);
    return { pts, pos, from, to, count };
  }

  async function formLine(text, yOffset) {
    if (document.fonts && document.fonts.ready) await document.fonts.ready.catch(() => {});
    const cloud = addPhrase(text, yOffset, false);
    const state = { k: 0 };
    await new Promise((resolve) => gsap.to(state, {
      k: 1, duration: reduced ? 0.2 : 1.45, ease: "power2.inOut",
      onUpdate() {
        for (let i = 0; i < cloud.count; i += 1) {
          cloud.pos[i * 3] = THREE.MathUtils.lerp(cloud.from[i * 3], cloud.to[i * 3], state.k);
          cloud.pos[i * 3 + 1] = THREE.MathUtils.lerp(cloud.from[i * 3 + 1], cloud.to[i * 3 + 1], state.k);
          cloud.pos[i * 3 + 2] = THREE.MathUtils.lerp(cloud.from[i * 3 + 2], cloud.to[i * 3 + 2], state.k);
        }
        cloud.pts.geometry.attributes.position.needsUpdate = true;
        cloud.pts.material.opacity = Math.min(1, 0.2 + state.k);
      },
      onComplete: resolve
    }));
  }

  async function shatterLines(lines) {
    clearScript();
    const clouds = lines.map((text, index) => addPhrase(text, index === 0 ? 0.4 : -0.32, true));
    const state = { k: 0 };
    await new Promise((resolve) => gsap.to(state, {
      k: 1, duration: reduced ? 0.15 : 1.05, ease: "power2.in",
      onUpdate() {
        clouds.forEach((cloud) => {
          for (let i = 0; i < cloud.count; i += 1) {
            cloud.pos[i * 3] = cloud.to[i * 3] + cloud.from[i * 3] * state.k;
            cloud.pos[i * 3 + 1] = cloud.to[i * 3 + 1] + cloud.from[i * 3 + 1] * state.k * 0.5;
            cloud.pos[i * 3 + 2] = cloud.to[i * 3 + 2] - state.k * 2.2;
          }
          cloud.pts.geometry.attributes.position.needsUpdate = true;
          cloud.pts.material.opacity = 1 - state.k;
        });
      },
      onComplete: resolve
    }));
    clearScript();
  }

  function prepareIntro() {
    motion += 1;
    control = "boot";
    lensStrength = 0;
    hole.visible = false;
    clearScript();
    clearGroup(cloudGroup);
    clearGroup(holeGroup);
    fillStars([]);
    bgPos.set(bgBase);
    bgGeo.attributes.position.needsUpdate = true;
    bgGeo.setDrawRange(0, 0);
    bgMat.opacity = 0;
    logoMat.opacity = 0;
    nebula.material.uniforms.uOpacity.value = 0;
    nebula.material.uniforms.uMood.value = 0;
    nebula.scale.setScalar(1);
    camera.position.set(0, 0.4, 8);
    camera.lookAt(0, 0.2, 0);
    renderer.setClearColor(0x000000, 1);
  }

  async function revealSky() {
    const token = motion;
    if (reduced) {
      bgGeo.setDrawRange(0, bgCount);
      bgMat.opacity = 0.85;
      return token === motion;
    }
    const start = performance.now();
    let shown = 0;
    while (shown < bgCount) {
      if (token !== motion) return false;
      const t = Math.min(1, (performance.now() - start) / 3200);
      shown = Math.min(bgCount, Math.max(shown + 1, Math.floor(t * t * t * bgCount)));
      bgGeo.setDrawRange(0, Math.max(1, shown));
      bgMat.opacity = 0.88;
      await new Promise((r) => setTimeout(r, 28));
    }
    return token === motion;
  }

  async function showStarLogo() {
    const token = motion;
    logoPoints.scale.setScalar(1.15);
    const fade = { k: 0 };
    await new Promise((resolve) => gsap.to(fade, {
      k: 1, duration: reduced ? 0.15 : 1.05, ease: "power2.out",
      onUpdate() {
        logoMat.opacity = fade.k;
        logoPoints.scale.setScalar(THREE.MathUtils.lerp(1.15, 0.62, fade.k));
        nebula.material.uniforms.uOpacity.value = fade.k * 0.72;
      },
      onComplete: resolve
    }));
    return token === motion;
  }

  function home() {
    control = "orbit";
    yaw = 0.2;
    pitch = 0.22;
    distance = 36;
    target.set(0, 0.6, 0);
    applyOrbit();
  }

  function flyTo(x, y, z, dist) {
    const token = ++motion;
    control = "tween";
    const from = { x: target.x, y: target.y, z: target.z, d: distance };
    return new Promise((resolve) => gsap.to(from, {
      x, y, z, d: dist, duration: reduced ? 0.2 : 1.15, ease: "power2.inOut",
      onUpdate() {
        if (token !== motion) return;
        target.set(from.x, from.y, from.z);
        distance = from.d;
        applyOrbit();
      },
      onComplete() {
        if (token === motion) control = "orbit";
        resolve(token === motion);
      }
    }));
  }

  async function blackHole() {
    const token = ++motion;
    control = "tween";
    logoMat.opacity = 0;
    const mood = nebula.material.uniforms.uMood;
    await new Promise((resolve) => gsap.to(mood, { value: 1, duration: reduced ? 0.15 : 1.5, onComplete: resolve }));
    if (token !== motion) return false;
    hole.visible = true;
    hole.scale.setScalar(0.05);
    gsap.to(hole.scale, { x: 1.7, y: 1.7, z: 1.7, duration: reduced ? 0.2 : 4.2, ease: "power1.in" });
    const state = { k: 0 };
    const starAttr = starGeo.getAttribute("position");
    const baseStars = starAttr ? starAttr.array.slice(0) : new Float32Array();
    await new Promise((resolve) => gsap.to(state, {
      k: 1, duration: reduced ? 0.25 : 4.4, ease: "power2.in",
      onUpdate() {
        lensStrength = state.k * 0.8;
        const dest = new THREE.Vector3();
        hole.getWorldPosition(dest);
        if (starAttr) {
          for (let i = 0; i < baseStars.length; i += 3) {
            starAttr.array[i] = THREE.MathUtils.lerp(baseStars[i], dest.x, state.k);
            starAttr.array[i + 1] = THREE.MathUtils.lerp(baseStars[i + 1], dest.y, state.k);
            starAttr.array[i + 2] = THREE.MathUtils.lerp(baseStars[i + 2], dest.z, state.k);
          }
          starAttr.needsUpdate = true;
        }
        for (let i = 0; i < bgCount; i += 1) {
          bgPos[i * 3] = THREE.MathUtils.lerp(bgBase[i * 3], dest.x, state.k);
          bgPos[i * 3 + 1] = THREE.MathUtils.lerp(bgBase[i * 3 + 1], dest.y, state.k);
          bgPos[i * 3 + 2] = THREE.MathUtils.lerp(bgBase[i * 3 + 2], dest.z, state.k);
        }
        bgGeo.attributes.position.needsUpdate = true;
        nebula.material.uniforms.uOpacity.value = 0.72 * (1 - state.k);
        cloudGroup.children.forEach((orb) => { orb.material.opacity *= 0.92; });
      },
      onComplete: resolve
    }));
    if (token !== motion) return false;
    hole.visible = false;
    lensStrength = 0;
    clearGroup(cloudGroup);
    clearGroup(holeGroup);
    fillStars([]);
    bgMat.opacity = 0;
    nebula.material.uniforms.uOpacity.value = 0;
    renderer.setClearColor(0x000000, 1);
    return true;
  }

  function launchMeteor(from, to) {
    const count = 14;
    const pos = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: sprite, color: 0xfff1c9, size: 0.35, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    meteor = { pts, pos, from: from.clone(), to: to.clone(), life: 0 };
    return new Promise((resolve) => { meteor.done = resolve; });
  }

  resize();
  renderer.setAnimationLoop(() => {
    if (document.hidden) return;
    const t = clock.getElapsedTime();
    nebula.material.uniforms.uTime.value = t;
    if (control === "orbit") applyOrbit();
    if (meteor) {
      meteor.life += reduced ? 0.08 : 0.012;
      const k = Math.min(1, meteor.life);
      for (let i = 0; i < 14; i += 1) {
        const trail = Math.max(0, k - i * 0.035);
        meteor.pos[i * 3] = THREE.MathUtils.lerp(meteor.from.x, meteor.to.x, trail);
        meteor.pos[i * 3 + 1] = THREE.MathUtils.lerp(meteor.from.y, meteor.to.y, trail);
        meteor.pos[i * 3 + 2] = THREE.MathUtils.lerp(meteor.from.z, meteor.to.z, trail);
      }
      meteor.pts.geometry.attributes.position.needsUpdate = true;
      if (k >= 1) {
        scene.remove(meteor.pts);
        meteor.pts.geometry.dispose();
        meteor.pts.material.dispose();
        const done = meteor.done;
        meteor = null;
        if (done) done();
      }
    }
    if (lensStrength > 0.01) {
      renderer.setRenderTarget(lensRT);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      lensMat.uniforms.uStrength.value = lensStrength;
      renderer.render(lensScene, lensCam);
    } else renderer.render(scene, camera);
  });

  return {
    resize,
    drag(dx, dy) {
      if (control !== "orbit") return;
      yaw -= dx * 0.005;
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.0032, -0.6, 0.7);
    },
    zoom(amount) {
      if (control !== "orbit") return;
      distance = THREE.MathUtils.clamp(distance * amount, 8, 90);
    },
    prepareIntro,
    revealSky,
    showStarLogo,
    home,
    flyTo,
    setWorld(world) {
      fillStars(world.stars);
      setClouds(world.clouds);
      setHoles(world.holes || []);
    },
    paint,
    setAtmosphere(opacity, mood = 0) {
      nebula.material.uniforms.uOpacity.value = opacity;
      nebula.material.uniforms.uMood.value = mood;
      bgMat.opacity = Math.min(0.9, opacity + 0.25);
      bgGeo.setDrawRange(0, bgCount);
    },
    project,
    setLogo(image) {
      logoPos.set(sampleLogo(image, logoCount));
      logoGeo.attributes.position.needsUpdate = true;
    },
    showLogo(opacity) { logoMat.opacity = opacity; },
    blackHole,
    formLine,
    shatterLines,
    hideScript: clearScript,
    launchMeteor,
    stop() { motion += 1; }
  };
}
