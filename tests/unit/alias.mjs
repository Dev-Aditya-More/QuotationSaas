// Lets plain Node load the app's "@/lib/x" imports.
import { registerHooks } from "node:module";
const root = new URL("../../", import.meta.url);
registerHooks({
  resolve: (spec, ctx, next) => next(spec.startsWith("@/") ? new URL(`${spec.slice(2)}.ts`, root).href : spec, ctx),
});
