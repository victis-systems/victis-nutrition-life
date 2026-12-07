// Model files, fetched only when first needed and then kept in the browser.
//
// models/manifest.json lists each file with its size, SHA-256 and the parts it was split into (no
// file on the site is over 20 MiB). The first time a file is needed its parts are fetched from this
// site, joined, checked against the SHA-256 and put in Cache Storage under that hash. After that it
// comes from Cache Storage, with no internet. A file that fails the check is thrown away.

const CACHE_NAME = "victis-voice-v1";

export class ModelStore {
  /**
   * @param {string|URL} base the site's models/ folder (with a trailing slash)
   * @param {{ keep?: boolean }} [opts] keep: false where the files are already on the device (inside the Android app),
   *   so no second copy goes into Cache Storage
   */
  constructor(base, opts) {
    this.base = new URL(base, self.location.href);
    this.keep = !opts || opts.keep !== false;
    this.manifest = null;
    this.inFlight = new Map();
  }

  async files() {
    if (!this.manifest) {
      const key = new URL("manifest.json", this.base);
      let res = null;
      try {
        res = await fetch(key, { cache: "no-cache" });
        if (!res.ok) res = null;
      } catch {
        res = null;
      }
      const cache = await this.cache();
      if (res) {
        if (cache) try { await cache.put(key, res.clone()); } catch {}
      } else if (cache) {
        res = await cache.match(key); // no internet: the copy kept from last time
      }
      if (!res) throw new Error("The model list could not be read.");
      this.manifest = (await res.json()).files;
    }
    return this.manifest;
  }

  async cache() {
    if (!this.keep) return null;
    try {
      return await caches.open(CACHE_NAME);
    } catch {
      return null; // a private window may refuse Cache Storage; then files are fetched each time
    }
  }

  async has(name) {
    const info = (await this.files())[name];
    const cache = await this.cache();
    return !!(info && cache && (await cache.match(this.keyFor(info))));
  }

  keyFor(info) {
    return new URL(`kept/${info.sha256}`, this.base).href;
  }

  /**
   * The file's bytes. onProgress(loadedBytes, totalBytes) is called while parts arrive.
   * @returns {Promise<Uint8Array>}
   */
  get(name, onProgress) {
    if (!this.inFlight.has(name)) {
      const p = this.load(name, onProgress).finally(() => this.inFlight.delete(name));
      this.inFlight.set(name, p);
    }
    return this.inFlight.get(name);
  }

  async load(name, onProgress) {
    const info = (await this.files())[name];
    if (!info) throw new Error(`No model file called ${name}.`);
    const cache = await this.cache();
    const key = this.keyFor(info);
    if (cache) {
      const hit = await cache.match(key);
      if (hit) {
        const buf = new Uint8Array(await hit.arrayBuffer());
        if (buf.length === info.size) {
          onProgress && onProgress(info.size, info.size);
          return buf;
        }
        await cache.delete(key);
      }
    }
    const out = new Uint8Array(info.size);
    let at = 0;
    for (const part of info.parts) {
      const res = await fetch(new URL(part, this.base));
      if (!res.ok) throw new Error(`${name}: part ${part} answered ${res.status}.`);
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (at + value.length > out.length) throw new Error(`${name} is bigger than the model list says.`);
        out.set(value, at);
        at += value.length;
        onProgress && onProgress(at, info.size);
      }
    }
    if (at !== info.size) throw new Error(`${name} arrived incomplete (${at} of ${info.size} bytes).`);
    const digest = await crypto.subtle.digest("SHA-256", out);
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    if (hex !== info.sha256) throw new Error(`${name} is damaged (SHA-256 does not match).`);
    if (cache) {
      try {
        await cache.put(key, new Response(out, { headers: { "content-type": "application/octet-stream" } }));
      } catch {
        // Out of space: it still works now, and is fetched again next time.
      }
    }
    return out;
  }
}

/** Unzips a gzip file (the translation models are kept zipped, exactly as Mozilla publishes them). */
export async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
