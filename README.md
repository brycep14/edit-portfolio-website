# Portfolio Studio (edit-portfolio-website)

A Readymag-style visual editor for collage portfolios. It edits the content of
the site repo ([live-portfolio-website](https://github.com/brycep14/live-portfolio-website))
and publishes straight to it. The site then rebuilds and goes live by itself.

No build step and no dependencies: it's plain HTML, CSS and JavaScript modules.

## What you can do

- Drag blocks to move them. Edges snap to other blocks and to the page centre (hold Alt to stop snapping).
- Drag the handles to resize. Pictures keep their shape (hold Shift on a corner for free resizing).
- Double-click text to type in it. Select words to make them bold, blue or a link.
- Add text, images (they're shrunk and converted to WebP for you), YouTube videos and shapes.
- Turn any picture into a **rock** that rolls away when someone clicks it.
- Set links, hover grow, rotation, layer order and alt text in the right panel.
- Add, duplicate and switch pages, and change a page's height.
- **Phone** shows how the page stacks on a phone. **Play** lets you click the rocks like a visitor.
- Undo and redo (Cmd+Z, Shift+Cmd+Z), nudge with arrow keys, duplicate with Cmd+D, delete with Delete.
- Your unpublished changes are kept in the browser, so closing the tab loses nothing.

## Ask Claude

The panel under the inspector lets you type what you want ("line up the influence
cards", "move this down 20px") and Claude makes the edits on the canvas. Everything
from one request is a single Undo step, and nothing goes live until you Publish.

It uses your own Claude plan, so it works when the editor is opened inside Claude
(the claude.ai version of the editor). On a plain web host the panel says so and stays off.

## Running it

Any static file server works, for example:

```
python3 -m http.server 8080   # then open http://localhost:8080
```

It can also be hosted for free on Cloudflare Pages, Netlify or GitHub Pages (no build command, output folder `/`).

## Connecting to the site repo

1. On GitHub: Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate.
   Give it access to **only** `live-portfolio-website`, with **Contents: Read and write**.
2. In the editor, click **Connect GitHub** and enter your username, `live-portfolio-website`, `main` and the token.

The token is stored only in your browser. Publishing makes one commit per changed file.

Without a connection the editor opens the bundled demo (`demo/`, a copy of the site content) so you can try things safely.

## Files

| File | What it does |
| --- | --- |
| `studio.js` | The editor: canvas, selection, drag and resize, inspector, pages, publish |
| `render.js` | Draws blocks exactly like the site builder does |
| `sources.js` | Loads and saves content: the demo folder or a GitHub repo |
| `site-style.css` | Copy of the site's stylesheet, so the canvas looks like the real site |
| `studio.css` | The editor's own look |

If you change `src/style.css` in the site repo, copy it here as `site-style.css`.
