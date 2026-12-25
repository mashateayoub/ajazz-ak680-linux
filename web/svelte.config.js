import { readFileSync } from "node:fs"
import adapter from "@sveltejs/adapter-static"
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte"

const { version } = JSON.parse(
  readFileSync(new URL("package.json", import.meta.url), "utf8"),
)

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  // Static single-page app: everything runs in the browser (WebHID).
  // The app shows its version (`version` from $app/environment).
  kit: {
    adapter: adapter({ fallback: "index.html" }),
    version: { name: version },
  },
}

export default config
