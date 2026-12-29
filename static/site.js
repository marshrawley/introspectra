/* Introspectra: the one enhancement script (D18). Optional by design: every page is complete
   without it, and help.html never loads it. No dependencies, no network requests, no storage,
   no tracking. Motion is slow, eased and interruptible, and stops for prefers-reduced-motion. */
(() => {
  "use strict";
  const doc = document;
  const $ = (s, el = doc) => el.querySelector(s);
  const $$ = (s, el = doc) => [...el.querySelectorAll(s)];
  const RM = matchMedia("(prefers-reduced-motion: reduce)");
  let still = RM.matches;
  if (RM.addEventListener) RM.addEventListener("change", (e) => { still = e.matches; });
  const raf = (f) => requestAnimationFrame(f);
  const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

  // ------------------------------------------------------------ fragments open their <details>
  function openTo(id) {
    const el = id && doc.getElementById(id);
    if (!el) return null;
    for (let p = el; p; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true;
    return el;
  }
  const hashId = () => { try { return decodeURIComponent(location.hash.slice(1)); } catch { return ""; } };

  // ------------------------------------------------------------ reveal what is below the fold
  function reveal() {
    if (still || !("IntersectionObserver" in window)) return;
    const els = $$(".band, .invite, .ev, .lineage, .cards .ncard, .studies, .grid2");
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) {
        e.target.classList.add("rev"); e.target.classList.remove("pre"); io.unobserve(e.target);
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    const fold = innerHeight;
    for (const el of els) if (el.getBoundingClientRect().top > fold) { el.classList.add("pre"); io.observe(el); }
  }

  // ------------------------------------------------------------ the moiré follows the pointer
  function drift() {
    const fields = $$(".home-hero .moire, .mol-hero .moire, .invite .moire");
    if (!fields.length || still || matchMedia("(pointer: coarse)").matches) return;
    let px = 0, py = 0, queued = false;
    addEventListener("pointermove", (e) => {
      px = (e.clientX / innerWidth - 0.5) * 2; py = (e.clientY / innerHeight - 0.5) * 2;
      if (queued || still) return;
      queued = true;
      raf(() => { queued = false; for (const f of fields) { f.style.setProperty("--mx", `${(px * 9).toFixed(1)}px`); f.style.setProperty("--my", `${(py * 7).toFixed(1)}px`); } });
    }, { passive: true });
  }

  // ------------------------------------------------------------ the map
  function map() {
    const svg = $("#map"), stage = $("#stage");
    if (!svg || !stage) return;
    const field = $(".moire", stage);
    const vb0 = svg.viewBox.baseVal;
    const bounds = { x: vb0.x, y: vb0.y, w: vb0.width, h: vb0.height };
    const nodes = new Map();
    for (const a of $$("a.node", svg)) {
      const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(a.getAttribute("transform") || "");
      nodes.set(a.dataset.id, { el: a, x: m ? +m[1] : 0, y: m ? +m[2] : 0 });
    }
    const adj = new Map([...nodes.keys()].map((k) => [k, new Set()]));
    const inc = new Map([...nodes.keys()].map((k) => [k, []]));
    for (const e of $$(".edges .edge", svg)) {
      const { a, b } = e.dataset;
      if (!adj.has(a) || !adj.has(b)) continue;
      adj.get(a).add(b); adj.get(b).add(a); inc.get(a).push(e); inc.get(b).push(e);
    }

    // Camera: centre and scale (map units per screen pixel); the viewBox always matches the stage.
    let W = 1, H = 1, cam = { cx: 0, cy: 0, s: 1 }, anim = 0;
    const fitScale = (w, h, aw = W, ah = H) => Math.max(w / aw, h / ah);
    const homeCam = () => {
      const small = W < 700;
      const span = small ? bounds.w * 0.62 : bounds.w * 0.98;
      return { cx: bounds.x + bounds.w / 2, cy: bounds.y + bounds.h / 2, s: fitScale(span, span) };
    };
    const sMax = () => fitScale(bounds.w * 1.1, bounds.h * 1.1), sMin = 0.45;
    const clampS = (s) => Math.min(sMax(), Math.max(sMin, s));
    function apply(c) {
      cam = c;
      const w = c.s * W, h = c.s * H;
      svg.setAttribute("viewBox", `${(c.cx - w / 2).toFixed(1)} ${(c.cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
      if (field) { field.style.setProperty("--mx", `${(-c.cx / c.s * 0.06).toFixed(1)}px`); field.style.setProperty("--my", `${(-c.cy / c.s * 0.06).toFixed(1)}px`); }
    }
    function fly(t, dur = 1150) {
      cancelAnimationFrame(anim);
      if (still) return apply(t);
      const s0 = { ...cam }, t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur), e = easeInOut(k);
        apply({ cx: s0.cx + (t.cx - s0.cx) * e, cy: s0.cy + (t.cy - s0.cy) * e, s: s0.s * Math.pow(t.s / s0.s, e) });
        if (k < 1) anim = raf(step);
      };
      anim = raf(step);
    }
    const stop = () => cancelAnimationFrame(anim);
    function measure() {
      const r = stage.getBoundingClientRect();
      const first = W === 1;
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      apply(first ? homeCam() : { ...cam, s: clampS(cam.s) });
    }
    new ResizeObserver(measure).observe(stage);
    measure();

    // Panel, trail, highlight.
    const dock = doc.createElement("aside");
    dock.className = "dock sheet"; dock.id = "dock"; dock.setAttribute("aria-label", "The point you chose"); dock.setAttribute("aria-live", "polite");
    stage.appendChild(dock);
    const controls = doc.createElement("div");
    controls.className = "controls";
    controls.innerHTML = '<button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="out" aria-label="Zoom out">\u2212</button><button type="button" data-z="fit" aria-label="Show the whole map">\u25CB</button>';
    stage.appendChild(controls);
    const hint = doc.createElement("p");
    hint.className = "hint"; hint.textContent = "Choose a point \u00B7 drag to move \u00B7 scroll or pinch to zoom";
    stage.appendChild(hint);
    const quiet = () => { hint.style.opacity = "0"; };

    let sel = null, hover = null;
    const trail = [];
    function paint(id) {
      for (const n of nodes.values()) n.el.classList.remove("sel", "near");
      for (const list of inc.values()) for (const e of list) e.classList.remove("lit");
      if (!id || !nodes.has(id)) { svg.classList.remove("focusing"); return; }
      svg.classList.add("focusing");
      nodes.get(id).el.classList.add(id === sel ? "sel" : "near");
      if (sel && id !== sel && nodes.has(sel)) nodes.get(sel).el.classList.add("sel");
      for (const k of adj.get(id)) nodes.get(k).el.classList.add("near");
      for (const e of inc.get(id)) e.classList.add("lit");
    }
    function frame(id) {
      const ids = [id, ...adj.get(id)];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const k of ids) { const n = nodes.get(k); x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
      const pad = 170, small = W < 700;
      const aw = small ? W : Math.max(320, W - 470), ah = small ? H * 0.4 : H;
      // Fit the point and its neighbours, unless that would make the labels too small to read:
      // then centre on the point itself and let its threads run off the edge.
      const cap = small ? 1.9 : 2.6, fit = fitScale(x1 - x0 + pad * 2, y1 - y0 + pad * 2, aw, ah);
      const s = clampS(Math.max(Math.min(fit, cap), 0.9));
      const me = nodes.get(id);
      let cx = fit > cap ? me.x : (x0 + x1) / 2, cy = fit > cap ? me.y : (y0 + y1) / 2;
      if (!small) cx += (s * (W - aw)) / 2; else cy += (s * (H - ah)) / 2;
      return { cx, cy, s };
    }
    function renderDock(id, byKey) {
      const card = doc.getElementById("n-" + id);
      if (!card) return;
      const i = trail.indexOf(id);
      if (i >= 0) trail.splice(i + 1); else trail.push(id);
      if (trail.length > 7) trail.splice(0, trail.length - 7);
      const clone = card.cloneNode(true);
      clone.removeAttribute("id"); clone.classList.remove("sheet", "pre", "rev");
      clone.querySelector(".onmap")?.remove();
      const h = clone.querySelector("h3"); if (h) { h.tabIndex = -1; h.id = "dock-h"; }
      dock.replaceChildren();
      const close = doc.createElement("button");
      close.type = "button"; close.className = "close"; close.textContent = "Close \u00D7"; close.dataset.close = "1";
      dock.appendChild(close);
      if (trail.length > 1) {
        const t = doc.createElement("p");
        t.className = "trail"; t.setAttribute("aria-label", "Your path through the map");
        trail.forEach((k, j) => {
          if (j) t.append(" \u2192 ");
          const label = nodes.get(k)?.el.querySelector(".lbl")?.textContent || k;
          if (j === trail.length - 1) { const s = doc.createElement("span"); s.className = "here"; s.textContent = label; t.append(s); }
          else { const b = doc.createElement("button"); b.type = "button"; b.dataset.to = k; b.textContent = label; t.append(b); }
        });
        dock.appendChild(t);
      }
      dock.appendChild(clone);
      dock.scrollTop = 0;
      dock.classList.add("open"); stage.classList.add("docked");
      if (byKey && h) h.focus({ preventScroll: true });
    }
    function select(id, { push = true, byKey = false, fly: move = true } = {}) {
      if (!nodes.has(id)) return;
      sel = id; quiet(); paint(id); renderDock(id, byKey);
      measure(); // the stage may have grown to hold the panel
      if (move) fly(frame(id));
      const url = "#n-" + id;
      if (location.hash !== url) history[push ? "pushState" : "replaceState"]({ n: id }, "", url);
    }
    function release({ push = true } = {}) {
      sel = null; paint(hover);
      dock.classList.remove("open"); stage.classList.remove("docked");
      measure(); fly(homeCam(), 900);
      if (location.hash.startsWith("#n-")) history[push ? "pushState" : "replaceState"](null, "", location.pathname + location.search);
    }

    // Pointer: drag to pan, wheel and pinch to zoom; a drag never counts as a click.
    const ptrs = new Map();
    let drag = null, dragged = false, pinch = null;
    const toWorld = (px, py, c = cam) => [c.cx + (px - W / 2) * c.s, c.cy + (py - H / 2) * c.s];
    function zoomAt(px, py, f) {
      const s = clampS(cam.s * f);
      const [wx, wy] = toWorld(px, py);
      apply({ cx: wx - (px - W / 2) * s, cy: wy - (py - H / 2) * s, s });
    }
    svg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      stop(); quiet();
      const r = svg.getBoundingClientRect();
      ptrs.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
      if (ptrs.size === 1) { drag = { x: e.clientX, y: e.clientY, cam: { ...cam }, id: e.pointerId }; dragged = false; }
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: cam.s }; drag = null;
      }
    });
    svg.addEventListener("pointermove", (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const r = svg.getBoundingClientRect();
      ptrs.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.s * pinch.d) / d / cam.s);
        dragged = true; return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      if (!dragged) { dragged = true; svg.classList.add("dragging"); try { svg.setPointerCapture(e.pointerId); } catch {} }
      apply({ cx: drag.cam.cx - dx * cam.s, cy: drag.cam.cy - dy * cam.s, s: cam.s });
    });
    const up = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (!ptrs.size) { drag = null; svg.classList.remove("dragging"); }
    };
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("wheel", (e) => {
      e.preventDefault(); stop(); quiet();
      const r = svg.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(dy * 0.0016));
    }, { passive: false });

    // Choosing points.
    svg.addEventListener("click", (e) => {
      const a = e.target.closest("a.node");
      if (dragged) { e.preventDefault(); dragged = false; return; }
      if (!a) { if (sel && e.target === svg) release(); return; }
      e.preventDefault();
      select(a.dataset.id, { byKey: e.detail === 0 });
    });
    for (const n of nodes.values()) {
      n.el.addEventListener("pointerenter", () => { if (drag && dragged) return; hover = n.el.dataset.id; paint(hover); });
      n.el.addEventListener("pointerleave", () => { hover = null; paint(sel); });
      n.el.addEventListener("focus", () => {
        hover = n.el.dataset.id; paint(hover);
        const [px, py] = [(n.x - cam.cx) / cam.s + W / 2, (n.y - cam.cy) / cam.s + H / 2];
        if (px < 40 || py < 40 || px > W - 40 || py > H - 40) fly({ ...cam, cx: n.x, cy: n.y }, 700);
      });
      n.el.addEventListener("blur", () => { hover = null; paint(sel); });
    }
    dock.addEventListener("click", (e) => {
      const to = e.target.closest("[data-to]");
      if (to) { e.preventDefault(); select(to.dataset.to, { byKey: e.detail === 0 }); return; }
      if (e.target.closest("[data-close]")) {
        const was = sel; release();
        if (was && e.detail === 0) nodes.get(was)?.el.focus({ preventScroll: true });
      }
    });
    controls.addEventListener("click", (e) => {
      const z = e.target.closest("button")?.dataset.z;
      if (!z) return;
      quiet();
      if (z === "fit") return sel ? release() : fly(homeCam(), 900);
      const s = clampS(cam.s * (z === "in" ? 0.7 : 1 / 0.7));
      fly({ ...cam, s }, 500);
    });

    // Keyboard: arrows move between points by direction, + and - zoom, 0 fits, Escape lets go.
    const DIRS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    stage.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const cur = e.target.closest && e.target.closest("a.node");
      if (e.key === "Escape" && sel) { const was = sel; release(); nodes.get(was)?.el.focus({ preventScroll: true }); e.preventDefault(); return; }
      if (!svg.contains(e.target)) return;
      if (e.key === "+" || e.key === "=") { fly({ ...cam, s: clampS(cam.s * 0.7) }, 400); e.preventDefault(); return; }
      if (e.key === "-" || e.key === "_") { fly({ ...cam, s: clampS(cam.s / 0.7) }, 400); e.preventDefault(); return; }
      if (e.key === "0") { fly(homeCam(), 700); e.preventDefault(); return; }
      const dir = DIRS[e.key];
      if (!dir || !cur) return;
      e.preventDefault();
      const from = nodes.get(cur.dataset.id);
      let best = null, bestScore = Infinity;
      for (const [k, n] of nodes) {
        if (n === from) continue;
        const dx = n.x - from.x, dy = n.y - from.y, dist = Math.hypot(dx, dy);
        const cos = (dx * dir[0] + dy * dir[1]) / dist;
        if (cos < 0.5) continue;
        const score = dist * (2.2 - cos * 1.2);
        if (score < bestScore) { bestScore = score; best = k; }
      }
      if (best) nodes.get(best).el.focus();
    });

    // History: the back button retraces the path.
    addEventListener("popstate", () => {
      const id = hashId().replace(/^n-/, "");
      if (nodes.has(id)) select(id, { push: false }); else if (sel) release({ push: false });
    });
    // A link from elsewhere (a compound page's "On the map") arrives with #n-<id>.
    const first = hashId();
    if (first.startsWith("n-") && nodes.has(first.slice(2))) {
      stage.scrollIntoView({ block: "start" });
      setTimeout(() => select(first.slice(2), { push: false }), still ? 0 : 450);
    }
    // In the list below the map, a card's links still read as a list; its title shows it on the map.
    for (const card of $$(".cards .ncard")) {
      const h = card.querySelector("h3");
      if (!h) continue;
      const b = doc.createElement("button");
      b.type = "button"; b.className = "onmap"; b.textContent = "Show on the map";
      b.addEventListener("click", () => { stage.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" }); select(card.dataset.node, { byKey: false }); });
      h.after(b);
    }
  }

  // ------------------------------------------------------------ the guided flow
  function flow() {
    const box = $("#flow");
    if (!box) return;
    const steps = new Map($$(".step", box).map((s) => [s.id, s]));
    if (!steps.size) return;
    box.classList.add("live");
    const bar = doc.createElement("div");
    bar.className = "flowbar";
    bar.innerHTML = '<button type="button" data-back>\u2190 Back</button><button type="button" data-restart>Start again</button><span class="dots" aria-hidden="true"></span>';
    box.prepend(bar);
    const dots = $(".dots", bar);
    const path = [];
    function show(id, { push = true, focus = true } = {}) {
      const s = steps.get(id);
      for (const x of steps.values()) x.classList.remove("on");
      if (!s) { path.length = 0; bar.hidden = true; return; }
      bar.hidden = false;
      const at = path.indexOf(id);
      if (at >= 0) path.splice(at + 1); else path.push(id);
      s.classList.add("on");
      dots.replaceChildren(...path.map((_, i) => { const d = doc.createElement("i"); if (i === path.length - 1) d.className = "on"; return d; }));
      if (push && location.hash !== "#" + id) history.pushState({ step: id }, "", "#" + id);
      const r = bar.getBoundingClientRect();
      if (r.top < 0 || r.top > innerHeight * 0.6) bar.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
      if (focus) { const h = $("h3", s); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
    }
    doc.addEventListener("click", (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (!a) return;
      const id = a.getAttribute("href").slice(1);
      if (!steps.has(id)) return;
      e.preventDefault(); show(id);
    });
    bar.addEventListener("click", (e) => {
      if (e.target.closest("[data-back]")) { if (path.length > 1) history.back(); else { show(null); history.pushState(null, "", location.pathname); $(".flow-doors a")?.focus(); } }
      if (e.target.closest("[data-restart]")) { show(null); history.pushState(null, "", location.pathname); scrollTo({ top: 0, behavior: still ? "auto" : "smooth" }); $(".flow-doors a")?.focus({ preventScroll: true }); }
    });
    addEventListener("popstate", () => show(hashId(), { push: false }));
    show(hashId(), { push: false, focus: false });
  }

  // ------------------------------------------------------------ start
  function start() {
    doc.documentElement.classList.add("js");
    openTo(hashId());
    addEventListener("hashchange", () => openTo(hashId()));
    reveal(); drift(); map(); flow();
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start); else start();
})();
