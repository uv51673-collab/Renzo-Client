// CSS 3D Minecraft player preview. No WebGL, no libraries: six boxes with the skin PNG mapped onto each face.
// Sizes use calc(var(--px) * n), so the CSS decides how big the character is.
'use strict';

(function () {
  const PARTS = [
    { id: 'head', x: 4, y: 0, w: 8, h: 8, d: 8, base: [0, 0], over: [32, 0], overAlways: true },
    { id: 'body', x: 4, y: 8, w: 8, h: 12, d: 4, base: [16, 16], over: [16, 32] },
    { id: 'rarm', arm: 'r', y: 8, h: 12, d: 4, base: [40, 16], over: [40, 32] },
    { id: 'larm', arm: 'l', y: 8, h: 12, d: 4, base: [32, 48], over: [48, 48], legacy: [40, 16] },
    { id: 'rleg', x: 4, y: 20, w: 4, h: 12, d: 4, base: [0, 16], over: [0, 32] },
    { id: 'lleg', x: 8, y: 20, w: 4, h: 12, d: 4, base: [16, 48], over: [0, 48], legacy: [0, 16] },
  ];
  const FACES = ['front', 'back', 'right', 'left', 'top', 'bottom'];
  const SWAP = { right: 'left', left: 'right', front: 'front', back: 'back', top: 'top', bottom: 'bottom' };
  const px = (n) => `calc(var(--px) * ${n})`;

  // Standard Minecraft skin layout: where each face of a box lives in the PNG.
  function rects(u, v, w, h, d) {
    return {
      right: [u, v + d, d, h], front: [u + d, v + d, w, h], left: [u + d + w, v + d, d, h],
      back: [u + d + w + d, v + d, w, h], top: [u + d, v, w, d], bottom: [u + d + w, v, w, d],
    };
  }

  function transformFor(name, w, h, d) {
    switch (name) {
      case 'front': return `translateZ(${px(d / 2)})`;
      case 'back': return `rotateY(180deg) translateZ(${px(d / 2)})`;
      case 'right': return `rotateY(-90deg) translateZ(${px(w / 2)})`;
      case 'left': return `rotateY(90deg) translateZ(${px(w / 2)})`;
      case 'top': return `rotateX(90deg) translateZ(${px(h / 2)})`;
      default: return `rotateX(-90deg) translateZ(${px(h / 2)})`;
    }
  }

  function buildFace(name, w, h, d, rect, skin, mirror) {
    const [fw, fh] = name === 'front' || name === 'back' ? [w, h] : name === 'right' || name === 'left' ? [d, h] : [w, d];
    const el = document.createElement('div');
    el.className = skin ? 'face' : 'face ghost';
    el.style.width = px(fw);
    el.style.height = px(fh);
    el.style.left = px((w - fw) / 2);
    el.style.top = px((h - fh) / 2);
    el.style.transform = transformFor(name, w, h, d);
    if (skin) {
      const tex = document.createElement('div');
      tex.className = 'tex';
      tex.style.backgroundImage = `url("${skin.url}")`;
      tex.style.backgroundSize = `${px(skin.w)} ${px(skin.h)}`;
      tex.style.backgroundPosition = `${px(-rect[0])} ${px(-rect[1])}`;
      if (mirror) tex.style.transform = 'scaleX(-1)';
      el.append(tex);
    }
    return el;
  }

  function buildPart(def, skin, slim, overlay) {
    const legacy = Boolean(skin) && skin.h === 32;
    let { w, x } = def;
    if (def.arm) {
      w = slim && !legacy ? 3 : 4;
      x = def.arm === 'r' ? 4 - w : 12;
    }
    const { h, d } = def;
    const mirror = Boolean(def.legacy) && legacy && !overlay;
    const origin = mirror ? def.legacy : overlay ? def.over : def.base;
    const r = rects(origin[0], origin[1], w, h, d);
    const part = document.createElement('div');
    part.className = overlay ? 'part over' : 'part';
    part.style.left = px(x);
    part.style.top = px(def.y);
    part.style.width = px(w);
    part.style.height = px(h);
    if (overlay) part.style.transform = `scale3d(${(w + 1) / w}, ${(h + 1) / h}, ${(d + 1) / d})`;
    for (const name of FACES) part.append(buildFace(name, w, h, d, r[mirror ? SWAP[name] : name], skin, mirror));
    return part;
  }

  // opts: { skin: {url, w, h} | null, model: 'classic' | 'slim', angle: degrees }
  function build(opts) {
    const skin = opts.skin || null;
    const slim = opts.model === 'slim';
    const view = document.createElement('div');
    view.className = 'p3d-view';
    const player = document.createElement('div');
    player.className = 'p3d-player';
    const setAngle = (a) => { player.style.transform = `rotateX(-8deg) rotateY(${a}deg)`; };
    setAngle(opts.angle || 0);
    for (const def of PARTS) player.append(buildPart(def, skin, slim, false));
    if (skin) {
      for (const def of PARTS) {
        if (def.overAlways || skin.h === 64) player.append(buildPart(def, skin, slim, true));
      }
    }
    view.append(player);
    return { el: view, setAngle };
  }

  window.Player3D = { build };
})();
