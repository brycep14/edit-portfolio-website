// Where content comes from and where it is saved.
//  - DemoSource: the sample portfolio bundled in demo/ (read-only, for trying the editor)
//  - GitHubSource: a site repo on GitHub; Publish commits straight to it

export class DemoSource {
  constructor(base = "demo/") {
    this.base = base;
    this.label = "Demo (changes stay in this browser)";
    this.canPublish = false;
  }
  async load() {
    const get = async (p) => (await fetch(this.base + p)).json();
    const site = await get("content/site.json");
    const { pages: slugs } = await get("content/pages/index.json");
    const pages = {};
    for (const s of slugs) pages[s] = await get(`content/pages/${s}.json`);
    return { site, pages };
  }
  imageUrl(src) {
    return src.startsWith("data:") || src.startsWith("blob:") ? src : this.base + src.replace(/^\//, "");
  }
}

const b64 = (str) => btoa(unescape(encodeURIComponent(str)));
const unb64 = (str) => decodeURIComponent(escape(atob(str.replace(/\n/g, ""))));

export class GitHubSource {
  constructor({ owner, repo, branch = "main", token }) {
    Object.assign(this, { owner, repo, branch, token });
    this.label = `${owner}/${repo} (${branch})`;
    this.canPublish = true;
    this.shas = {};
    this.images = new Map();
  }
  api(path, opts = {}) {
    return fetch(`https://api.github.com/repos/${this.owner}/${this.repo}/${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${this.token}`, Accept: "application/vnd.github+json", ...(opts.headers || {}) },
    }).then(async (r) => {
      if (!r.ok) throw new Error(`GitHub said ${r.status}: ${(await r.json().catch(() => ({}))).message || r.statusText}`);
      return r;
    });
  }
  async getFile(path) {
    const j = await (await this.api(`contents/${path}?ref=${this.branch}`)).json();
    this.shas[path] = j.sha;
    return unb64(j.content);
  }
  async load() {
    const site = JSON.parse(await this.getFile("content/site.json"));
    const list = await (await this.api(`contents/content/pages?ref=${this.branch}`)).json();
    const pages = {};
    for (const f of list.filter((f) => f.name.endsWith(".json"))) {
      const page = JSON.parse(await this.getFile(`content/pages/${f.name}`));
      pages[page.slug] = page;
    }
    return { site, pages };
  }
  imageUrl(src) {
    if (src.startsWith("data:") || src.startsWith("blob:")) return src;
    if (this.images.has(src)) return this.images.get(src);
    // Private repos need the token, so fetch the bytes and show them as a blob.
    const placeholder = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    this.images.set(src, placeholder);
    this.api(`contents/public${src}?ref=${this.branch}`, { headers: { Accept: "application/vnd.github.raw" } })
      .then((r) => r.blob())
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        this.images.set(src, url);
        document.querySelectorAll(`img[data-src="${CSS.escape(src)}"]`).forEach((i) => (i.src = url));
      })
      .catch(() => {});
    return placeholder;
  }
  async putFile(path, contentB64, message) {
    const body = { message, content: contentB64, branch: this.branch };
    if (this.shas[path]) body.sha = this.shas[path];
    const j = await (await this.api(`contents/${path}`, { method: "PUT", body: JSON.stringify(body) })).json();
    this.shas[path] = j.content.sha;
  }
  async deleteFile(path, message) {
    if (!this.shas[path]) return;
    await this.api(`contents/${path}`, { method: "DELETE", body: JSON.stringify({ message, sha: this.shas[path], branch: this.branch }) });
    delete this.shas[path];
  }
  // changes: { pages: [page], deletedPages: [slug], images: [{ path, dataUrl }] }
  async publish({ pages, deletedPages, images }, onStep = () => {}) {
    for (const img of images) {
      onStep(`Uploading ${img.path}`);
      await this.putFile(`public${img.path}`, img.dataUrl.split(",")[1], `Add image ${img.path}`);
    }
    for (const page of pages) {
      onStep(`Saving ${page.slug}`);
      await this.putFile(`content/pages/${page.slug}.json`, b64(JSON.stringify(page, null, 2) + "\n"), `Update ${page.slug} page`);
    }
    for (const slug of deletedPages) {
      onStep(`Removing ${slug}`);
      await this.deleteFile(`content/pages/${slug}.json`, `Remove ${slug} page`);
    }
  }
}
