/**
 * `server-only` throws when it is loaded outside Next's server bundle, which
 * stops command-line scripts from importing anything under src/server or
 * src/lib. Pre-seeding the module cache with an empty export lets a script
 * import the real application code instead of duplicating it.
 *
 * Only for scripts run with tsx:
 *   npx tsx -r ./scripts/_allow-server-modules.cjs scripts/<name>.ts
 */
for (const name of ["server-only", "client-only"]) {
  try {
    const filename = require.resolve(name);
    require.cache[filename] = { id: filename, filename, loaded: true, exports: {}, children: [], paths: [] };
  } catch {
    // Not installed; nothing to stub.
  }
}
