/**
 * Strict GPU/DOM resource ownership registry for ProfileBadgeRig (L-R05).
 * Disposes tracked geometries, materials, textures, render targets, and renderer in reverse order,
 * distinguishes intentional teardown context loss from genuine runtime GPU loss, and tolerates repeated calls.
 */

export function createBadgeResourceRegistry() {
  const entries = [];
  let renderer = null;
  let canvas = null;
  let disposed = false;
  let intentionalLoss = false;
  let stats = {
    geometriesCreated: 0,
    geometriesDisposed: 0,
    materialsCreated: 0,
    materialsDisposed: 0,
    texturesCreated: 0,
    texturesDisposed: 0,
    targetsCreated: 0,
    targetsDisposed: 0
  };

  const track = (kind, resource) => {
    if (!resource) return resource;
    if (disposed) {
      try { resource.dispose?.(); } catch {}
      return resource;
    }
    const createdKey = `${kind}Created`;
    if (createdKey in stats) stats[createdKey] += 1;
    entries.push({ kind, resource, disposed: false });
    return resource;
  };

  const disposeEntry = entry => {
    if (!entry || entry.disposed) return;
    entry.disposed = true;
    try {
      entry.resource.dispose?.();
    } catch {}
    const disposedKey = `${entry.kind}Disposed`;
    if (disposedKey in stats) stats[disposedKey] += 1;
  };

  const replace = (kind, prev, next) => {
    if (prev && prev !== next) {
      const entry = entries.find(e => e.resource === prev && !e.disposed);
      if (entry) disposeEntry(entry);
      else try { prev.dispose?.(); } catch {}
    }
    return next ? track(kind, next) : null;
  };

  const setRenderer = (nextRenderer, nextCanvas = null) => {
    renderer = nextRenderer || null;
    canvas = nextCanvas || nextRenderer?.domElement || null;
  };

  const disposeAll = () => {
    if (disposed) return;
    disposed = true;
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      disposeEntry(entries[i]);
    }
    if (renderer) {
      const alreadyLost = Boolean(renderer.getContext?.()?.isContextLost?.());
      intentionalLoss = !alreadyLost;
      try { renderer.dispose?.(); } catch {}
      if (!alreadyLost) {
        try { renderer.forceContextLoss?.(); } catch {}
      }
      renderer = null;
    }
    if (canvas?.parentNode) {
      try { canvas.parentNode.removeChild(canvas); } catch {}
    }
    canvas = null;
  };

  return {
    trackGeometry: g => track('geometries', g),
    trackMaterial: m => track('materials', m),
    trackTexture: t => track('textures', t),
    trackTarget: rt => track('targets', rt),
    replaceGeometry: (prev, next) => replace('geometries', prev, next),
    replaceTexture: (prev, next) => replace('textures', prev, next),
    setRenderer,
    isDisposed: () => disposed,
    isIntentionalContextLoss: () => intentionalLoss || disposed,
    getStats: () => ({ ...stats, activeEntries: entries.filter(e => !e.disposed).length }),
    disposeAll
  };
}
