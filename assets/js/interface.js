(() => {
  const root = document.documentElement;
  const themeButton = document.querySelector('.theme-toggle');
  const menuButton = document.querySelector('.menu-toggle');
  const navigation = document.querySelector('.main-nav');
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  const setTheme = (theme) => {
    root.dataset.theme = theme;
    const isDark = theme === 'dark';
    themeButton.setAttribute('aria-label', isDark ? 'Activer le thème clair' : 'Activer le thème sombre');
    themeButton.setAttribute('data-tooltip', isDark ? 'Mode clair' : 'Mode sombre');
    themeMeta.content = isDark ? '#071526' : '#f2f5f8';
    try { localStorage.setItem('portfolio-theme', theme); } catch (_) { /* Le thème reste utilisable sans stockage local. */ }
  };

  let savedTheme = 'dark';
  try { savedTheme = localStorage.getItem('portfolio-theme') || 'dark'; } catch (_) { /* Préférence par défaut. */ }
  setTheme(savedTheme === 'light' ? 'light' : 'dark');
  themeButton.addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'));

  const closeMenu = () => {
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', 'Ouvrir le menu');
    navigation.classList.remove('is-open');
  };

  menuButton.addEventListener('click', () => {
    const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
    menuButton.setAttribute('aria-expanded', String(!isOpen));
    menuButton.setAttribute('aria-label', isOpen ? 'Ouvrir le menu' : 'Fermer le menu');
    navigation.classList.toggle('is-open', !isOpen);
  });

  navigation.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenu();
  });
  document.addEventListener('click', (event) => {
    if (navigation.classList.contains('is-open') && !navigation.contains(event.target) && !menuButton.contains(event.target)) closeMenu();
  });

  const dock = document.querySelector('.floating-dock');
  const dockItems = dock ? [...dock.querySelectorAll('.dock-icon, .theme-toggle')] : [];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  if (dock && dockItems.length && !reducedMotion.matches) {
    let frame = 0;
    let pointerX = 0;
    let pointerY = 0;

    const resetDock = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      dock.classList.remove('is-near');
      dockItems.forEach((item) => {
        item.style.removeProperty('--dock-scale');
        item.style.removeProperty('--dock-shift');
      });
    };

    document.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch' || reducedMotion.matches) return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (frame) return;

      frame = requestAnimationFrame(() => {
        const dockBounds = dock.getBoundingClientRect();
        const distanceX = Math.max(dockBounds.left - pointerX, 0, pointerX - dockBounds.right);
        const distanceY = Math.max(dockBounds.top - pointerY, 0, pointerY - dockBounds.bottom);
        const distanceToDock = Math.hypot(distanceX, distanceY);
        const threshold = dock.classList.contains('is-near') ? 140 : 115;
        dock.classList.toggle('is-near', distanceToDock <= threshold);

        dockItems.forEach((item) => {
          const centerX = dockBounds.left + dock.clientLeft + item.offsetLeft + item.offsetWidth / 2;
          const centerY = dockBounds.top + dock.clientTop + item.offsetTop + item.offsetHeight / 2;
          const proximity = Math.max(0, 1 - Math.hypot(pointerX - centerX, pointerY - centerY) / 105);
          const eased = proximity * proximity * (3 - 2 * proximity);
          item.style.setProperty('--dock-scale', (1 + eased * 0.33).toFixed(3));
          item.style.setProperty('--dock-shift', `${(-9 * eased).toFixed(2)}px`);
        });
        frame = 0;
      });
    });

    document.addEventListener('pointerleave', resetDock);
    window.addEventListener('blur', resetDock);
    reducedMotion.addEventListener?.('change', (event) => {
      if (event.matches) resetDock();
    });
  }

  const portraitStage = document.querySelector('.hero-visual');
  const portraitFrame = portraitStage?.querySelector('.portrait-frame');

  if (portraitStage && portraitFrame && !reducedMotion.matches) {
    let portraitFrameRequest = 0;
    let portraitPointerX = 0;
    let portraitPointerY = 0;

    const resetPortrait = () => {
      if (portraitFrameRequest) cancelAnimationFrame(portraitFrameRequest);
      portraitFrameRequest = 0;
      portraitStage.classList.remove('is-portrait-active');
      ['--portrait-tilt-x', '--portrait-tilt-y', '--portrait-shift-x', '--portrait-shift-y'].forEach((property) => {
        portraitFrame.style.removeProperty(property);
      });
    };

    document.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch' || reducedMotion.matches) return;
      portraitPointerX = event.clientX;
      portraitPointerY = event.clientY;
      if (portraitFrameRequest) return;

      portraitFrameRequest = requestAnimationFrame(() => {
        const bounds = portraitFrame.getBoundingClientRect();
        const distanceX = Math.max(bounds.left - portraitPointerX, 0, portraitPointerX - bounds.right);
        const distanceY = Math.max(bounds.top - portraitPointerY, 0, portraitPointerY - bounds.bottom);
        const intensity = Math.max(0, 1 - Math.hypot(distanceX, distanceY) / 145);

        if (!intensity) {
          if (portraitStage.classList.contains('is-portrait-active')) resetPortrait();
          else portraitFrameRequest = 0;
          return;
        }

        const x = Math.max(-1, Math.min(1, (portraitPointerX - (bounds.left + bounds.width / 2)) / (bounds.width / 2)));
        const y = Math.max(-1, Math.min(1, (portraitPointerY - (bounds.top + bounds.height / 2)) / (bounds.height / 2)));
        portraitStage.classList.add('is-portrait-active');
        portraitFrame.style.setProperty('--portrait-tilt-x', `${(-y * 4.2 * intensity).toFixed(2)}deg`);
        portraitFrame.style.setProperty('--portrait-tilt-y', `${(x * 5 * intensity).toFixed(2)}deg`);
        portraitFrame.style.setProperty('--portrait-shift-x', `${(x * 7 * intensity).toFixed(2)}px`);
        portraitFrame.style.setProperty('--portrait-shift-y', `${(y * 6 * intensity).toFixed(2)}px`);
        portraitFrameRequest = 0;
      });
    });

    document.addEventListener('pointerleave', resetPortrait);
    window.addEventListener('blur', resetPortrait);
    window.addEventListener('scroll', resetPortrait, { passive: true });
    reducedMotion.addEventListener?.('change', (event) => {
      if (event.matches) resetPortrait();
    });
  }

  /* Rubrique en cours de lecture signalée dans le menu. */
  const sections = [...navigation.querySelectorAll('a[href^="#"]')].map((link) => [link, document.querySelector(link.getAttribute('href'))]).filter(([, section]) => section);
  const spy = new IntersectionObserver((entries) => entries.forEach((entry) => {
    const link = sections.find(([, section]) => section === entry.target)[0];
    if (entry.isIntersecting) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
  }), { rootMargin: '-45% 0px -54% 0px' });
  sections.forEach(([, section]) => spy.observe(section));

  /* Carte du Togo, recto verso : elle tourne seule, et se lance, se retourne ou s'incline à la main. */
  const togo = document.querySelector('#togo');
  const stage = document.querySelector('#togo-stage');
  const togoCard = document.querySelector('#togo-card');
  const togoFloat = togo.querySelector('.togo-float');
  const togoCaption = document.querySelector('#togo-caption');
  const pauseButton = document.querySelector('#togo-pause');
  const captions = { carte: ['Le territoire', 'Du golfe de Guinée aux savanes du nord'], sceau: ['Le sceau national', 'Deux lions, les drapeaux et la devise du pays'] };
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const seal = togoCard.querySelector('.togo-back img');
  const sealMissing = () => { togoCard.classList.add('seal-missing'); togo.querySelector('.togo-credit').hidden = true; };
  seal.addEventListener('error', sealMissing);
  if (seal.complete && !seal.naturalWidth) sealMissing();

  // angle et vitesse en degrés ; modes : repos, tour automatique, main, élan, retour élastique sur une face.
  const spin = { angle: 0, speed: 0, mode: 'rest', target: 0, wait: 3, from: 0, time: 0, direction: 1, paused: reducedMotion.matches };
  const lean = { x: 0, y: 0, toX: 0, toY: 0, light: 0, toLight: 0 };
  let energy = 0;
  let shownFace = 'carte';
  let togoLoop = 0;
  let lastTick = 0;
  const TURN = 3.4;

  const drawTogo = () => {
    const angle = spin.angle + lean.y;
    const radians = angle * Math.PI / 180;
    togoCard.style.transform = `rotateX(${lean.x.toFixed(2)}deg) rotateY(${angle.toFixed(2)}deg)`;
    togoFloat.style.setProperty('--spread', Math.abs(Math.cos(radians)).toFixed(3));
    togoFloat.style.setProperty('--energy', energy.toFixed(3));
    togoCard.style.setProperty('--sheen', Math.min(1, Math.abs(Math.sin(radians)) * 1.3).toFixed(3));
    togoCard.style.setProperty('--sheen-x', `${(50 + Math.sin(radians) * Math.sign(Math.cos(radians) || 1) * 60).toFixed(1)}%`);
    togoCard.style.setProperty('--light', lean.light.toFixed(3));
    const face = Math.cos(radians) >= 0 ? 'carte' : 'sceau';
    if (face === shownFace) return;
    shownFace = face;
    togoCaption.firstElementChild.textContent = captions[face][0];
    togoCaption.lastElementChild.textContent = captions[face][1];
    togo.querySelectorAll('[data-face]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.face === face)));
  };
  const settle = (target, wait = 6) => {
    Object.assign(spin, { target, wait, mode: 'settle' });
    if (reducedMotion.matches) { Object.assign(spin, { angle: target, speed: 0, mode: 'rest' }); drawTogo(); }
  };
  const nearestFace = () => Math.round(spin.angle / 180) * 180;
  const flip = (direction) => { spin.direction = direction; settle((spin.mode === 'settle' ? spin.target : nearestFace()) + 180 * direction); };

  const tickTogo = (now) => {
    const delta = Math.min(.05, (now - lastTick) / 1000 || .016);
    lastTick = now;
    if (spin.mode === 'rest') {
      spin.speed = 0;
      if (!spin.paused) spin.wait -= delta;
      if (!spin.paused && spin.wait <= 0) Object.assign(spin, { mode: 'turn', from: spin.angle, time: 0 });
    } else if (spin.mode === 'turn') {
      const before = spin.angle;
      spin.time = Math.min(1, spin.time + delta / TURN);
      const eased = spin.time < .5 ? 4 * spin.time ** 3 : 1 - (-2 * spin.time + 2) ** 3 / 2;
      spin.angle = spin.from + 180 * spin.direction * eased;
      spin.speed = (spin.angle - before) / delta;
      if (spin.time === 1) Object.assign(spin, { mode: 'rest', wait: 3.2 });
    } else if (spin.mode === 'free') {
      spin.speed *= Math.exp(-1.15 * delta);
      spin.angle += spin.speed * delta;
      if (Math.abs(spin.speed) < 130) settle(Math.round((spin.angle + spin.speed * .35) / 180) * 180, 4);
    } else if (spin.mode === 'settle') {
      spin.speed += ((spin.target - spin.angle) * 20 - spin.speed * 6.4) * delta;
      spin.angle += spin.speed * delta;
      if (Math.abs(spin.target - spin.angle) < .15 && Math.abs(spin.speed) < 1.5) Object.assign(spin, { angle: spin.target, mode: 'rest' });
    }
    const follow = 1 - Math.exp(-9 * delta);
    lean.x += (lean.toX - lean.x) * follow;
    lean.y += (lean.toY - lean.y) * follow;
    lean.light += (lean.toLight - lean.light) * follow;
    const wanted = Math.min(1, Math.abs(spin.speed) / 420 + lean.light * .45);
    energy += (wanted - energy) * (1 - Math.exp(-(wanted > energy ? 10 : 2.4) * delta));
    drawTogo();
    togoLoop = requestAnimationFrame(tickTogo);
  };
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(togoLoop);
    if (!entry.isIntersecting) return;
    lastTick = performance.now();
    togoLoop = requestAnimationFrame(tickTogo);
  }).observe(togo);

  const pointer = { held: false, x: 0, time: 0, moved: 0 };
  stage.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    stage.setPointerCapture(event.pointerId);
    stage.classList.add('is-held');
    Object.assign(pointer, { held: true, x: event.clientX, time: event.timeStamp, moved: 0 });
    Object.assign(spin, { mode: 'held', speed: 0 });
  });
  stage.addEventListener('pointermove', (event) => {
    const distance = event.clientX - pointer.x;
    const elapsed = Math.max(1, event.timeStamp - pointer.time);
    pointer.x = event.clientX;
    pointer.time = event.timeStamp;
    if (pointer.held) {
      const degrees = distance * 300 / stage.offsetWidth;
      pointer.moved += Math.abs(distance);
      spin.angle += degrees;
      spin.speed = spin.speed * .6 + clamp(degrees / elapsed * 1000, 1100) * .4;
    } else if (event.pointerType === 'mouse' && elapsed < 60 && Math.abs(distance / elapsed) > 1.7 && !reducedMotion.matches) {
      // Un passage vif du curseur suffit à la lancer.
      spin.speed = clamp(spin.speed + distance * 2.2, 760);
      if (Math.abs(spin.speed) > 130) Object.assign(spin, { mode: 'free', direction: Math.sign(spin.speed) });
    }
  });
  const release = (event) => {
    if (!pointer.held) return;
    pointer.held = false;
    stage.classList.remove('is-held');
    if (event.type === 'pointerup' && pointer.moved < 6) {
      const bounds = stage.getBoundingClientRect();
      flip(event.clientX > bounds.left + bounds.width / 2 ? 1 : -1);
      return;
    }
    if (event.timeStamp - pointer.time > 90) spin.speed = 0;
    if (reducedMotion.matches || Math.abs(spin.speed) < 130) settle(Math.round((spin.angle + spin.speed * .25) / 180) * 180);
    else Object.assign(spin, { mode: 'free', direction: Math.sign(spin.speed) });
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('keydown', (event) => {
    if (!['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    flip(event.key === 'ArrowLeft' ? -1 : 1);
  });
  togo.querySelectorAll('[data-face]').forEach((button) => button.addEventListener('click', () => { if (button.dataset.face !== shownFace) flip(spin.direction); }));
  const setPaused = (paused) => {
    spin.paused = paused;
    pauseButton.classList.toggle('is-paused', paused);
    pauseButton.setAttribute('aria-label', paused ? 'Reprendre la rotation' : 'Arrêter la rotation');
    if (paused && (spin.mode === 'turn' || spin.mode === 'free')) settle(Math.round((spin.angle + spin.speed * .2) / 180) * 180);
    if (!paused) spin.wait = Math.min(spin.wait, .4);
  };
  setPaused(spin.paused);
  pauseButton.addEventListener('click', () => setPaused(!spin.paused));
  togo.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const bounds = stage.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    const y = (event.clientY - bounds.top) / bounds.height * 2 - 1;
    const near = Math.max(0, 1 - Math.max(0, Math.hypot(Math.max(0, Math.abs(x) - 1), Math.max(0, Math.abs(y) - 1))) / .8);
    lean.toLight = near;
    if (!reducedMotion.matches) { lean.toX = clamp(-y, 1) * 11 * near; lean.toY = clamp(x, 1) * 14 * near; }
    togoCard.style.setProperty('--light-x', `${((shownFace === 'carte' ? x : -x) + 1) * 50}%`);
    togoCard.style.setProperty('--light-y', `${(y + 1) * 50}%`);
  });
  togo.addEventListener('pointerleave', () => { lean.toX = lean.toY = lean.toLight = 0; });

  /* Néon des cadres : la lueur naît à l'approche du curseur et se place de son côté. */
  const FRAMES = '.contribution-card, .skill-group, .pathway-card, .project-card, .document-card, .document-row, .access-card';
  const REACH = 170;
  const lit = new Set();
  const dim = (frame) => { frame.style.setProperty('--glow', '0'); lit.delete(frame); };
  const page = document.querySelector('main');
  const prepare = () => page.querySelectorAll(FRAMES).forEach((frame) => { if (!frame.classList.contains('neon')) { frame.classList.add('neon'); centre?.observe(frame); } });
  // Sans curseur (téléphone, tablette), c'est le cadre au centre de l'écran qui s'éclaire.
  const centre = matchMedia('(hover: none)').matches ? new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
    target.style.setProperty('--glow', isIntersecting ? '.7' : '0');
  }), { rootMargin: '-46% 0px -46% 0px' }) : null;
  let glowFrame = 0;
  let mouse = null;
  const paintGlow = () => {
    glowFrame = 0;
    if (!mouse) return;
    const measured = [...page.querySelectorAll('.neon')].map((frame) => [frame, frame.getBoundingClientRect()]);
    for (const [frame, box] of measured) {
      const gapX = Math.max(box.left - mouse.x, 0, mouse.x - box.right);
      const gapY = Math.max(box.top - mouse.y, 0, mouse.y - box.bottom);
      const glow = Math.max(0, 1 - Math.hypot(gapX, gapY) / REACH);
      if (!glow || !box.width) { if (lit.has(frame)) dim(frame); continue; }
      lit.add(frame);
      frame.style.setProperty('--glow', (glow * glow * (3 - 2 * glow)).toFixed(3));
      frame.style.setProperty('--x', `${(mouse.x - box.left).toFixed(0)}px`);
      frame.style.setProperty('--y', `${(mouse.y - box.top).toFixed(0)}px`);
      frame.style.setProperty('--toward-x', clamp((mouse.x - box.left - box.width / 2) / (box.width / 2), 1).toFixed(2));
      frame.style.setProperty('--toward-y', clamp((mouse.y - box.top - box.height / 2) / (box.height / 2), 1).toFixed(2));
    }
  };
  const askGlow = () => { if (mouse && !glowFrame) glowFrame = requestAnimationFrame(paintGlow); };
  document.addEventListener('pointermove', (event) => { if (event.pointerType === 'touch') return; mouse = { x: event.clientX, y: event.clientY }; askGlow(); }, { passive: true });
  window.addEventListener('scroll', askGlow, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mouse = null; [...lit].forEach(dim); });
  new MutationObserver(() => { prepare(); askGlow(); }).observe(page, { childList: true, subtree: true });
  prepare();
})();
