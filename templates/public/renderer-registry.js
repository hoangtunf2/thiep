/**
 * Strict immutable `(templateId, templateVersion)` renderer registry for Guest Invitations.
 * - Never falls back to V14 for unsupported templates (`ivory/1`) or unregistered versions (`noir-editorial/15.0`).
 * - Adding a future renderer (e.g. `noir-editorial@15.0`) never alters existing `noir-editorial@14.0` links.
 */
(function (globalScope) {
  const DEFAULT_RENDERERS = Object.freeze({
    "noir-editorial@14.0": Object.freeze({
      id: "noir-editorial",
      version: "14.0",
      baseHref: "/templates/noir-editorial/14.0/",
      guestHtmlPath: "/templates/noir-editorial/14.0/guest.html",
      resolverScript: "/templates/noir-editorial/14.0/wb05-live-resolver.js",
      scripts: Object.freeze([
        "/templates/noir-editorial/14.0/motion-v13.js?v=13",
        "/templates/noir-editorial/14.0/album-carousel-v7.js?v=7",
      ]),
    }),
  });

  function resolveRendererForSnapshot(templateId, templateVersion, registry = DEFAULT_RENDERERS) {
    if (!templateId || !templateVersion) return null;
    const key = `${String(templateId).trim()}@${String(templateVersion).trim()}`;
    return Object.prototype.hasOwnProperty.call(registry, key) ? registry[key] : null;
  }

  globalScope.WeddingTemplateRendererRegistry = Object.freeze({
    DEFAULT_RENDERERS,
    resolveRendererForSnapshot,
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
