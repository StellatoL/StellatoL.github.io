import { vitePreprocess } from "@astrojs/svelte";

export default {
  preprocess: [vitePreprocess({ script: true })],
  // The installed Astro adapter awaits Svelte's server render result.
  compilerOptions: { experimental: { async: true } },
};
