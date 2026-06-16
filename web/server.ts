/**
 * FrankMe web demo server.
 *
 * The transliteration engine runs entirely in the browser (it is pure TS with
 * no Node/Bun APIs), so this server only ships the bundled HTML/JS. Bun's HTML
 * import handles bundling frontend.tsx + styles.css + @frankme/engine.
 */
import index from "./index.html";

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  routes: {
    "/": index,
    // Tiny JSON API too, so the same engine is reachable from non-browser clients.
    "/api/suggest": {
      GET: async (req) => {
        const q = new URL(req.url).searchParams.get("q") ?? "";
        const { suggest } = await import("@frankme/engine");
        return Response.json({ q, suggestions: suggest(q, { limit: 8 }) });
      },
    },
  },
  development: { hmr: true, console: true },
});

console.log(`\n  FrankMe demo → http://localhost:${server.port}\n`);
