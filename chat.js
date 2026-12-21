// "Ask Claude": tell Claude what to change and it edits the page for you.
// Runs on the viewer's own Claude plan through the artifact `sample`
// capability, so it only works when the editor is opened inside Claude.
// Everything Claude does in one request is a single Undo step.
import { cleanHtml } from "./render.js";

const SUMMARY_KEYS = ["type", "x", "y", "w", "h", "z", "rotate", "rock", "hover", "link", "alt", "src", "id", "title", "fill", "border"];

function summarize(page) {
  return {
    slug: page.slug,
    title: page.title,
    width: page.width,
    height: page.height,
    blocks: page.blocks.map((b, i) => {
      const o = { i };
      for (const k of SUMMARY_KEYS) if (b[k] !== undefined) o[k] = b[k];
      if (b.type === "text") {
        o.text = (b.html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
        o.style = b.style;
      }
      return o;
    }),
  };
}

const EDITABLE = ["x", "y", "w", "h", "z", "rotate", "rock", "hover", "link", "alt", "html", "style", "fill", "border", "radius", "title"];

export function initChat(api) {
  const log = document.getElementById("chatLog");
  const form = document.getElementById("chatForm");
  const input = document.getElementById("chatInput");
  const send = document.getElementById("chatSend");
  const note = document.getElementById("chatNote");
  let sample = null;
  let history = [];
  let busy = false;

  const add = (cls, text) => {
    const d = document.createElement("div");
    d.className = "msg " + cls;
    d.textContent = text;
    log.append(d);
    log.scrollTop = log.scrollHeight;
    return d;
  };

  note.textContent = "Connecting to Claude…";
  send.disabled = true;
  const ready = window.claude?.use ? window.claude.use("sample") : Promise.resolve(null);
  ready.then((s) => {
    sample = s;
    if (s) {
      note.textContent = "Uses your Claude plan. One Undo reverses a whole request.";
      send.disabled = false;
      add("ai", "Hi! Tell me what to change on this page, like \"move the Dove logo down 20px\" or \"line up the influence cards and close the gap on the right\". I'll make the edits here, and nothing goes live until you hit Publish.");
    } else {
      note.textContent = "Open the editor inside Claude to chat with Claude here.";
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !sample || busy) return;
    busy = true;
    send.disabled = true;
    input.value = "";
    add("me", text);
    const reply = add("ai", "Thinking…");
    const S = api.state();
    let snapped = false;
    let edits = 0;
    const before = () => {
      if (!snapped) {
        api.snapshot();
        snapped = true;
      }
    };
    const page = () => S.pages[S.slug];

    const tools = [
      {
        name: "get_page",
        description: "Get the current page: canvas width, height and every block with its index i, position (x, y = top-left corner in px), size (w, h), layer z, and short text.",
        inputSchema: { type: "object", properties: {} },
        execute: () => summarize(page()),
      },
      {
        name: "list_pages",
        description: "List all pages (slug and title). The page being edited is marked current.",
        inputSchema: { type: "object", properties: {} },
        execute: () => Object.values(S.pages).map((p) => ({ slug: p.slug, title: p.title, current: p.slug === S.slug })),
      },
      {
        name: "open_page",
        description: "Switch the editor to another page by slug.",
        inputSchema: { type: "object", properties: { slug: { type: "string" } }, required: ["slug"] },
        execute: ({ slug }) => {
          if (!S.pages[slug]) throw new Error("No page " + slug);
          api.openPage(slug);
          return summarize(page());
        },
      },
      {
        name: "update_blocks",
        description:
          "Change blocks on the current page. Each change names a block index i and only the fields to change: x, y, w, h (px), z (layer), rotate (degrees), rock (true/false: rolls away on click), hover (true/false), link ('/slug/' or https URL, '' to remove), alt, html (text blocks: <p> paragraphs with <strong>, <a href>, <span style>), style (text blocks: object of CSS like {'font-size':'14px','text-align':'center','color':'#2b1b1b'}), fill/border/radius (shapes).",
        inputSchema: {
          type: "object",
          properties: { changes: { type: "array", items: { type: "object", properties: { i: { type: "integer" } }, required: ["i"] } } },
          required: ["changes"],
        },
        execute: ({ changes }) => {
          before();
          const bl = page().blocks;
          for (const c of changes) {
            const b = bl[c.i];
            if (!b) throw new Error("No block " + c.i);
            for (const k of EDITABLE) {
              if (!(k in c)) continue;
              if (c[k] === "" || c[k] === null || c[k] === false) delete b[k];
              else if (k === "html") b.html = cleanHtml(String(c.html));
              else b[k] = typeof c[k] === "number" ? Math.round(c[k] * 10) / 10 : c[k];
            }
            edits++;
          }
          api.changed();
          return { ok: true, changed: changes.length };
        },
      },
      {
        name: "add_block",
        description: "Add a block to the current page. type is text, shape or video (YouTube: provider 'youtube' and id). Images can only reuse an src already on the site. Give x, y, w, h.",
        inputSchema: { type: "object", properties: { block: { type: "object" } }, required: ["block"] },
        execute: ({ block }) => {
          before();
          if (!["text", "shape", "video", "image"].includes(block.type)) throw new Error("Unknown type");
          if (block.html) block.html = cleanHtml(String(block.html));
          block.z = block.z ?? Math.max(0, ...page().blocks.map((b) => b.z || 1)) + 1;
          page().blocks.push(block);
          edits++;
          api.changed();
          return { ok: true, i: page().blocks.length - 1 };
        },
      },
      {
        name: "delete_blocks",
        description: "Delete blocks from the current page by index. Indexes refer to get_page before this call.",
        inputSchema: { type: "object", properties: { indexes: { type: "array", items: { type: "integer" } } }, required: ["indexes"] },
        execute: ({ indexes }) => {
          before();
          [...indexes].sort((a, b) => b - a).forEach((i) => page().blocks.splice(i, 1));
          edits += indexes.length;
          api.clearSelection();
          api.changed();
          return { ok: true, deleted: indexes.length };
        },
      },
      {
        name: "set_page",
        description: "Change the current page's height (px), title or background colour.",
        inputSchema: { type: "object", properties: { height: { type: "number" }, title: { type: "string" }, background: { type: "string" } } },
        execute: (p) => {
          before();
          for (const k of ["height", "title", "background"]) if (p[k] !== undefined) page()[k] = p[k];
          edits++;
          api.changed();
          return { ok: true };
        },
      },
    ];

    const sel = S.sel != null ? `The person has block ${S.sel} selected; "this" or "it" probably means that block.` : "";
    const system = `You are the layout assistant inside Portfolio Studio, a Readymag-style editor for a collage portfolio website.
Pages are a free-form canvas ${page().width}px wide. Every block is absolutely positioned: x and y are its top-left corner in px, w and h its size. Nothing may stick out past x=0 or x=${page().width} unless it's meant to bleed. Keep the site's look: monospace type, playful collage, rocks (pictures with rock:true) covering the text they hide.
Always call get_page first, then make all the edits with as few tool calls as you can. Keep layouts tidy: align edges, use even gaps, keep text readable.
After editing, reply in 1-3 short plain sentences saying what you changed. If the request is unclear, ask one short question instead of editing.
${sel}
Current page summary:
${JSON.stringify(summarize(page()))}`;

    history.push({ role: "user", content: text });
    try {
      let prior = history.slice(0, -1).slice(-6);
      while (prior.length && prior[0].role !== "user") prior = prior.slice(1);
      const res = await sample([...prior, { role: "user", content: system + "\n\nRequest: " + text }], {
        tools,
        modelTier: "default",
        cache: false,
        onText: ({ text: t }) => (reply.textContent = t || "Thinking…"),
      });
      reply.textContent = res.text || (edits ? "Done." : "I couldn't work out what to change.");
      history.push({ role: "assistant", content: reply.textContent });
      if (edits) add("act", `${edits} edit(s) made. Undo reverses them all.`);
    } catch (err) {
      reply.textContent =
        err?.code === "rate_limited" ? "Claude is busy or you've hit your plan's limit. Try again in a bit." : err?.code === "not_granted" ? "Claude isn't allowed on this page yet." : "Something went wrong: " + (err?.message || err);
      history.pop();
    } finally {
      busy = false;
      send.disabled = false;
    }
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
}
