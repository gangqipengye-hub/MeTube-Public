/* Logo Loop — a seamless footer reel built from the real category names.
 *
 * Concept adapted from React Bits Logo Loop:
 * https://reactbits.dev/components/logo-loop
 * Clean-room implementation; no React Bits source is copied. The reel is
 * decorative (aria-hidden), contains no links and is hidden on narrow
 * screens, so it never competes with navigation or keyboard focus.
 */
(function (global) {
  'use strict';

  function normalize(categories) {
    return (Array.isArray(categories) ? categories : [])
      .map(category => ({
        id: category && category.id != null ? String(category.id) : '',
        name: String(category && category.name != null ? category.name : '').trim(),
        count: Math.max(0, Number(category && category.videoCount) || 0)
      }))
      .filter(category => category.name);
  }

  function makeGroup(document, items, duplicate) {
    const group = document.createElement('div');
    group.className = 'footer-loop__group';
    if (duplicate) group.setAttribute('aria-hidden', 'true');
    items.forEach((item, index) => {
      const entry = document.createElement('span');
      entry.className = 'footer-loop__item';
      if (item.id) entry.dataset.categoryId = item.id;

      const order = document.createElement('b');
      order.textContent = String(index + 1).padStart(2, '0');
      const name = document.createElement('span');
      name.className = 'footer-loop__name';
      name.textContent = item.name;
      const count = document.createElement('small');
      count.textContent = `${item.count} 个视频`;

      entry.append(order, name, count);
      group.append(entry);
    });
    return group;
  }

  function sync(categories) {
    const host = global.document && global.document.getElementById('footer-loop');
    if (!host) return 0;
    const items = normalize(categories);
    const signature = items.map(item => `${item.id}:${item.name}:${item.count}`).join('|');
    if (host.dataset.loopSignature === signature && host.querySelector('.footer-loop__track')) return items.length;

    host.dataset.loopSignature = signature;
    host.replaceChildren();
    if (!items.length) {
      delete host.dataset.loopReady;
      host.hidden = true;
      return 0;
    }

    const document = host.ownerDocument;
    const viewport = document.createElement('div');
    viewport.className = 'footer-loop__viewport';
    const track = document.createElement('div');
    track.className = 'footer-loop__track';
    track.append(makeGroup(document, items, false), makeGroup(document, items, true));
    viewport.append(track);
    host.append(viewport);
    host.style.setProperty('--loop-duration', `${Math.max(24, items.length * 6)}s`);
    host.setAttribute('aria-hidden', 'true');
    host.dataset.loopReady = '';
    host.hidden = false;
    return items.length;
  }

  function destroy() {
    const host = global.document && global.document.getElementById('footer-loop');
    if (!host) return;
    host.replaceChildren();
    host.hidden = true;
    host.style.removeProperty('--loop-duration');
    delete host.dataset.loopSignature;
    delete host.dataset.loopReady;
  }

  global.meTubeLogoLoop = { sync, destroy, version: '1.0.0' };
})(window);
