const BASE = document.body.dataset.base || "/tafsir";
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function fold(value) {
  return String(value || "")
    .replace(/\u0670/g, "ا")
    .replace(/[\u064B-\u065F\u0640\u06D6-\u06ED]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/\u0649/g, "ي")
    .replace(/\u06CC/g, "ي")
    .replace(/\u06D2/g, "ي")
    .replace(/\u0624/g, "و")
    .replace(/\u0626/g, "ي")
    .replace(/\u06A9/g, "ك")
    .replace(/\u0629/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

function arNum(value) {
  return String(value).replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[digit]);
}

function setupSky() {
  const canvas = document.getElementById("stars");
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { alpha: true });
  const orbs = [...document.querySelectorAll(".orb")];
  let stars = [];
  let running = false;
  let width = 0;
  let height = 0;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = width < 720 ? 72 : 130;
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 1.25 + 0.25,
      a: Math.random() * 0.55 + 0.2,
      tw: Math.random() * Math.PI * 2,
      s: Math.random() * 0.18 + 0.03,
      gold: Math.random() > 0.9
    }));
  }

  function draw(time) {
    ctx.clearRect(0, 0, width, height);
    for (const star of stars) {
      if (!reduce) {
        star.y -= star.s * 0.12;
        if (star.y < -2) star.y = height + 2;
      }
      const alpha = reduce ? star.a : star.a * (0.62 + 0.38 * Math.sin(time * 0.001 * (0.6 + star.s) + star.tw));
      ctx.fillStyle = star.gold ? `rgba(240, 215, 166, ${alpha})` : `rgba(252, 244, 223, ${alpha})`;
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function frame(time) {
    draw(time);
    if (reduce || document.hidden) {
      running = false;
      return;
    }
    requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true;
    requestAnimationFrame(frame);
  }

  resize();
  if (reduce) draw(0);
  else start();

  window.addEventListener("resize", () => {
    resize();
    if (reduce) draw(0);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !reduce) start();
  });

  if (!reduce) {
    let ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        orbs.forEach((orb, index) => {
          const speed = 0.04 + index * 0.035;
          orb.style.transform = `translate3d(0, ${y * speed}px, 0)`;
        });
        ticking = false;
      });
    }, { passive: true });
  }
}

function setupChrome() {
  const header = document.querySelector(".site-header");
  const bar = document.getElementById("progress");
  if (!header && !bar) return;
  const onScroll = () => {
    if (header) header.classList.toggle("is-scrolled", window.scrollY > 8);
    if (!bar) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const progress = max > 0 ? window.scrollY / max : 0;
    bar.style.transform = `scaleX(${Math.max(0, Math.min(1, progress))})`;
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });
}

function setupFilter() {
  const input = document.getElementById("q");
  const select = document.getElementById("surah-filter");
  const count = document.getElementById("result-count");
  const empty = document.getElementById("empty");
  const clear = document.getElementById("clear");
  if (!input || !select) return;

  const items = [...document.querySelectorAll("#exhibition .exhibit, #exhibition a.card")];

  function apply() {
    const surah = select.value;
    const query = fold(input.value);
    let shown = 0;
    for (const item of items) {
      const surahs = (item.dataset.surahs || item.dataset.surah || "").split(/\s+/).filter(Boolean);
      const matchesSurah = !surah || surahs.includes(surah);
      const matchesQuery = !query || (item.dataset.q || "").includes(query);
      const visible = matchesSurah && matchesQuery;
      item.hidden = !visible;
      if (visible) shown += 1;
    }
    document.querySelectorAll(".card-run").forEach((run) => {
      run.hidden = ![...run.querySelectorAll("a.card")].some((card) => !card.hidden);
    });
    if (empty) empty.hidden = shown !== 0;
    if (count) count.textContent = `${arNum(shown)} من ${arNum(items.length)}`;
    if (clear) clear.hidden = !surah && !input.value.trim();
  }

  input.addEventListener("input", apply);
  select.addEventListener("change", apply);
  clear?.addEventListener("click", () => {
    input.value = "";
    select.value = "";
    apply();
    input.focus();
  });
  apply();
}

function setupLightbox() {
  const dialog = document.getElementById("lightbox");
  const gallery = document.getElementById("exhibition");
  if (!dialog || !gallery) return;

  const closeBtn = document.getElementById("lb-close");
  const prevBtn = document.getElementById("lb-prev");
  const nextBtn = document.getElementById("lb-next");
  const copyBtn = document.getElementById("lb-copy");
  const plate = document.getElementById("lb-plate");
  const title = document.getElementById("lb-title");
  const tafsir = document.getElementById("lb-tafsir");
  const figure = document.getElementById("lb-figure");
  const image = document.getElementById("lb-img");
  const pageLink = document.getElementById("lb-page");
  const homeTitle = document.title;
  let currentId = null;
  let opener = null;
  let ignoreClose = false;

  function cardById(id) {
    return document.getElementById(`card-${id}`);
  }

  function sequence(id) {
    const visible = [...gallery.querySelectorAll("a.card")].filter((card) => !card.hidden);
    if (visible.some((card) => card.dataset.id === id)) return visible;
    return [...gallery.querySelectorAll("a.card")];
  }

  function render(id) {
    const card = cardById(id);
    if (!card) return false;
    currentId = id;
    const sourcePlate = card.querySelector(".plate");
    const sourceVerse = card.querySelector(".qtext");
    const sourceTafsir = card.querySelector(".excerpt");
    const sourceImage = card.querySelector("img");
    plate.innerHTML = sourcePlate ? sourcePlate.innerHTML : "";
    title.replaceChildren();
    const open = document.createElement("span");
    open.className = "orn";
    open.setAttribute("aria-hidden", "true");
    open.textContent = "﴿";
    const text = document.createElement("span");
    text.className = "qtext";
    text.textContent = sourceVerse ? sourceVerse.textContent : "";
    const close = document.createElement("span");
    close.className = "orn";
    close.setAttribute("aria-hidden", "true");
    close.textContent = "﴾";
    title.classList.toggle("quran-long", (sourceVerse?.textContent || "").length > 160);
    title.append(open, text, close);
    const tafsirText = sourceTafsir ? sourceTafsir.textContent.trim() : "";
    tafsir.textContent = tafsirText;
    tafsir.hidden = !tafsirText;
    tafsir.lang = card.dataset.lang || "ar";
    if (sourceImage) {
      image.src = sourceImage.dataset.full || sourceImage.currentSrc || sourceImage.src;
      image.width = sourceImage.width;
      image.height = sourceImage.height;
      figure.hidden = false;
    } else {
      image.removeAttribute("src");
      figure.hidden = true;
    }
    pageLink.href = card.getAttribute("href");
    const cards = sequence(id);
    const index = cards.findIndex((item) => item.dataset.id === id);
    prevBtn.disabled = index <= 0;
    nextBtn.disabled = index === -1 || index >= cards.length - 1;
    const surah = card.querySelector(".surah-name")?.textContent || "";
    const ayah = card.querySelector(".ayah-name")?.textContent || "";
    dialog.setAttribute("aria-label", `${surah}، ${ayah}`);
    document.title = `${surah} · ${ayah} — تَفَسَر`;
    return true;
  }

  function open(id, source) {
    if (!render(id)) return;
    opener = source || cardById(id);
    if (!dialog.open) dialog.showModal();
    document.body.classList.add("lock");
    closeBtn.focus();
  }

  function hide() {
    document.body.classList.remove("lock");
    document.title = homeTitle;
    currentId = null;
    if (!dialog.open) return;
    ignoreClose = true;
    dialog.close();
    ignoreClose = false;
    if (opener) opener.focus();
  }

  function parseHash() {
    const hash = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (hash.startsWith("/series/")) return { kind: "series", id: hash.slice("/series/".length).split(/[/?#]/)[0] };
    if (hash.startsWith("series-")) return { kind: "series", id: hash.slice("series-".length) };
    if (hash.startsWith("/verse/")) return { kind: "verse", id: hash.slice("/verse/".length).split(/[/?#]/)[0] };
    if (hash.startsWith("verse-")) return { kind: "verse", id: hash.slice("verse-".length) };
    return null;
  }

  function scrollToId(elementId) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }

  function applyRoute() {
    const route = parseHash();
    if (!route) {
      hide();
      return;
    }
    if (route.kind === "series") {
      hide();
      scrollToId(`series-${route.id}`);
      return;
    }
    const card = cardById(route.id);
    if (card) {
      open(route.id);
      return;
    }
    hide();
    scrollToId(`verse-${route.id}`);
  }

  function step(delta) {
    if (!currentId) return;
    const cards = sequence(currentId);
    const index = cards.findIndex((item) => item.dataset.id === currentId);
    const next = cards[index + delta];
    if (!next) return;
    history.replaceState(null, "", `#/verse/${encodeURIComponent(next.dataset.id)}`);
    render(next.dataset.id);
  }

  gallery.addEventListener("click", (event) => {
    const card = event.target.closest("a.card");
    if (!card) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const id = card.dataset.id;
    opener = card;
    if (parseHash()?.kind === "verse" && parseHash()?.id === id) open(id, card);
    else location.hash = `#/verse/${encodeURIComponent(id)}`;
  });

  closeBtn.addEventListener("click", () => {
    if (parseHash()) history.back();
    else hide();
  });

  prevBtn.addEventListener("click", () => step(-1));
  nextBtn.addEventListener("click", () => step(1));

  copyBtn.addEventListener("click", async () => {
    if (!currentId) return;
    const url = `${location.origin}${BASE}/verse/${encodeURIComponent(currentId)}/`;
    try {
      await navigator.clipboard.writeText(url);
      copyBtn.textContent = "تم النسخ";
    } catch {
      copyBtn.textContent = url;
    }
    window.setTimeout(() => {
      copyBtn.textContent = "نسخ الرابط";
    }, 1800);
  });

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (parseHash()) history.back();
    else hide();
  });

  dialog.addEventListener("close", () => {
    if (ignoreClose) return;
    document.body.classList.remove("lock");
    document.title = homeTitle;
    if (opener) opener.focus();
  });

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeBtn.click();
  });

  document.addEventListener("keydown", (event) => {
    if (!dialog.open) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      step(-1);
    }
  });

  let touchX = null;
  dialog.addEventListener("touchstart", (event) => {
    touchX = event.changedTouches[0].clientX;
  }, { passive: true });
  dialog.addEventListener("touchend", (event) => {
    if (touchX == null) return;
    const delta = event.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(delta) < 50) return;
    step(delta < 0 ? 1 : -1);
  }, { passive: true });

  window.addEventListener("hashchange", applyRoute);
  applyRoute();
}

function nearestSlide(track) {
  const slides = [...track.querySelectorAll(".reel-slide")];
  const root = track.getBoundingClientRect();
  const pivot = root.left + root.width / 2;
  let best = 0;
  let bestDist = Infinity;
  slides.forEach((slide, index) => {
    const rect = slide.getBoundingClientRect();
    const dist = Math.abs(rect.left + rect.width / 2 - pivot);
    if (dist < bestDist) {
      best = index;
      bestDist = dist;
    }
  });
  return best;
}

function setupReels() {
  document.querySelectorAll(".reel").forEach((reel) => {
    const track = reel.querySelector(".reel-track");
    const slides = [...reel.querySelectorAll(".reel-slide")];
    const status = reel.querySelector(".reel-status");
    const prev = reel.querySelector(".reel-prev");
    const next = reel.querySelector(".reel-next");
    const dots = [...reel.querySelectorAll(".reel-dot")];
    if (!track || slides.length < 2) return;

    function paint(index) {
      if (status) status.textContent = `${arNum(index + 1)} / ${arNum(slides.length)}`;
      if (prev) prev.disabled = index <= 0;
      if (next) next.disabled = index >= slides.length - 1;
      dots.forEach((dot, dotIndex) => {
        if (dotIndex === index) dot.setAttribute("aria-current", "true");
        else dot.removeAttribute("aria-current");
      });
    }

    function go(index) {
      const nextIndex = Math.max(0, Math.min(slides.length - 1, index));
      slides[nextIndex].scrollIntoView({ behavior: reduce ? "auto" : "smooth", inline: "center", block: "nearest" });
      paint(nextIndex);
    }

    track.addEventListener("scroll", () => paint(nearestSlide(track)), { passive: true });
    prev?.addEventListener("click", () => go(nearestSlide(track) - 1));
    next?.addEventListener("click", () => go(nearestSlide(track) + 1));
    dots.forEach((dot) => dot.addEventListener("click", () => go(Number(dot.dataset.i))));
    reel.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        go(nearestSlide(track) + 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        go(nearestSlide(track) - 1);
      }
    });
    paint(0);
  });
}

function setupCine() {
  document.querySelectorAll(".cine").forEach((cine) => {
    const slides = [...cine.querySelectorAll(".cine-slide")];
    const sticky = cine.querySelector(".cine-sticky");
    const status = cine.querySelector(".reel-status");
    const prev = cine.querySelector(".reel-prev");
    const next = cine.querySelector(".reel-next");
    if (slides.length < 2 || !sticky) return;
    const live = !reduce;
    if (live) cine.classList.add("is-live");
    let current = 0;

    function headerOffset() {
      return document.querySelector(".site-header")?.offsetHeight || 64;
    }

    function paint(index) {
      current = index;
      slides.forEach((slide, slideIndex) => slide.classList.toggle("is-on", slideIndex === index));
      if (status) status.textContent = `${arNum(index + 1)} / ${arNum(slides.length)}`;
      if (prev) prev.disabled = index <= 0;
      if (next) next.disabled = index >= slides.length - 1;
    }

    function go(index) {
      const nextIndex = Math.max(0, Math.min(slides.length - 1, index));
      if (!live) {
        slides[nextIndex].scrollIntoView({ behavior: "auto", block: "center" });
        paint(nextIndex);
        return;
      }
      const total = Math.max(cine.offsetHeight - sticky.offsetHeight, 1);
      const start = cine.getBoundingClientRect().top + window.scrollY - headerOffset();
      window.scrollTo({ top: start + (total * nextIndex) / slides.length + 2, behavior: "smooth" });
    }

    function onScroll() {
      if (!live) return;
      const total = Math.max(cine.offsetHeight - sticky.offsetHeight, 1);
      const passed = Math.min(Math.max(headerOffset() - cine.getBoundingClientRect().top, 0), total);
      paint(Math.min(slides.length - 1, Math.floor((passed / total) * slides.length)));
    }

    prev?.addEventListener("click", () => go(current - 1));
    next?.addEventListener("click", () => go(current + 1));
    paint(0);
    if (live) {
      onScroll();
      window.addEventListener("scroll", () => requestAnimationFrame(onScroll), { passive: true });
    }
  });
}

function setupZoom() {
  const zoom = document.getElementById("zoom");
  if (!zoom) return;
  const image = zoom.querySelector("img");
  const close = zoom.querySelector("button");
  document.addEventListener("click", (event) => {
    const source = event.target.closest(".reel-slide img, .cine-slide img");
    if (!source || zoom.open) return;
    image.src = source.dataset.full || source.currentSrc || source.src;
    image.alt = source.alt || "";
    zoom.showModal();
  });
  close?.addEventListener("click", () => zoom.close());
  zoom.addEventListener("click", (event) => {
    if (event.target === zoom) zoom.close();
  });
}

setupSky();
setupChrome();
setupFilter();
setupLightbox();
setupReels();
setupCine();
setupZoom();
