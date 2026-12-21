// Draws content blocks the same way the site builder (src/build.mjs in the
// site repo) does, so what you see in the editor is what gets published.
export const scalePx = (css) =>
  css.replace(/(font-size|line-height|letter-spacing|padding-top):\s*(-?[\d.]+)px/g, (_, k, n) => `${k}:calc(${n} * var(--u))`);

export const styleToCss = (obj = {}) =>
  scalePx(Object.entries(obj).filter(([k]) => k !== "font-family").map(([k, v]) => `${k}:${v}`).join(";"));

const ALLOWED = new Set(["P", "SPAN", "A", "STRONG", "B", "EM", "I", "BR"]);

// Keep text HTML small and safe: only paragraphs, spans with style, links, bold, italics.
export function cleanHtml(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const walk = (node) => {
    for (const el of [...node.children]) {
      walk(el);
      if (el.tagName === "DIV") {
        const p = document.createElement("p");
        p.innerHTML = el.innerHTML;
        for (const a of el.attributes) if (a.name === "style") p.setAttribute("style", a.value);
        el.replaceWith(p);
        continue;
      }
      if (el.tagName === "FONT") {
        const s = document.createElement("span");
        if (el.color) s.style.color = el.color;
        s.innerHTML = el.innerHTML;
        el.replaceWith(s);
        continue;
      }
      if (!ALLOWED.has(el.tagName)) {
        el.replaceWith(...el.childNodes);
        continue;
      }
      for (const a of [...el.attributes]) {
        const keep = a.name === "style" || (el.tagName === "A" && ["href", "target", "rel"].includes(a.name));
        if (!keep) el.removeAttribute(a.name);
      }
      if (el.tagName === "A" && /^\s*javascript:/i.test(el.getAttribute("href") || "")) el.removeAttribute("href");
    }
  };
  walk(tpl.content);
  return tpl.innerHTML.trim();
}

export function blockElement(b, { imageUrl, editing }) {
  const el = document.createElement("div");
  el.className = ["b", `b-${b.type}`, b.rock && "rock", b.hover && "grow"].filter(Boolean).join(" ");
  const align = b.x + b.w / 2 < 340 ? "start" : b.x + b.w / 2 > 684 ? "end" : "center";
  el.style.cssText = `--x:${b.x};--y:${b.y};--w:${b.w};--h:${b.h};--a:${align};--r:${b.rotate || 0}deg;z-index:${b.z ?? 1}`;
  if (b.type === "text") {
    el.style.cssText += ";" + styleToCss(b.style);
    el.innerHTML = scalePx(b.html || "<p>&nbsp;</p>");
  } else if (b.type === "image") {
    const img = document.createElement("img");
    img.alt = b.alt || "";
    img.draggable = false;
    img.dataset.src = b.src;
    img.src = imageUrl(b.src);
    el.append(img);
  } else if (b.type === "shape") {
    if (b.fill) el.style.background = b.fill;
    if (b.border) el.style.border = b.border;
    if (b.radius) el.style.borderRadius = b.radius + "px";
  } else if (b.type === "video") {
    el.classList.add("yt-card");
    const label = document.createElement("span");
    label.textContent = b.provider === "youtube" ? `▶ ${b.title || "YouTube video"}` : b.src ? "▶ Video" : "▶ Video goes here";
    el.append(label);
  }
  if (editing) el.dataset.editing = "1";
  return el;
}

// Phone reading order (same rule as the site builder): top to bottom, and a
// caption or linked label follows the picture it belongs to.
export function phoneOrder(blocks) {
  const pics = blocks.filter((b) => b.type === "image" || b.type === "video");
  const parent = new Map();
  for (const t of blocks.filter((b) => b.type === "text")) {
    const m = (t.html || "").match(/href="([^"]+)"/);
    let p = m && pics.find((i) => i.link === m[1]);
    if (!p) {
      p = pics.find((i) => {
        const gap = t.y - (i.y + i.h);
        const overlapX = Math.min(t.x + t.w, i.x + i.w) - Math.max(t.x, i.x);
        return gap >= -12 && gap <= 30 && overlapX > 40 && t.h <= 40;
      });
    }
    if (p) parent.set(t, p);
  }
  const roots = blocks.filter((b) => !parent.has(b)).sort((a, b) => a.y - b.y || a.x - b.x);
  const order = new Map();
  let n = 0;
  for (const r of roots) {
    order.set(r, 2 * n++ + 1);
    for (const [c, p] of parent) if (p === r) order.set(c, 2 * n++ + 1);
  }
  return order;
}
