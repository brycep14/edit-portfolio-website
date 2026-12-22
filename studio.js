import { blockElement, cleanHtml, phoneOrder } from "./render.js";
import { ClaudeSource, DemoSource, GitHubSource } from "./sources.js";
import { initChat } from "./chat.js";

const $ = (id) => document.getElementById(id);
const canvas = $("canvas");
const stage = $("stage");
const inspector = $("inspector");

const S = {
  source: null,
  site: null,
  pages: {},
  slug: "home",
  sel: null, // index of selected block in current page
  editing: false,
  view: "desktop",
  zoom: 0.8,
  undo: [],
  redo: [],
  dirty: new Set(),
  deleted: new Set(),
  pendingImages: new Map(), // "/img/x.webp" -> data URL, uploaded on publish
};

const page = () => S.pages[S.slug];
const blocks = () => page().blocks;
const selBlock = () => (S.sel == null ? null : blocks()[S.sel]);
const clone = (o) => JSON.parse(JSON.stringify(o));
const round = (n) => Math.round(n * 10) / 10;

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2200);
}

// ---------------------------------------------------------------- history
function snapshot() {
  S.undo.push({ slug: S.slug, page: clone(page()) });
  if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
}
function changed() {
  S.dirty.add(S.slug);
  saveDraft();
  render();
}
function step(from, to) {
  const h = from.pop();
  if (!h) return;
  to.push({ slug: h.slug, page: clone(S.pages[h.slug]) });
  S.pages[h.slug] = h.page;
  S.slug = h.slug;
  S.sel = null;
  S.dirty.add(h.slug);
  saveDraft();
  renderAll();
}

// ---------------------------------------------------------------- drafts
const draftKey = () => "studio-draft:" + S.source.label;
function saveDraft() {
  try {
    localStorage.setItem(draftKey(), JSON.stringify({ pages: S.pages, dirty: [...S.dirty], deleted: [...S.deleted], images: [...S.pendingImages] }));
  } catch {
    /* storage full or blocked: the editor still works */
  }
}
function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey()) || "null");
    if (!d || !d.dirty?.length) return false;
    // Only restore pages that had unsaved edits, so fixes published
    // elsewhere since then are not overwritten by an old copy.
    for (const slug of d.dirty) if (d.pages?.[slug]) S.pages[slug] = d.pages[slug];
    S.dirty = new Set(d.dirty);
    S.deleted = new Set(d.deleted || []);
    S.pendingImages = new Map(d.images || []);
    for (const s of S.deleted) delete S.pages[s];
    return true;
  } catch {
    return false;
  }
}

const imageUrl = (src) => S.pendingImages.get(src) || S.source.imageUrl(src);

// ---------------------------------------------------------------- render
function renderAll() {
  renderPages();
  render();
}

function renderPages() {
  const slugs = Object.keys(S.pages).sort((a, b) => (a === "home" ? -1 : b === "home" ? 1 : a.localeCompare(b)));
  $("pageSelect").innerHTML = "";
  $("pageList").innerHTML = "";
  for (const s of slugs) {
    const o = new Option(S.pages[s].title || s, s, false, s === S.slug);
    $("pageSelect").append(o);
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.textContent = S.pages[s].title || s;
    b.className = (s === S.slug ? "on " : "") + (S.dirty.has(s) ? "dirty" : "");
    b.onclick = () => openPage(s);
    li.append(b);
    $("pageList").append(li);
  }
  $("pageHeight").value = page().height;
}

function render() {
  const p = page();
  canvas.className = "canvas " + (S.view === "play" ? "play" : "edit") + (S.view === "phone" ? " phone" : "");
  canvas.style.setProperty("--W", p.width);
  canvas.style.setProperty("--H", p.height);
  canvas.style.setProperty("--u", S.view === "phone" ? "1px" : S.zoom + "px");
  canvas.style.background = p.background || "#fff";
  canvas.replaceChildren();
  const order = S.view === "phone" ? phoneOrder(p.blocks) : null;
  p.blocks.forEach((b, i) => {
    const el = blockElement(b, { imageUrl, editing: S.editing && S.sel === i });
    el.dataset.i = i;
    if (order) el.style.setProperty("--o", order.get(b));
    if (S.editing && S.sel === i) {
      el.contentEditable = "true";
      el.spellcheck = true;
    }
    canvas.append(el);
  });
  if (S.view === "desktop" && S.sel != null && !S.editing) drawSelection();
  renderPages();
  renderInspector();
  $("undo").disabled = !S.undo.length;
  $("redo").disabled = !S.redo.length;
  $("publish").textContent = S.dirty.size || S.deleted.size ? `Publish (${S.dirty.size + S.deleted.size})` : "Publish";
  if (S.editing) {
    const el = canvas.querySelector(`[data-i="${S.sel}"]`);
    el?.focus();
  }
}

function drawSelection() {
  const b = selBlock();
  if (!b) return;
  const z = S.zoom;
  const box = document.createElement("div");
  box.className = "sel";
  Object.assign(box.style, { left: b.x * z + "px", top: b.y * z + "px", width: b.w * z + "px", height: b.h * z + "px", rotate: (b.rotate || 0) + "deg" });
  for (const h of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
    const i = document.createElement("i");
    i.dataset.h = h;
    box.append(i);
  }
  canvas.append(box);
}

// ---------------------------------------------------------------- inspector
function field(label, value, onChange, type = "number", attrs = {}) {
  const l = document.createElement("label");
  l.textContent = label;
  const inp = document.createElement("input");
  inp.type = type;
  inp.value = value ?? "";
  Object.assign(inp, attrs);
  inp.addEventListener("change", () => onChange(type === "number" ? parseFloat(inp.value) || 0 : inp.value));
  l.append(inp);
  return l;
}
function check(label, value, onChange) {
  const l = document.createElement("label");
  l.className = "check";
  const inp = document.createElement("input");
  inp.type = "checkbox";
  inp.checked = !!value;
  inp.addEventListener("change", () => onChange(inp.checked));
  l.append(inp, document.createTextNode(label));
  return l;
}
function button(label, onClick, cls = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.className = cls;
  b.addEventListener("click", onClick);
  return b;
}
function row(...els) {
  const d = document.createElement("div");
  d.className = els.length === 4 ? "row4" : "row";
  d.append(...els);
  return d;
}
function heading(t) {
  const h = document.createElement("h2");
  h.textContent = t;
  return h;
}
const edit = (fn) => {
  snapshot();
  fn(selBlock());
  changed();
};

function linkOptions(current) {
  const sel = document.createElement("select");
  const opts = [["", "No link"], ...Object.keys(S.pages).map((s) => [s === "home" ? "/" : `/${s}/`, S.pages[s].title || s]), ["__url", "Web address…"]];
  let matched = false;
  for (const [v, t] of opts) {
    const o = new Option(t, v, false, v === (current || ""));
    if (v === (current || "")) matched = true;
    sel.append(o);
  }
  if (!matched && current) sel.prepend(new Option(current, current, true, true));
  return sel;
}

function renderInspector() {
  inspector.replaceChildren();
  const b = selBlock();
  if (!b) {
    inspector.append(heading("Page"));
    inspector.append(field("Title", page().title, (v) => { snapshot(); page().title = v; changed(); }, "text"));
    inspector.append(field("Background", page().background || "#ffffff", (v) => { snapshot(); page().background = v; changed(); }, "color"));
    const p = document.createElement("p");
    p.className = "muted small";
    p.textContent = "Click a block on the page to edit it.";
    inspector.append(p, heading("Site"), field("Your name", S.site?.name, () => toast("Site settings are edited in content/site.json for now."), "text", { disabled: true }));
    return;
  }
  inspector.append(heading(b.type === "image" ? (b.rock ? "Rock" : "Image") : b.type[0].toUpperCase() + b.type.slice(1)));
  inspector.append(
    row(field("X", round(b.x), (v) => edit((o) => (o.x = v))), field("Y", round(b.y), (v) => edit((o) => (o.y = v)))),
    row(field("Width", round(b.w), (v) => edit((o) => (o.w = Math.max(4, v)))), field("Height", round(b.h), (v) => edit((o) => (o.h = Math.max(4, v))))),
    row(field("Rotate°", b.rotate || 0, (v) => edit((o) => (v ? (o.rotate = v) : delete o.rotate))), field("Layer", b.z ?? 1, (v) => edit((o) => (o.z = v))))
  );

  if (b.type === "text") {
    inspector.append(heading("Text"));
    const st = b.style || {};
    const px = (k) => parseFloat(st[k]) || "";
    const setStyle = (k, v) => edit((o) => { o.style = { ...(o.style || {}) }; if (v === "" || v == null) delete o.style[k]; else o.style[k] = v; });
    inspector.append(
      row(field("Size", px("font-size"), (v) => setStyle("font-size", v ? v + "px" : "")), field("Line height", px("line-height"), (v) => setStyle("line-height", v ? v + "px" : ""))),
      row(field("Colour", st.color || "#000000", (v) => setStyle("color", v), "color"), weightSelect(st["font-weight"], (v) => setStyle("font-weight", v)))
    );
    const al = document.createElement("div");
    al.className = "row4";
    for (const a of ["left", "center", "right", "justify"]) {
      const bt = button(a[0].toUpperCase() + a.slice(1), () => setStyle("text-align", a));
      if ((st["text-align"] || "left") === a) bt.className = "primary";
      al.append(bt);
    }
    inspector.append(al, check("All capitals", st["text-transform"] === "uppercase", (v) => setStyle("text-transform", v ? "uppercase" : "")));
    inspector.append(heading("Selected words"));
    const tools = document.createElement("div");
    tools.className = "row4";
    tools.append(
      button("Bold", () => format("bold")),
      button("Link", async () => {
        const range = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
        const url = await ask("Link to (a page like /dove-campaign/ or a web address):");
        if (!url) return;
        const el = canvas.querySelector(`[data-i="${S.sel}"]`);
        el?.focus();
        if (range) { getSelection().removeAllRanges(); getSelection().addRange(range); }
        format("createLink", url);
      }),
      button("Blue", () => format("foreColor", S.site?.colors?.accent || "#2f63cb")),
      button("Clear", () => format("removeFormat"))
    );
    const hint = document.createElement("p");
    hint.className = "muted small";
    hint.textContent = S.editing ? "Select words, then pick a style. Click outside the text when you're done." : "Double-click the text on the page to type in it.";
    inspector.append(tools, hint);
  }

  if (b.type === "image") {
    inspector.append(heading("Image"));
    const img = document.createElement("img");
    img.src = imageUrl(b.src);
    img.style.cssText = "max-width:100%;max-height:120px;object-fit:contain;background:#fff;border-radius:6px";
    const replace = document.createElement("label");
    replace.className = "btn";
    replace.textContent = "Replace image";
    const fi = document.createElement("input");
    fi.type = "file";
    fi.accept = "image/*";
    fi.hidden = true;
    fi.addEventListener("change", async () => {
      if (!fi.files[0]) return;
      const src = await addImageFile(fi.files[0]);
      edit((o) => (o.src = src));
    });
    replace.append(fi);
    inspector.append(img, replace, field("Description (for screen readers and Google)", b.alt, (v) => edit((o) => (o.alt = v)), "text"));
    inspector.append(check("Rock: rolls away when clicked", b.rock, (v) => edit((o) => (v ? (o.rock = true) : delete o.rock))));
  }

  if (b.type === "video") {
    inspector.append(heading("Video"));
    inspector.append(field("YouTube link", b.id ? `https://www.youtube.com/watch?v=${b.id}` : "", (v) => edit((o) => { const id = youtubeId(v); if (id) { o.provider = "youtube"; o.id = id; } else toast("That doesn't look like a YouTube link"); }), "url"));
    inspector.append(field("Title", b.title, (v) => edit((o) => (o.title = v)), "text"));
  }

  if (b.type === "shape") {
    inspector.append(heading("Shape"));
    inspector.append(row(field("Fill", b.fill || "#ffffff", (v) => edit((o) => (o.fill = v)), "color"), field("Corner radius", b.radius || 0, (v) => edit((o) => (o.radius = v)))));
    inspector.append(field("Border (e.g. 1px solid #151515)", b.border || "", (v) => edit((o) => (v ? (o.border = v) : delete o.border)), "text"));
  }

  if (b.type !== "shape") {
    inspector.append(heading("Click"));
    const sel = linkOptions(b.link);
    sel.addEventListener("change", async () => {
      let v = sel.value;
      if (v === "__url") v = await ask("Web address:");
      edit((o) => (v ? (o.link = v) : delete o.link));
    });
    inspector.append(sel, check("Grow a little on hover", b.hover, (v) => edit((o) => (v ? (o.hover = true) : delete o.hover))));
  }

  inspector.append(heading("Arrange"));
  inspector.append(
    row(button("Bring to front", () => edit((o) => (o.z = Math.max(...blocks().map((x) => x.z || 1)) + 1))), button("Send to back", () => edit((o) => (o.z = Math.min(...blocks().map((x) => x.z || 1)) - 1)))),
    row(button("Duplicate", duplicate), button("Delete", remove, "danger"))
  );
}

function weightSelect(cur, onChange) {
  const l = document.createElement("label");
  l.textContent = "Weight";
  const s = document.createElement("select");
  for (const [v, t] of [["400", "Regular"], ["600", "Semibold"], ["700", "Bold"]]) s.append(new Option(t, v, false, String(cur || "400") === v));
  s.addEventListener("change", () => onChange(s.value));
  l.append(s);
  return l;
}

function format(cmd, val) {
  if (!S.editing) return toast("Double-click the text first, then select words.");
  document.execCommand("styleWithCSS", false, true);
  document.execCommand(cmd, false, val);
}

const youtubeId = (u) => (u.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/) || [])[1];

// ---------------------------------------------------------------- actions
function openPage(slug) {
  stopEditing();
  S.slug = slug;
  S.sel = null;
  renderAll();
  stage.scrollTo(0, 0);
}

function visibleTop() {
  return Math.max(20, Math.round(stage.scrollTop / S.zoom + 60));
}

function addBlock(b) {
  snapshot();
  b.z = Math.max(0, ...blocks().map((x) => x.z || 1)) + 1;
  blocks().push(b);
  S.sel = blocks().length - 1;
  changed();
}

function duplicate() {
  const b = selBlock();
  if (!b) return;
  addBlock({ ...clone(b), x: b.x + 20, y: b.y + 20 });
}

function remove() {
  if (S.sel == null) return;
  snapshot();
  blocks().splice(S.sel, 1);
  S.sel = null;
  changed();
}

async function addImageFile(file) {
  const dataUrl = await shrink(file, 2000);
  const name = `/img/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.webp`;
  S.pendingImages.set(name, dataUrl);
  return name;
}

function shrink(file, max) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / img.naturalWidth);
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL("image/webp", 0.86));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

function startEditing(i) {
  S.sel = i;
  S.editing = true;
  render();
  const el = canvas.querySelector(`[data-i="${i}"]`);
  if (el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }
}

function stopEditing() {
  if (!S.editing) return;
  const el = canvas.querySelector(`[data-i="${S.sel}"]`);
  S.editing = false;
  if (el) {
    // Turn on-screen sizes back into design pixels before saving.
    const html = cleanHtml(el.innerHTML.replace(/calc\(([\d.]+) \* var\(--u\)\)/g, "$1px"));
    const b = selBlock();
    if (b && html !== b.html) {
      snapshot();
      b.html = html;
      b.h = Math.max(b.h, Math.round(el.offsetHeight / S.zoom));
      changed();
      return;
    }
  }
  render();
}

// ---------------------------------------------------------------- pointer: move and resize
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  if (S.view !== "desktop") return;
  const handle = e.target.closest(".sel i");
  const el = e.target.closest(".b");
  if (S.editing && el && +el.dataset.i === S.sel) return; // typing inside text
  if (S.editing) stopEditing();
  if (!handle && !el) {
    S.sel = null;
    render();
    return;
  }
  e.preventDefault();
  if (!handle) {
    const i = +el.dataset.i;
    const now = Date.now();
    if (S.lastClick && S.lastClick.i === i && now - S.lastClick.t < 400 && blocks()[i].type === "text") {
      S.lastClick = null;
      startEditing(i);
      return;
    }
    S.lastClick = { i, t: now };
    S.sel = i;
  }
  const b = selBlock();
  drag = { mode: handle ? handle.dataset.h : "move", sx: e.clientX, sy: e.clientY, start: clone(b), moved: false };
  render();
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = (e.clientX - drag.sx) / S.zoom;
  const dy = (e.clientY - drag.sy) / S.zoom;
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
  if (!drag.moved) {
    snapshot();
    drag.moved = true;
  }
  const b = selBlock();
  const s = drag.start;
  const m = drag.mode;
  if (m === "move") {
    b.x = s.x + dx;
    b.y = s.y + dy;
    snap(b, e.altKey);
  } else {
    let { x, y, w, h } = s;
    if (m.includes("e")) w = s.w + dx;
    if (m.includes("s")) h = s.h + dy;
    if (m.includes("w")) { w = s.w - dx; x = s.x + dx; }
    if (m.includes("n")) { h = s.h - dy; y = s.y + dy; }
    if (e.shiftKey && m.length === 2) h = (w * s.h) / s.w; // keep shape
    if (b.type === "image" && m.length === 2 && !e.shiftKey) h = (w * s.h) / s.w; // pictures keep their shape by default
    Object.assign(b, { x, y, w: Math.max(8, w), h: Math.max(8, h) });
  }
  b.x = round(b.x);
  b.y = round(b.y);
  b.w = round(b.w);
  b.h = round(b.h);
  render();
  drawGuides(b);
});

canvas.addEventListener("pointerup", () => {
  if (drag?.moved) changed();
  drag = null;
  canvas.querySelectorAll(".guide").forEach((g) => g.remove());
});

stage.addEventListener("pointerdown", (e) => {
  if (e.target !== stage) return;
  if (S.editing) stopEditing();
  if (S.sel != null) { S.sel = null; render(); }
});

canvas.addEventListener("click", (e) => {
  if (S.view === "play") {
    const r = e.target.closest(".rock");
    if (r) r.classList.add("moved");
  }
  if (S.view !== "play" || e.target.closest("a")) e.preventDefault();
});

// Snap edges and centres to other blocks and to the page centre (hold Alt to turn off).
let guides = [];
function snap(b, off) {
  guides = [];
  if (off) return;
  const T = 5;
  const xs = [page().width / 2];
  const ys = [];
  blocks().forEach((o) => {
    if (o === b) return;
    xs.push(o.x, o.x + o.w, o.x + o.w / 2);
    ys.push(o.y, o.y + o.h, o.y + o.h / 2);
  });
  const try1 = (vals, pos, size, axis) => {
    for (const [k, off2] of [[0, 0], [size / 2, size / 2], [size, size]]) {
      for (const v of vals) {
        if (Math.abs(pos + k - v) < T) {
          guides.push({ axis, v });
          return v - off2;
        }
      }
    }
    return pos;
  };
  b.x = try1(xs, b.x, b.w, "x");
  b.y = try1(ys, b.y, b.h, "y");
}
function drawGuides() {
  for (const g of guides) {
    const d = document.createElement("div");
    d.className = "guide";
    Object.assign(d.style, g.axis === "x" ? { left: g.v * S.zoom + "px", top: 0, width: "1px", height: "100%" } : { top: g.v * S.zoom + "px", left: 0, height: "1px", width: "100%" });
    canvas.append(d);
  }
}

// ---------------------------------------------------------------- keyboard
document.addEventListener("keydown", (e) => {
  const typing = S.editing || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z" && !S.editing) {
    e.preventDefault();
    e.shiftKey ? step(S.redo, S.undo) : step(S.undo, S.redo);
    return;
  }
  if (e.key === "Escape") {
    if (S.editing) stopEditing();
    else { S.sel = null; render(); }
    return;
  }
  if (typing || S.sel == null) return;
  if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicate(); return; }
  if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(); return; }
  if (e.key === "Enter" && selBlock().type === "text") { e.preventDefault(); startEditing(S.sel); return; }
  const n = e.shiftKey ? 10 : 1;
  const mv = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
  if (mv) {
    e.preventDefault();
    edit((o) => { o.x = round(o.x + mv[0]); o.y = round(o.y + mv[1]); });
  }
});

// ---------------------------------------------------------------- toolbar
$("undo").onclick = () => step(S.undo, S.redo);
$("redo").onclick = () => step(S.redo, S.undo);
$("pageSelect").onchange = (e) => openPage(e.target.value);
$("zoom").oninput = (e) => { S.zoom = +e.target.value; render(); };
$("pageHeight").onchange = (e) => { snapshot(); page().height = Math.max(400, +e.target.value); changed(); };
for (const v of ["Desktop", "Phone", "Play"]) {
  $("view" + v).onclick = () => {
    stopEditing();
    S.view = v.toLowerCase();
    if (S.view !== "desktop") S.sel = S.view === "play" ? null : S.sel;
    document.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.id === "view" + v));
    render();
  };
}
$("addText").onclick = () => addBlock({ type: "text", x: 312, y: visibleTop(), w: 400, h: 40, style: { color: S.site?.colors?.ink || "#2b1b1b", "font-size": "14px", "font-weight": "600", "line-height": "16px", "text-align": "left" }, html: "<p>New text. Double-click to edit.</p>" });
$("addImage").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const src = await addImageFile(f);
  const img = new Image();
  img.onload = () => {
    const w = Math.min(360, img.naturalWidth);
    addBlock({ type: "image", x: 332, y: visibleTop(), w, h: round((w * img.naturalHeight) / img.naturalWidth), src, alt: "" });
  };
  img.src = S.pendingImages.get(src);
  e.target.value = "";
};
$("addVideo").onclick = async () => {
  const u = await ask("Paste a YouTube link:");
  const id = youtubeId(u);
  if (!id) return toast("Add a YouTube link to show a video");
  addBlock({ type: "video", provider: "youtube", id, title: "", x: 352, y: visibleTop(), w: 320, h: 180 });
};
$("addShape").onclick = () => addBlock({ type: "shape", x: 362, y: visibleTop(), w: 300, h: 200, fill: "#ffffff", border: "1px solid #151515" });

$("newPage").onclick = async () => {
  const name = await ask("Name of the new page (e.g. Nike campaign):");
  if (!name) return;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug || S.pages[slug]) return toast("A page with that name already exists");
  S.pages[slug] = { slug, title: name, width: 1024, height: 1344, background: "#ffffff", blocks: [] };
  S.deleted.delete(slug);
  S.dirty.add(slug);
  saveDraft();
  openPage(slug);
};
$("dupPage").onclick = async () => {
  const name = await ask("Name for the copy:", page().title + " copy");
  if (!name) return;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug || S.pages[slug]) return toast("A page with that name already exists");
  S.pages[slug] = { ...clone(page()), slug, title: name };
  S.dirty.add(slug);
  saveDraft();
  openPage(slug);
};


// In-page question box (browser prompt() is blocked in some places, like previews).
function ask(label, value = "") {
  return new Promise((resolve) => {
    dialog((f, close) => {
      const l = field(label, value, () => {}, "text");
      const inp = l.querySelector("input");
      const act = document.createElement("div");
      act.className = "actions";
      const done = (v) => { close(); resolve(v); };
      act.append(button("Cancel", () => done("")), button("OK", () => done(inp.value.trim()), "primary"));
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done(inp.value.trim()); } });
      f.append(l, act);
      setTimeout(() => inp.focus(), 0);
    });
  });
}

// ---------------------------------------------------------------- dialogs: connect, publish
function dialog(build) {
  const dlg = $("dlg");
  const form = $("dlgForm");
  form.replaceChildren();
  build(form, () => dlg.close());
  dlg.showModal();
}

$("connect").onclick = () =>
  dialog((f, close) => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("studio-github") || "{}"); } catch { /* storage blocked */ }
    f.innerHTML = `<h3>Connect your site repo</h3>
      <p class="muted small">The editor reads and saves your site's content in a GitHub repo. Make a fine-grained token at github.com → Settings → Developer settings → Fine-grained tokens, with access to only that repo and "Contents: Read and write". The token is kept in this browser only.</p>`;
    const owner = field("GitHub username", saved.owner || "", () => {}, "text");
    const repo = field("Repo", saved.repo || "bryceandrewpeterson-site", () => {}, "text");
    const branch = field("Branch", saved.branch || "main", () => {}, "text");
    const token = field("Token", saved.token || "", () => {}, "password");
    const act = document.createElement("div");
    act.className = "actions";
    const demo = button("Use the demo instead", async () => { try { localStorage.removeItem("studio-github"); } catch {} close(); await boot(new DemoSource()); });
    const ok = button("Connect", async () => {
      const cfg = { owner: owner.querySelector("input").value.trim(), repo: repo.querySelector("input").value.trim(), branch: branch.querySelector("input").value.trim() || "main", token: token.querySelector("input").value.trim() };
      if (!cfg.owner || !cfg.repo || !cfg.token) return toast("Fill in all the fields");
      try {
        await boot(new GitHubSource(cfg));
        try { localStorage.setItem("studio-github", JSON.stringify(cfg)); } catch {}
        close();
      } catch (err) {
        toast(err.message);
      }
    }, "primary");
    act.append(demo, button("Cancel", close), ok);
    f.append(owner, repo, branch, token, act);
  });

$("publish").onclick = () => {
  stopEditing();
  const pages = [...S.dirty].filter((s) => S.pages[s]).map((s) => S.pages[s]);
  const usedImages = new Set(Object.values(S.pages).flatMap((p) => p.blocks.map((b) => b.src)).filter(Boolean));
  const images = [...S.pendingImages].filter(([p]) => usedImages.has(p)).map(([path, dataUrl]) => ({ path, dataUrl }));
  if (!pages.length && !S.deleted.size) return toast("Nothing has changed yet");
  dialog((f, close) => {
    const h = document.createElement("h3");
    h.textContent = S.source.canPublish ? "Publish changes" : "Changes in the demo";
    const p = document.createElement("p");
    p.className = "muted small";
    p.textContent = S.source.canPublish
      ? S.source instanceof ClaudeSource
        ? `This sends ${pages.length} page(s) and ${images.length} new image(s) to Claude, which commits them to your site repo. Your site updates a few minutes later.`
        : `This saves ${pages.length} page(s) and ${images.length} new image(s) to ${S.source.label}. Your site rebuilds automatically a minute later.`
      : "The demo can't publish. Connect your site repo to publish, or copy a page's data below.";
    f.append(h, p);
    const act = document.createElement("div");
    act.className = "actions";
    if (S.source.canPublish) {
      const go = button("Publish now", async () => {
        go.disabled = true;
        try {
          await S.source.publish({ pages, deletedPages: [...S.deleted], images }, (msg) => (p.textContent = msg + "…"));
          for (const im of images) S.pendingImages.delete(im.path);
          S.dirty.clear();
          S.deleted.clear();
          saveDraft();
          close();
          toast(S.source instanceof ClaudeSource ? "Sent to Claude. Your site updates in a few minutes." : "Published. Your site updates in about a minute.");
          renderAll();
        } catch (err) {
          p.textContent = err.message;
          go.disabled = false;
        }
      }, "primary");
      act.append(button("Cancel", close), go);
    } else {
      const ta = document.createElement("textarea");
      ta.readOnly = true;
      ta.value = JSON.stringify(page(), null, 2);
      const copy = button("Copy this page's data", async () => {
        try { await navigator.clipboard.writeText(ta.value); toast("Copied"); } catch { ta.select(); toast("Press Cmd+C to copy"); }
      });
      const reset = button("Throw away demo changes", async () => { try { localStorage.removeItem(draftKey()); } catch {} close(); await boot(new DemoSource(), true); }, "danger");
      act.append(reset, copy, button("Close", close));
      f.append(ta);
    }
    f.append(act);
  });
};

// ---------------------------------------------------------------- boot
async function boot(source, fresh = false) {
  const data = await source.load();
  S.source = source;
  S.site = data.site;
  S.pages = data.pages;
  S.slug = S.pages.home ? "home" : Object.keys(S.pages)[0];
  S.sel = null;
  S.undo = [];
  S.redo = [];
  S.dirty = new Set();
  S.deleted = new Set();
  S.pendingImages = new Map();
  if (!fresh && loadDraft()) toast("Picked up your unpublished changes");
  if (S.site?.font?.family) document.documentElement.style.setProperty("--font", `"${S.site.font.family}", ui-monospace, monospace`);
  $("source").textContent = source.label;
  $("connect").textContent = source.canPublish ? "Change repo" : "Connect GitHub";
  S.zoom = Math.min(1, Math.max(0.3, (stage.clientWidth - 80) / (page().width || 1024)));
  $("zoom").value = S.zoom;
  renderAll();
}

let savedGH = null;
try { savedGH = JSON.parse(localStorage.getItem("studio-github") || "null"); } catch { /* storage blocked */ }

// Inside Claude the page can save and publish through Claude; elsewhere it uses
// a GitHub token (hosted editor) or the read-only demo.
async function claudeSource() {
  if (!window.claude?.use) return null;
  const timeout = new Promise((r) => setTimeout(() => r(null), 10000));
  const db = await Promise.race([window.claude.use("db"), timeout]);
  if (!db) return null;
  const [assets, mcp] = await Promise.all([window.claude.use("assets"), window.claude.use("mcp")]);
  return new ClaudeSource({ db, assets, mcp });
}

(async () => {
  try {
    await boot(new DemoSource()); // show something right away
    const src = savedGH ? new GitHubSource(savedGH) : await claudeSource();
    if (src) await boot(src);
    src?.watchStatus?.((st) => {
      const msg = { queued: "Claude is publishing your changes…", published: "Published! Your site updates in a minute or two.", failed: "Publishing failed: " + (st.error || "unknown error"), nothing: "Nothing was waiting to publish." }[st.state];
      if (msg && Date.now() - Date.parse(st.at) < 10 * 60 * 1000) toast(msg);
      $("source").textContent = S.source.label + (st.state === "queued" ? " · publishing…" : "");
    });
  } catch (err) {
    toast(err.message);
  }
})();

initChat({
  state: () => S,
  snapshot,
  changed,
  openPage,
  clearSelection: () => { S.sel = null; },
});
