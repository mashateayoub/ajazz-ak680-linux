import adapter from "@sveltejs/adapter-static"
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte"

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  // Static single-page app: everything runs in the browser (WebHID).
  kit: { adapter: adapter({ fallback: "index.html" }) },
}

export default config
