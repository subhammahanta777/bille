/**
 * Stub for the `server-only` package.
 *
 * The real package's entire job is to throw when imported from a client
 * bundle. The integration suite runs every module in plain Node — there is no
 * bundler drawing a client/server line — so the throw has nothing to protect
 * against here and would only stop every `import "server-only"` at the top of
 * the modules under test from loading at all. A silent no-op module is the
 * whole stub.
 */
export {};
