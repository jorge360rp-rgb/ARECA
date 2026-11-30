(() => {
  'use strict';

  const config = window.ARECA_CONFIG || {};
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const header = document.querySelector('.site-header');
  const menuButton = header?.querySelector('[aria-controls="menu-areca"]');
  const menu = document.querySelector('#menu-areca');
  const preferenceKey = 'areca-map-preference-v1';
  const city = 'Jerez de la Frontera';

  const root = document.documentElement;
  let cachedMotion;
  function motionTokens() {
    if (cachedMotion) return cachedMotion;
    const style = getComputedStyle(root);
    const value = (name) => parseFloat(style.getPropertyValue(`--motion-${name}`));
    cachedMotion = {
      ease: style.getPropertyValue('--ease').trim(),
      exit: style.getPropertyValue('--motion-exit-ease').trim(),
      quick: value('quick'),
      panel: value('panel'),
      nav: value('nav'),
      line: value('line'),
      heading: value('heading'),
      hero: value('hero'),
      fade: value('fade'),
      media: value('media'),
      step: value('stagger'),
      rise: value('rise'),
    };
    return cachedMotion;
  }
  const navLinks = [...document.querySelectorAll('.header-nav a, .menu-links a')];
  const linkedSections = new Set(navLinks.map(link => link.hash.slice(1)));
  let activeSection;
  function markCurrentSection(id) {
    if (id === activeSection) return;
    activeSection = id;
    navLinks.forEach(link => {
      if (id && link.hash === `#${id}`) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }

  // Un solo reloj para la profundidad, la barra y la luz de portada.
  const frameJobs = new Set();
  let nextFrame = 0;
  function scheduleFrame(job) {
    frameJobs.add(job);
    if (nextFrame) return;
    nextFrame = requestAnimationFrame(now => {
      nextFrame = 0;
      const jobs = [...frameJobs];
      frameJobs.clear();
      jobs.forEach(run => run(now));
    });
  }

  if (header && menuButton && menu) {
    const compactNav = window.matchMedia('(max-width: 760px)');
    let panelMotion;
    let closing = false;
    function animatePanel(opening, from) {
      const motion = motionTokens();
      panelMotion?.cancel();
      panelMotion = menu.animate([
        { opacity: from, translate: `0 ${(1 - from) * -7}px` },
        { opacity: opening ? 1 : 0, translate: opening ? '0 0' : '0 -7px' },
      ], { duration: opening ? motion.panel : motion.quick, easing: opening ? motion.ease : motion.exit, fill: 'forwards' });
      const animation = panelMotion;
      animation.finished.then(() => {
        if (!opening) menu.close();
        animation.cancel();
        panelMotion = undefined;
        closing = false;
      }, () => {});
    }
    function closeMenu(focusTarget) {
      if (!menu.open || closing) return;
      closing = true;
      menuButton.setAttribute('aria-expanded', 'false');
      focusTarget?.focus({ preventScroll: true });
      menu.inert = true;
      if (reducedMotion.matches) {
        panelMotion?.cancel();
        menu.close();
        panelMotion = undefined;
        closing = false;
        return;
      }
      animatePanel(false, Number(getComputedStyle(menu).opacity));
    }
    menuButton.addEventListener('click', () => {
      if (menu.open && !closing) {
        closeMenu(menuButton);
        return;
      }
      const from = menu.open ? Number(getComputedStyle(menu).opacity) : 0;
      if (!menu.open) menu.show();
      closing = false;
      menu.inert = false;
      menuButton.setAttribute('aria-expanded', 'true');
      if (!reducedMotion.matches) animatePanel(true, from);
      menu.querySelector('a').focus({ preventScroll: true });
    });
    reducedMotion.addEventListener('change', () => {
      if (!reducedMotion.matches) return;
      panelMotion?.cancel();
      panelMotion = undefined;
      if (closing) menu.close();
      closing = false;
    });
    header.addEventListener('click', (event) => {
      const link = event.target.closest('a[href]');
      if (!menu.open || !link) return;
      const fragment = link.getAttribute('href');
      closeMenu(fragment.startsWith('#') ? document.getElementById(fragment.slice(1)) : null);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menu.open) {
        event.preventDefault();
        closeMenu(menuButton);
      }
    });
    document.addEventListener('pointerdown', (event) => {
      if (menu.open && !header.contains(event.target)) closeMenu();
    });
    document.addEventListener('focusin', (event) => {
      if (menu.open && !header.contains(event.target)) closeMenu();
    });
    compactNav.addEventListener('change', () => {
      if (!compactNav.matches && menu.open) closeMenu(header.querySelector('.header-brand'));
    });

  }

  const navEdges = header ? [header.querySelector('.header-brand'), header.querySelector('.header-actions')] : [];
  const navTravel = new Map();
  function syncNav(y, surface, travel, hasHome) {
    if (!header) return;
    const previous = header.dataset.navMode;
    const mode = hasHome && y <= (previous === 'integrated' ? 46 : 12) ? 'integrated' : 'floating';
    const tone = mode === 'integrated' ? 'dark' : surface;
    if (header.dataset.navSurface !== tone) header.dataset.navSurface = tone;
    if (mode === previous) return;
    header.dataset.navMode = mode;
    if (!previous || !travel || reducedMotion.matches) return;
    const motion = motionTokens();
    // Solo los extremos se desplazan. Los enlaces conservan su posición central.
    navEdges.forEach((edge, index) => {
      const prior = navTravel.get(edge);
      const progress = prior?.animation.effect.getComputedTiming().progress ?? 1;
      const from = (prior ? prior.from * (1 - progress) : 0)
        + travel * (index ? 1 : -1) * (mode === 'floating' ? 1 : -1);
      prior?.animation.cancel();
      const animation = edge.animate([{ translate: `${from}px 0` }, { translate: '0 0' }],
        { duration: motion.nav, easing: motion.ease });
      navTravel.set(edge, { animation, from });
      animation.finished.then(() => navTravel.delete(edge), () => {});
    });
  }
  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches) return;
    navTravel.forEach(({ animation }) => animation.cancel());
    navTravel.clear();
  });

  const headingSelector = '.section-card h2, .section-card h3:not(.tarifas-panel h3)';
  const lineSelector = '.section-intro > p, .section-card p:not(.eyebrow):not(.form-status):not(.faq-list p):not(.tarifas-panel p), .section-card blockquote';
  const runningReveals = new Map();

  function trackReveal(element, animations, cleanUp = () => {}) {
    function finish() {
      if (!runningReveals.delete(finish)) return;
      animations.forEach(animation => animation.cancel());
      cleanUp();
    }
    runningReveals.set(finish, element);
    Promise.allSettled(animations.map(animation => animation.finished)).then(finish);
    return finish;
  }

  function clearReveals() {
    runningReveals.forEach((_, finish) => finish());
    document.querySelectorAll('.is-letter-pending, .is-chain-pending').forEach(show);
  }

  function show(element) {
    element.classList.remove('is-letter-pending', 'is-chain-pending');
  }

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) clearReveals();
  });
  window.addEventListener('pagehide', clearReveals);
  window.addEventListener('resize', () => {
    runningReveals.forEach((element, finish) => {
      if (element.classList.contains('has-motion-text')) finish();
    });
  });
  document.addEventListener('focusin', event => {
    let pending = event.target.closest?.('.is-chain-pending');
    while (pending) {
      show(pending);
      pending = pending.parentElement?.closest('.is-chain-pending');
    }
    runningReveals.forEach((element, finish) => {
      if (element.contains(event.target)) finish();
    });
  });

  const heroTitleMotion = {
    font: '700 1em "Delight"',
    fontWait: 350,
    duration: 1000,
    stagger: 80,
    lineStart: 420,
    cue: 0.65,
    rise: 1.08,
    opacityEnd: 0.6,
    settle: 0.995,
    ease: 'cubic-bezier(.16, 1, .3, 1)',
  };

  function measureHeroTitle(element) {
    const range = document.createRange();
    return [...element.querySelectorAll('.hero-line > span')].map(part => {
      const rows = [];
      const lineHeight = parseFloat(getComputedStyle(part).lineHeight);
      for (const word of part.textContent.matchAll(/\S+/g)) {
        range.setStart(part.firstChild, word.index);
        range.setEnd(part.firstChild, word.index + word[0].length);
        const { top } = range.getBoundingClientRect();
        if (!rows.length || Math.abs(rows.at(-1).top - top) > 1) rows.push({ top, words: [] });
        rows.at(-1).words.push(word[0]);
      }
      return { part, original: [...part.childNodes], rows, lineHeight };
    });
  }

  function animateHeroTitle(element, parts) {
    const timing = heroTitleMotion;
    const animations = [];
    let rowIndex = 0;
    let end = 0;
    const previousLabel = element.getAttribute('aria-label');

    function restore() {
      for (const { part, original } of parts) part.replaceChildren(...original);
      element.classList.remove('has-hero-title-masks');
      if (previousLabel === null) element.removeAttribute('aria-label');
      else element.setAttribute('aria-label', previousLabel);
      window.removeEventListener('resize', finish);
    }

    function finish() {
      runningReveals.delete(finish);
      animations.forEach(animation => animation.cancel());
      restore();
    }
    try {
      element.setAttribute('aria-label', element.textContent.trim().replace(/\s+/g, ' '));
      for (const { part, rows, lineHeight } of parts) {
        const fragment = document.createDocumentFragment();
        for (const { words } of rows) {
          const mask = document.createElement('span');
          mask.className = 'hero-title-mask';
          mask.setAttribute('aria-hidden', 'true');
          const rowDelay = rowIndex++ * timing.lineStart;
          words.forEach((word, index) => {
            if (index) mask.append(' ');
            const span = document.createElement('span');
            span.className = 'hero-title-word';
            span.textContent = word;
            mask.append(span);
            const delay = rowDelay + index * timing.stagger;
            const options = { duration: timing.duration, delay, fill: 'both' };
            animations.push(span.animate([
              { translate: `0 ${lineHeight * timing.rise}px` },
              { translate: 'none', offset: timing.settle },
              { translate: 'none' },
            ], { ...options, easing: timing.ease }));
            animations.push(span.animate([
              { opacity: 0 },
              { opacity: 1, offset: timing.opacityEnd },
              { opacity: 1 },
            ], options));
            end = Math.max(end, delay + timing.duration);
          });
          fragment.append(mask);
        }
        part.replaceChildren(fragment);
      }
      element.classList.add('has-hero-title-masks');
      runningReveals.set(finish, element);
      window.addEventListener('resize', finish, { once: true });
      Promise.all(animations.map(animation => animation.finished)).then(() => {
        // Conserva el último fotograma. Al redimensionar vuelve el flujo nativo.
        runningReveals.delete(finish);
      }, () => {});
    } catch (error) {
      finish();
      throw error;
    }
    return { end, finish };
  }

  function prepareChain(heading, items) {
    heading.classList.add('is-letter-pending');
    items.forEach(item => item.classList.add('is-chain-pending'));
  }
  function fadeIn(element, { duration, delay = 0, rise = 0 } = {}) {
    const motion = motionTokens();
    duration ??= motion.fade;
    show(element);
    if (!reducedMotion.matches && !element.contains(document.activeElement)) {
      trackReveal(element, [element.animate([
        { opacity: 0, translate: `0 ${rise}px` },
        { opacity: 1, translate: '0 0' },
      ], { duration, delay, fill: 'backwards', easing: motion.ease })]);
    }
    return duration;
  }

  function readLines(element) {
    // Solo una lectura de Range por texto. El original fija las líneas y su caja.
    if ([...element.children].some(child => child.tagName !== 'BR')) return null;
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()].filter(rect => rect.width > 0);
    if (!rects.length) return null;
    const box = element.getBoundingClientRect();
    const scale = box.height / element.offsetHeight || 1;
    const bounds = [];
    for (const rect of rects) {
      const top = (rect.top - box.top) / scale;
      const bottom = (rect.bottom - box.top) / scale;
      if (bounds.length && Math.abs(bounds.at(-1).top - top) < 2) continue;
      bounds.push({ top, bottom });
    }
    return bounds;
  }

  function revealLines(element, lines, { delay = 0, duration } = {}) {
    const motion = motionTokens();
    duration ??= motion.line;
    if (reducedMotion.matches || !lines) return fadeIn(element, { duration, delay, rise: motion.rise });
    const source = document.createElement('span');
    source.className = 'motion-text-source';
    source.append(...element.childNodes);
    const overlay = document.createElement('span');
    overlay.className = 'motion-text-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    const animations = [];
    const step = Math.min(motion.step, motion.quick / Math.max(1, lines.length - 1));
    lines.forEach(({ top, bottom }, index) => {
      const before = lines[index - 1];
      const after = lines[index + 1];
      const start = before ? (before.bottom + top) / 2 : top - 4;
      const end = after ? (bottom + after.top) / 2 : bottom + 4;
      const mask = document.createElement('span');
      mask.className = 'motion-text-mask';
      mask.style.top = `${start}px`;
      mask.style.height = `${end - start}px`;
      const lineWindow = document.createElement('span');
      lineWindow.className = 'motion-text-window';
      const line = source.cloneNode(true);
      line.className = 'motion-text-line';
      line.style.top = `${-start}px`;
      lineWindow.append(line);
      mask.append(lineWindow);
      overlay.append(mask);
      animations.push(lineWindow.animate([
        { opacity: 0, translate: `0 ${Math.min(end - start, 40)}px` },
        { opacity: 1, translate: '0 0' },
      ], { duration, delay: delay + index * step, fill: 'backwards', easing: motion.ease }));
    });
    element.classList.add('has-motion-text');
    element.append(source, overlay);
    show(element);
    trackReveal(element, animations, () => {
      overlay.remove();
      source.replaceWith(...source.childNodes);
      element.classList.remove('has-motion-text');
    });
    return duration + (lines.length - 1) * step;
  }

  // Los elementos visibles se miden juntos, antes de escribir capas y animaciones.
  const textJobs = new Map();
  function paintText() {
    const batch = [...textJobs].map(([element, run]) => [run, reducedMotion.matches ? null : readLines(element)]);
    textJobs.clear();
    batch.forEach(([run, lines]) => run(lines));
  }
  function queueText(element, run = lines => revealLines(element, lines)) {
    textJobs.set(element, run);
    scheduleFrame(paintText);
  }
  function duringFinalPart(start, duration) {
    return start + duration * 0.68;
  }

  const heroTitle = document.querySelector('#hero-heading');
  const navigationType = performance.getEntriesByType('navigation')[0]?.type;
  if (heroTitle && !reducedMotion.matches &&
    ['', '#inicio'].includes(location.hash) && navigationType !== 'back_forward') {
    const subtitle = document.querySelector('.hero-description');
    const actions = [...document.querySelectorAll('.hero-actions a')];
    const intro = [heroTitle, subtitle, ...actions];
    const canAnimate = !performance.getEntriesByName('first-contentful-paint').length && document.fonts;
    if (canAnimate) {
      prepareChain(heroTitle, [subtitle, ...actions]);
      const watchdog = setTimeout(() => intro.forEach(show), heroTitleMotion.fontWait);

      async function enter() {
        let finish;
        try {
          const faces = await document.fonts.load(heroTitleMotion.font, heroTitle.textContent);
          await document.fonts.ready;
          if (!heroTitle.classList.contains('is-letter-pending')) return;
          if (reducedMotion.matches || scrollY >= 4 || !faces.length) return;

          const parts = measureHeroTitle(heroTitle);
          const subtitleLines = readLines(subtitle);
          const title = animateHeroTitle(heroTitle, parts);
          finish = title.finish;
          const cue = title.end * heroTitleMotion.cue;
          const subtitleTime = revealLines(subtitle, subtitleLines, { delay: cue });
          const actionCue = duringFinalPart(cue, subtitleTime);
          const motion = motionTokens();
          actions.forEach((action, index) => fadeIn(action, {
            delay: actionCue + index * motion.step, rise: motion.rise,
          }));
        } catch {
          finish?.();
        } finally {
          clearTimeout(watchdog);
          intro.forEach(show);
        }
      }
      // Deja que el navegador descubra las fuentes y monte el primer layout.
      scheduleFrame(() => scheduleFrame(enter));
    }
  }

  const serviceDeck = document.querySelector('.service-deck');
  if (serviceDeck) {
    const panels = [...serviceDeck.children];
    const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
    let hoverTimer;
    function openService(active) {
      serviceDeck.dataset.active = String(panels.indexOf(active));
      for (const panel of panels) {
        const open = panel === active;
        panel.classList.toggle('is-open', open);
        panel.querySelector('[data-service-toggle]').setAttribute('aria-expanded', String(open));
        panel.querySelector('.service-more').inert = !open;
      }
    }
    function openLinkedService() {
      const linked = panels.find(panel => '#' + panel.id === location.hash);
      if (linked) openService(linked);
    }
    for (const panel of panels) {
      const toggle = panel.querySelector('[data-service-toggle]');
      toggle.disabled = false;
      toggle.addEventListener('click', () => openService(panel));
      panel.addEventListener('pointerenter', event => {
        if (!finePointer.matches || event.pointerType === 'touch' || serviceDeck.querySelector('.service-more :focus')) return;
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => openService(panel), 120);
      });
      panel.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
      panel.querySelector('.service-rates').addEventListener('click', () => {
        document.getElementById(panel.id === 'pilates' ? 'tab-pilates' : 'tab-fisio').click();
      });
    }
    openService(panels[0]);
    openLinkedService();
    window.addEventListener('hashchange', openLinkedService);
  }

  const servicesTitle = document.querySelector('#services-title');
  if (servicesTitle && serviceDeck && 'IntersectionObserver' in window && !reducedMotion.matches) {
    prepareChain(servicesTitle, [serviceDeck]);
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const element = entry.target;
        observer.unobserve(element);
        show(element);
        if (reducedMotion.matches) continue;
        if (element === serviceDeck) {
          fadeIn(element, { duration: 700, delay: 160, rise: 24 });
          continue;
        }
        const children = [...element.childNodes];
        const fragment = document.createDocumentFragment();
        const words = element.textContent.trim().split(/\s+/).map((word, index) => {
          const mask = document.createElement('span');
          const text = document.createElement('span');
          mask.className = 'service-word-mask';
          text.textContent = word;
          mask.append(text);
          if (index) fragment.append(' ');
          fragment.append(mask);
          return text;
        });
        element.replaceChildren(fragment);
        const animations = words.map((word, index) => word.animate(
          { transform: ['translateY(115%)', 'translateY(0)'] },
          { duration: 700, delay: index * 60, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }
        ));
        trackReveal(element, animations, () => element.replaceChildren(...children));
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    observer.observe(servicesTitle);
    observer.observe(serviceDeck);
    reducedMotion.addEventListener('change', () => {
      if (reducedMotion.matches) observer.disconnect();
    });
  }

  const sequenceMotion = window.matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 620px)');
  const stackedGallery = window.matchMedia('(max-width: 760px)');
  const sequences = [...document.querySelectorAll('[data-sequence]')].map(section => ({
    section, track: section.querySelector('.sequence-track'), stage: section.querySelector('.sequence-stage'),
    steps: [...section.querySelectorAll('[data-sequence-item]')], active: -1,
  }));
  const revealedGallery = new WeakSet();
  const galleryObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      galleryObserver.unobserve(target);
      revealedGallery.add(target);
      fadeIn(target, { duration: motionTokens().media, rise: 14 });
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }) : null;
  function setupSequences() {
    galleryObserver?.disconnect();
    for (const { section, track, steps } of sequences) {
      const gallery = section.dataset.sequence === 'gallery';
      const pinned = sequenceMotion.matches && !(gallery && stackedGallery.matches);
      section.classList.toggle('has-sequence', pinned);
      track.style.setProperty('--sequence-count', steps.length);
      for (const step of steps) {
        if (!pinned) step.classList.remove('is-step-visible');
        if (!gallery) continue;
        const pending = stackedGallery.matches && !reducedMotion.matches && galleryObserver && !revealedGallery.has(step);
        step.classList.toggle('is-chain-pending', Boolean(pending));
        if (pending) galleryObserver.observe(step);
      }
    }
    sequences.forEach(sequence => { sequence.active = -1; });
  }
  const revealedText = new WeakSet();
  function revealStepText(step) {
    step.querySelectorAll('h3, p').forEach(element => {
      if (revealedText.has(element)) return;
      revealedText.add(element);
      queueText(element, lines => revealLines(element, lines, element.matches('p')
        ? { delay: motionTokens().step } : { duration: motionTokens().heading }));
    });
  }
  // Las medidas se leen una vez (y al cambiar el layout), no en cada frame de scroll.
  function measureSequences(y) {
    for (const sequence of sequences) {
      const { section, track, stage, steps } = sequence;
      if (!section.classList.contains('has-sequence')) {
        sequence.metrics = null;
        continue;
      }
      sequence.metrics = {
        pin: parseFloat(getComputedStyle(stage).top) || 0,
        top: track.getBoundingClientRect().top + y,
        stepLength: (track.offsetHeight - stage.offsetHeight) / steps.length,
      };
    }
  }
  function paintSequences(y) {
    if (!sequenceMotion.matches) return;
    for (const sequence of sequences) {
      const { section, steps, metrics } = sequence;
      if (!metrics || !section.classList.contains('has-sequence')) continue;
      const distance = metrics.pin - (metrics.top - y);
      const count = metrics.stepLength > 0
        ? Math.max(0, Math.min(steps.length, 1 + Math.floor(distance / metrics.stepLength))) : steps.length;
      if (count === sequence.active) continue;
      sequence.active = count;
      steps.forEach((step, index) => {
        step.classList.toggle('is-step-visible', index < count);
        if (index < count && section.dataset.sequence === 'method') revealStepText(step);
      });
    }
  }
  setupSequences();

  if ('IntersectionObserver' in window) {
    const targets = new Map();
    const media = '.section-card .service-image, .section-card .team-art';
    for (const group of document.querySelectorAll('[data-reveal]')) {
      const items = group.querySelectorAll('[data-reveal-item]');
      (items.length ? [...items] : [group]).forEach((item, index) => {
        if (item.closest('#servicios, #tarifas, #simulador')) return;
        targets.set(item, Math.min(index, 4));
      });
    }
    document.querySelectorAll(`${headingSelector}, ${lineSelector}, ${media}`).forEach((item) => {
      if (item.closest('#servicios, #tarifas, #simulador')) return;
      if (item.closest('[data-sequence-item]') && sequenceMotion.matches) return;
      if (!reducedMotion.matches) {
        if (item.matches(headingSelector)) item.classList.add('is-letter-pending');
        else if (item.matches(lineSelector)) item.classList.add('is-chain-pending');
      }
      if (!targets.has(item)) targets.set(item, 0);
    });

    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (reducedMotion.matches) continue;
        if (target.matches(headingSelector)) queueText(target, lines => revealLines(target, lines, { duration: motionTokens().heading }));
        else if (target.matches(lineSelector)) queueText(target);
        else if (target.matches(media)) target.classList.add('is-revealing-media');
        else {
          target.style.setProperty('--reveal-order', targets.get(target));
          target.classList.add('is-revealing');
        }
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    targets.forEach((_, element) => observer.observe(element));
  }

  const hero = document.querySelector('[data-hero-card]');
  if (hero) {
    const main = hero.parentElement;
    const cards = [...main.querySelectorAll('.section-card')].map(element => ({
      element, translate: '', scale: '', live: false,
    }));
    const stack = [hero, ...cards.map(card => card.element)];
    const depths = stack.map(() => 0);
    // Elementos reales (no pseudo-elementos ni variables CSS heredadas): el navegador puede moverlos y
    // fundirlos sin recalcular estilos de todo el texto que hay dentro de cada tarjeta.
    const veils = stack.map((element) => {
      const veil = document.createElement('span');
      veil.className = 'depth-veil';
      veil.hidden = true;
      veil.setAttribute('aria-hidden', 'true');
      element.append(veil);
      return veil;
    });
    const wash = document.createElement('span');
    wash.className = 'hero-wash';
    wash.setAttribute('aria-hidden', 'true');
    hero.prepend(wash);
    hero.classList.add('has-wash');

    const unit = (value) => Math.min(1, Math.max(0, value));
    const smooth = (value) => value * value * (3 - 2 * value);
    let layout = null;
    let hasMeasuredLayout = false;
    let heroLive = false;
    let heroTranslate = '';
    const footer = document.querySelector('.footer[data-nav-tone]');
    const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(invalidate) : null;

    // Todas las lecturas de layout ocurren aquí, una vez, y no en cada frame.
    function measure(y) {
      const mainTop = main.getBoundingClientRect().top + y;
      const motionStyle = getComputedStyle(root);
      const rem = parseFloat(motionStyle.fontSize) || 16;
      const viewportWidth = root.clientWidth;
      const navGutter = Math.min(2 * rem, Math.max(0.5 * rem, innerWidth * 0.03));
      const navWidth = (variant) => Math.min(viewportWidth - 2 * navGutter,
        parseFloat(motionStyle.getPropertyValue(`--nav-${variant}`)) * rem);
      layout = {
        height: window.innerHeight,
        width: window.innerWidth,
        rem,
        navLine: header ? header.offsetTop + header.offsetHeight / 2 : 0,
        anchorLine: parseFloat(motionStyle.scrollPaddingTop) || 0,
        navTravel: (navWidth('wide') - navWidth('compact')) / 2,
        footerTop: footer ? footer.getBoundingClientRect().top + y : Infinity,
        heroTop: mainTop + hero.offsetTop,
        heroHeight: hero.offsetHeight,
        cards: cards.map(({ element }) => ({
          top: mainTop + element.offsetTop,
          height: element.offsetHeight,
          anchorMargin: linkedSections.has(element.id)
            ? parseFloat(getComputedStyle(element).scrollMarginBlockStart) || 0 : 0,
        })),
      };
      if (!reducedMotion.matches) measureSequences(y);
      hasMeasuredLayout = true;
    }
    function invalidate() {
      layout = null;
      if (hasMeasuredLayout || !['', '#inicio'].includes(location.hash)) queueScroll();
    }
    function clearMotion() {
      heroTranslate = '';
      hero.style.translate = '';
      hero.style.willChange = '';
      heroLive = false;
      cards.forEach((card) => {
        card.element.style.translate = '';
        card.element.style.scale = '';
        card.element.style.willChange = '';
        card.translate = card.scale = '';
        card.live = false;
      });
      veils.forEach((veil, index) => { veil.hidden = true; depths[index] = 0; });
    }

    function paintScroll() {
      const y = window.scrollY;
      if (!hasMeasuredLayout && y === 0 && ['', '#inicio'].includes(location.hash)) return;
      if (!layout) measure(y);
      const { height, width, rem, heroTop, heroHeight } = layout;
      const targetId = location.hash.slice(1);

      // Las tarjetas siguen directamente el desplazamiento nativo.
      const animated = !reducedMotion.matches;
      const distance = Math.min(heroHeight, Math.max(0, y - heroTop));
      const lift = animated ? Math.min(distance * 0.22, height * 0.19) : 0;
      const heroOffset = lift > 0.05 ? `0 ${lift.toFixed(1)}px` : '';
      // CSSOM normaliza «0» a «0px». La caché compara el valor que escribimos.
      if (heroTranslate !== heroOffset) {
        heroTranslate = heroOffset;
        hero.style.translate = heroOffset;
      }
      const live = animated && y > heroTop && y < heroTop + heroHeight + 8;
      if (live !== heroLive) {
        heroLive = live;
        hero.style.willChange = live ? 'translate' : '';
      }

      const offset = Math.min(Math.max(1.75 * rem, width * 0.05), 4.5 * rem);
      const states = cards.map((card, index) => {
        const { top, height: cardHeight } = layout.cards[index];
        const edge = top - y;
        const nextEdge = layout.cards[index + 1] ? layout.cards[index + 1].top - y : height;
        const arrival = card.element.id && card.element.id === targetId
          ? 1 : smooth(unit((height - edge) / (height * 0.42)));
        const incoming = smooth(unit((height * 0.96 - nextEdge) / (height * 0.52)));
        const hold = Math.min(Math.max(0, -edge) * 0.23, height * 0.19) * incoming;
        const retreat = unit(hold / (height * 0.19));
        const sequenced = !animated || card.element.id === 'tarifas' || card.element.classList.contains('has-sequence');
        return {
          edge, cardHeight, sequenced,
          shift: sequenced ? 0 : hold + (1 - arrival) * offset,
          scale: sequenced ? 1 : 0.965 + arrival * 0.035 - retreat * 0.032,
        };
      });

      // Las tarjetas posteriores se pintan por delante en el solapamiento.
      let surface = heroTop - y + heroHeight + lift > layout.navLine ? 'dark' : 'light';
      let current = '';
      states.forEach(({ edge, shift, scale, cardHeight }, index) => {
        const card = cards[index].element;
        const top = edge + shift;
        if (top <= layout.navLine && top + cardHeight * scale > layout.navLine) {
          surface = card.dataset.navTone ?? 'light';
        }
        // Alinea el indicador con la posición a la que aterriza el ancla nativa.
        if (linkedSections.has(card.id) && top <= layout.anchorLine + layout.cards[index].anchorMargin + 2) {
          current = card.id;
        }
      });
      if (layout.footerTop - y <= layout.navLine) surface = 'dark';
      markCurrentSection(current);
      syncNav(y, surface, layout.navTravel, true);
      if (!animated) return;

      states.forEach((state, index) => {
        const card = cards[index];
        const translate = state.sequenced ? '' : `0 ${state.shift.toFixed(1)}px`;
        const scale = state.sequenced ? '' : state.scale.toFixed(4);
        if (card.translate !== translate) {
          card.translate = translate;
          card.element.style.translate = translate;
        }
        if (card.scale !== scale) {
          card.scale = scale;
          card.element.style.scale = scale;
        }
        // Solo las tarjetas cercanas a la pantalla ocupan una capa propia en la GPU.
        const near = !state.sequenced && state.edge < height * 1.35 && state.edge + state.cardHeight > -height * 0.35;
        if (card.live !== near) {
          card.live = near;
          card.element.style.willChange = near ? 'translate, scale' : '';
        }
      });

      // La profundidad se calcula con los mismos números, sin leer getBoundingClientRect.
      const hasScrolled = y > 1;
      states.forEach((ahead, index) => {
        const behind = states[index - 1];
        const aheadEdge = ahead.edge + ahead.shift;
        const behindBottom = behind
          ? behind.edge + behind.shift + behind.cardHeight * behind.scale
          : heroTop - y + heroHeight + lift;
        let depth = 0;
        if (hasScrolled && behindBottom > 0 && aheadEdge > 0 && aheadEdge < height) {
          const visible = unit((height * 0.9 - aheadEdge) / (height * (index === 0 ? 0.34 : 0.42)));
          const proximity = 1 - unit((aheadEdge - behindBottom) / (height * 0.18));
          depth = Math.round(visible * proximity * 100) / 100;
        }
        if (depths[index] === depth) return;
        depths[index] = depth;
        veils[index].hidden = depth <= 0;
        veils[index].style.opacity = String(depth);
      });
      paintSequences(y);
    }
    function queueScroll() {
      scheduleFrame(paintScroll);
    }
    window.addEventListener('scroll', queueScroll, { passive: true });
    window.addEventListener('resize', invalidate);
    window.addEventListener('hashchange', queueScroll);
    window.addEventListener('pageshow', event => {
      invalidate();
      if (event.persisted || navigationType === 'back_forward') queueScroll();
    });
    [hero, ...cards.map(card => card.element)].forEach(card => resizeObserver?.observe(card));
    // El getter fonts.ready puede forzar el layout para descubrir fuentes pendientes.
    document.fonts?.addEventListener('loadingdone', invalidate);
    sequenceMotion.addEventListener('change', () => {
      setupSequences();
      invalidate();
    });
    stackedGallery.addEventListener('change', () => {
      setupSequences();
      invalidate();
    });
    reducedMotion.addEventListener('change', () => {
      if (reducedMotion.matches) clearMotion();
      invalidate();
    });
    invalidate();

    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    let lightTime;
    let washX = 0;
    let washY = 0;
    let targetX = 0;
    let targetY = 0;

    function paintLight(now) {
      if (reducedMotion.matches || !finePointer.matches) return;
      const blend = 1 - Math.exp(-Math.min(32, lightTime === undefined ? 16 : now - lightTime) / 170);
      lightTime = now;
      washX += (targetX - washX) * blend;
      washY += (targetY - washY) * blend;
      if (Math.abs(washX - targetX) < 0.25) washX = targetX;
      if (Math.abs(washY - targetY) < 0.25) washY = targetY;
      wash.style.translate = `${washX.toFixed(1)}px ${washY.toFixed(1)}px`;
      if (washX !== targetX || washY !== targetY) scheduleFrame(paintLight);
      else lightTime = undefined;
    }
    hero.addEventListener('pointermove', ({ clientX, clientY, pointerType }) => {
      if (pointerType === 'touch' || reducedMotion.matches || !finePointer.matches) return;
      const width = layout?.width ?? innerWidth;
      const height = layout?.height ?? innerHeight;
      targetX = (unit(clientX / width) - 0.5) * Math.min(width * 0.28, 360);
      targetY = (unit(clientY / height) - 0.5) * Math.min(height * 0.27, 230);
      scheduleFrame(paintLight);
    }, { passive: true });
    hero.addEventListener('pointerleave', () => {
      targetX = 0;
      targetY = 0;
      if (finePointer.matches && !reducedMotion.matches) scheduleFrame(paintLight);
    });
    reducedMotion.addEventListener('change', () => {
      if (!reducedMotion.matches) return;
      lightTime = undefined;
      washX = washY = targetX = targetY = 0;
      wash.style.translate = '';
    });
  } else {
    syncNav(0, 'dark', 0, false);
    markCurrentSection(location.hash.slice(1));
  }

  // Las preguntas mantienen el flujo de details; solo se anima la respuesta.
  document.querySelectorAll('.faq-list:not(.tarifas-conditions) details').forEach(details => {
    const summary = details.querySelector('summary');
    const answer = details.querySelector('p');
    let animation;
    let opening = details.open;

    function settle() {
      details.open = opening;
      animation?.cancel();
      animation = undefined;
    }

    summary.addEventListener('click', event => {
      if (reducedMotion.matches || !answer?.animate) return;
      event.preventDefault();
      const motion = motionTokens();
      const from = animation ? Number(getComputedStyle(answer).opacity) : Number(details.open);
      opening = !opening;
      animation?.cancel();
      if (opening) details.open = true;
      animation = answer.animate([
        { opacity: from, translate: `0 ${(1 - from) * -8}px` },
        { opacity: Number(opening), translate: opening ? '0 0' : '0 -8px' },
      ], { duration: opening ? motion.line : motion.quick, easing: opening ? motion.ease : motion.exit, fill: 'forwards' });
      animation.finished.then(settle, () => {});
    });
    details.addEventListener('toggle', () => {
      if (!animation) opening = details.open;
    });
    reducedMotion.addEventListener('change', () => {
      if (reducedMotion.matches && animation) settle();
    });
  });

  // Tarifas: pestañas accesibles con indicador deslizante y cambio de panel con altura animada.
  const treatmentList = document.querySelector('.treatment-list');
  if (treatmentList) {
    const choices = [...treatmentList.querySelectorAll('button')];
    const preview = document.getElementById('treatment-preview');
    const firstScene = preview.querySelector('.treatment-scene');
    const scenes = choices.map((button, index) => {
      const label = button.textContent.trim();
      button.setAttribute('aria-label', label);
      const line = button.querySelector('.treatment-mask > span');
      line.setAttribute('aria-hidden', 'true');
      line.replaceChildren();
      label.split(' ').forEach((word, position) => {
        if (position) line.append(' ');
        const mask = document.createElement('span');
        mask.className = 'treatment-word';
        mask.style.setProperty('--word-delay', position * 32 + 'ms');
        const ink = document.createElement('span');
        ink.dataset.word = word;
        ink.textContent = word;
        mask.append(ink);
        line.append(mask);
      });
      const scene = index ? firstScene.cloneNode(true) : firstScene;
      if (index) {
        scene.dataset.view = String(index);
        scene.classList.remove('is-current');
        scene.setAttribute('aria-hidden', 'true');
        scene.querySelector('.treatment-name').textContent = label;
        preview.append(scene);
      }
      return scene;
    });
    function choose(button, index) {
      if (button.getAttribute('aria-pressed') === 'true') return;
      choices.forEach(choice => choice.setAttribute('aria-pressed', String(choice === button)));
      scenes.forEach((scene, i) => {
        scene.classList.toggle('is-current', i === index);
        scene.setAttribute('aria-hidden', String(i !== index));
      });
    }
    choices.forEach((button, index) => {
      button.addEventListener('click', () => {
        treatmentList.setAttribute('data-activated', '');
        choose(button, index);
      });
      button.addEventListener('focus', () => choose(button, index));
      button.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') choose(button, index);
      });
    });
    if ('IntersectionObserver' in window && !reducedMotion.matches) {
      const observer = new IntersectionObserver(entries => {
        entries.filter(entry => entry.isIntersecting).forEach(({ target }, order) => {
          observer.unobserve(target);
          target.style.setProperty('--row-delay', Math.min(order, 4) * 55 + 'ms');
          target.classList.add('row-visible');
        });
      }, { threshold: .1 });
      treatmentList.classList.add('has-row-motion');
      choices.forEach(button => observer.observe(button.parentElement));
      reducedMotion.addEventListener('change', () => {
        if (reducedMotion.matches) {
          observer.disconnect();
          treatmentList.classList.remove('has-row-motion');
        }
      });
    }
  }

  const planner = document.querySelector('.planner');
  if (planner) {
    const controls = planner.querySelector('.planner-controls');
    const result = planner.querySelector('.ticket-result');
    const currency = new Intl.NumberFormat('es-ES', {
      style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2,
    });
    const prices = new Map([...document.querySelectorAll('[data-session-price]')].map(row => [
      row.dataset.sessionPrice, Number(row.querySelector('.tarifas-price').textContent.replace('€', '').trim().replace(',', '.')),
    ]));
    function updateTicket() {
      const service = controls.querySelector('[name="planner-service"]:checked').value;
      controls.querySelectorAll('[data-for]').forEach(group => { group.hidden = group.dataset.for !== service; });
      planner.querySelector('.ticket-head span').textContent = service === 'fisio' ? 'Fisioterapia' : 'Pilates máquinas';
      const stamps = planner.querySelector('.ticket-stamps');
      stamps.hidden = false;
      if (service === 'pilates') {
        const plan = controls.querySelector('[name="pilates-plan"]:checked').value;
        const key = 'pilates-' + plan;
        const row = document.querySelector('[data-session-price="' + key + '"]');
        const price = prices.get(key);
        result.querySelector('.ticket-selection').textContent = row.querySelector('.tarifas-name').textContent;
        result.querySelector('.ticket-total').textContent = currency.format(price);
        result.querySelector('.ticket-rate').textContent = plan === 'monthly' ? 'Al mes · 2 clases por semana'
          : plan === 'pack' ? currency.format(price / 8) + ' por clase' : 'Por clase';
        result.querySelector('.ticket-difference').textContent = plan === 'pack'
          ? 'Ahorras ' + currency.format(prices.get('pilates-single') * 8 - price) + ' frente a 8 clases sueltas.'
          : row.querySelector('small').textContent;
        stamps.hidden = plan === 'monthly';
        stamps.querySelectorAll('i').forEach((stamp, index) => stamp.classList.toggle('filled', plan === 'pack' || index === 0));
        return;
      }
      const minutes = controls.querySelector('[name="minutes"]:checked').value;
      const visits = Number(controls.querySelector('[name="visits"]:checked').value);
      const price = prices.get(minutes + '-' + visits);
      const savings = visits * prices.get(minutes + '-1') - price;
      result.querySelector('.ticket-selection').textContent = visits + (visits === 1 ? ' sesión de ' : ' sesiones de ') + minutes + ' minutos';
      result.querySelector('.ticket-total').textContent = currency.format(price);
      result.querySelector('.ticket-rate').textContent = currency.format(price / visits) + ' por sesión';
      result.querySelector('.ticket-difference').textContent = savings
        ? 'Ahorras ' + currency.format(savings) + ' frente a ' + visits + ' sesiones sueltas.' : 'Precio de una sesión individual.';
      planner.querySelectorAll('.ticket-stamps i').forEach((stamp, index) => stamp.classList.toggle('filled', index < visits));
    }
    controls.hidden = false;
    updateTicket();
    controls.addEventListener('change', () => {
      updateTicket();
      result.getAnimations().forEach(animation => animation.cancel());
      if (!reducedMotion.matches) result.animate({ translate: ['0 5px', '0 0'] }, { duration: 320, easing: 'ease-out' });
    });
    planner.querySelector('.planner-link').addEventListener('click', () => document.getElementById('tab-' + controls.querySelector('[name="planner-service"]:checked').value).click());
  }

  const tarifas = document.querySelector('.tarifas');
  if (tarifas) {
    const conditions = tarifas.querySelector('details');
    const body = conditions.querySelector('.conditions-body');
    let disclosure;
    let expanded = conditions.open;
    function finishDisclosure() {
      conditions.open = expanded;
      disclosure?.cancel();
      disclosure = undefined;
    }
    conditions.querySelector('summary').addEventListener('click', event => {
      if (reducedMotion.matches || !body.animate) return;
      event.preventDefault();
      expanded = disclosure ? !expanded : !conditions.open;
      if (disclosure) {
        disclosure.reverse();
        return;
      }
      conditions.open = true;
      const frames = [{ height: '0px' }, { height: body.scrollHeight + 'px' }];
      disclosure = body.animate(expanded ? frames : frames.reverse(), {
        duration: 430, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both',
      });
      disclosure.onfinish = finishDisclosure;
    });
    reducedMotion.addEventListener('change', () => {
      if (reducedMotion.matches && disclosure) finishDisclosure();
    });
    const tabs = [...tarifas.querySelectorAll('[role="tab"]')];
    const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
    const list = tarifas.querySelector('.tarifas-tabs');
    const marker = tarifas.querySelector('.tarifas-marker');
    const stage = tarifas.querySelector('.tarifas-stage');
    let fade;
    function displayPanel(index) {
      panels.forEach((panel, i) => {
        panel.hidden = i !== index;
        panel.inert = panel.hidden;
      });
    }
    function finishChange() {
      fade?.cancel();
      fade = undefined;
      displayPanel(selected());
    }
    const selected = () => Math.max(0, tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true'));
    function syncEdges() {
      const left = list.scrollLeft > 1;
      const right = list.scrollWidth - list.clientWidth - list.scrollLeft > 1;
      list.classList.toggle('more-left', left);
      list.classList.toggle('more-right', right);
    }
    list.addEventListener('scroll', syncEdges, { passive: true });
    function place(index, smooth) {
      syncEdges();
      const tab = tabs[index];
      marker.style.translate = `${tab.offsetLeft}px 0`;
      marker.style.width = `${tab.offsetWidth}px`;
      if (list.scrollWidth > list.clientWidth) {
        list.scrollTo({
          left: index === 0 ? 0 : index === tabs.length - 1 ? list.scrollWidth
            : tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2,
          behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto',
        });
      }
    }
    function select(index, { focus = false } = {}) {
      const previous = selected();
      if (index === previous) return;
      const opacity = Number(getComputedStyle(stage).opacity);
      fade?.cancel();
      tabs.forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
      });
      place(index, true);
      if (focus) tabs[index].focus({ preventScroll: true });
      if (reducedMotion.matches || !stage.animate) {
        finishChange();
        return;
      }
      // Un solo fundido evita que dos listas de precios se lean a la vez.
      const exit = stage.animate({ opacity: [opacity, 0] }, {
        duration: 135 * opacity, easing: 'ease-in', fill: 'forwards',
      });
      fade = exit;
      exit.onfinish = () => {
        if (fade !== exit) return;
        displayPanel(index);
        exit.cancel();
        fade = stage.animate({ opacity: [0, 1] }, { duration: 260, easing: 'ease-out' });
      };
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => select(index));
      tab.addEventListener('keydown', (event) => {
        const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(next, { focus: true });
      });
    });
    window.addEventListener('resize', () => place(selected(), false));
    document.fonts?.addEventListener('loadingdone', () => place(selected(), false));
    reducedMotion.addEventListener('change', ({ matches }) => {
      if (!matches) return;
      finishChange();
    });
    // El HTML ya marca el panel inicial. Alinea el indicador en el próximo fotograma.
    scheduleFrame(() => place(selected(), false));
  }

  const gallery = document.querySelector('[data-gallery-dialog]');
  let thumbnail;
  let photoAnimation;
  let photoExit;
  function closePhoto() {
    if (!gallery.open || photoExit) return;
    if (reducedMotion.matches) {
      gallery.close();
      return;
    }
    const motion = motionTokens();
    photoExit = gallery.animate([
      { opacity: 1, translate: '0 0' },
      { opacity: 0, translate: `0 ${motion.rise}px` },
    ], { duration: motion.quick, easing: motion.exit, fill: 'forwards' });
    photoExit.finished.then(() => gallery.close(), () => {});
  }
  gallery?.querySelector('[data-close-photo]')?.addEventListener('click', closePhoto);
  gallery?.addEventListener('cancel', event => {
    event.preventDefault();
    closePhoto();
  });
  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches) return;
    photoAnimation?.cancel();
    if (photoExit) gallery.close();
  });
  gallery?.addEventListener('close', () => {
    photoAnimation?.cancel();
    photoExit?.cancel();
    photoAnimation = photoExit = undefined;
    gallery.querySelector('img').removeAttribute('src');
    thumbnail?.focus({ preventScroll: true });
  });

  document.querySelectorAll('[data-gallery-image]').forEach((button) => {
    button.addEventListener('click', () => {
      thumbnail = button;
      const photo = gallery.querySelector('img');
      const image = button.querySelector('img');
      const caption = button.closest('figure').querySelector('figcaption').textContent.trim();
      photo.src = button.dataset.galleryImage || image.currentSrc || image.src;
      photo.alt = image.alt || caption;
      gallery.querySelector('#photo-title').textContent = caption;
      gallery.showModal();
      if (reducedMotion.matches || !image.animate) return;

      const from = image.getBoundingClientRect();
      const to = photo.parentElement.getBoundingClientRect();
      if (!from.width || !to.width || !to.height) return;
      const motion = motionTokens();
      photoAnimation = photo.parentElement.animate([
        { transformOrigin: 'top left', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
        { transformOrigin: 'top left', transform: 'none' },
      ], { duration: motion.line, easing: motion.ease });
    });
  });

  const seenAddress = config.address?.trim();
  if (seenAddress) {
    document.querySelectorAll('[data-clinic-address]').forEach((node) => { node.textContent = `${seenAddress}, ${city}`; });
  }
  if (config.hours?.trim()) {
    document.querySelectorAll('[data-clinic-hours]').forEach((node) => { node.textContent = config.hours; });
  }
  document.querySelectorAll('[data-year]').forEach((node) => { node.textContent = new Date().getFullYear(); });
  const addressQuery = seenAddress ? `${seenAddress}, ${city}` : city;
  const directions = new URL('https://www.google.com/maps/search/');
  directions.searchParams.set('api', '1');
  directions.searchParams.set('query', addressQuery);
  document.querySelectorAll('[data-directions]').forEach((link) => { link.href = directions.href; });

  const contact = document.querySelector('.contact-location');
  const phone = config.phone?.replace(/[^+\d]/g, '');
  if (contact && phone) {
    const link = document.createElement('a');
    link.className = 'text-link';
    link.href = `tel:${phone}`;
    link.textContent = config.phone;
    contact.querySelector('p:nth-of-type(2)').after(link);
  }
  const whatsapp = config.whatsapp?.replace(/\D/g, '');
  const whatsappLink = document.querySelector('[data-whatsapp]');
  if (whatsapp && whatsappLink) {
    whatsappLink.href = `https://wa.me/${whatsapp}`;
    whatsappLink.hidden = false;
    document.querySelector('[data-whatsapp-placeholder]').hidden = true;
  }

  const schemaScript = document.querySelector('script[type="application/ld+json"]');
  if (schemaScript && (seenAddress || phone || config.domain)) {
    const schema = JSON.parse(schemaScript.textContent);
    if (seenAddress) schema.address.streetAddress = seenAddress;
    if (phone) schema.telephone = phone;
    if (config.domain) schema.url = config.domain;
    schemaScript.textContent = JSON.stringify(schema);
  }

  const banner = document.querySelector('[data-cookie-banner]');
  const cookieButtons = banner?.querySelectorAll('[data-cookie-choice]') || [];
  let preference;
  let preferencesOpener;
  const mapPanels = [];

  try {
    preference = localStorage.getItem(preferenceKey);
  } catch {
    // The current page still honors the choice when storage is disabled.
  }

  function openPreferences(opener) {
    preferencesOpener = opener;
    banner.hidden = false;
    cookieButtons[0]?.focus();
  }

  let embed;
  try {
    const location = new URL(config.mapsEmbed);
    if (location.protocol === 'https:' && ['google.com', 'www.google.com'].includes(location.hostname) &&
      /^\/maps\/embed(?:\/|$)/.test(location.pathname)) embed = location.href;
  } catch {
    // Maps keeps the direct directions link when no embed is configured.
  }

  if (embed) {
    document.querySelectorAll('[data-map]').forEach((panel) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button button-dark';
      button.textContent = 'Cargar Google Maps';
      panel.querySelector('[data-directions]').before(button);
      const state = { panel, requested: false, iframe: null };
      mapPanels.push(state);
      button.addEventListener('click', () => {
        state.requested = true;
        if (preference === 'accepted') renderMaps();
        else openPreferences(button);
      });
    });
  }

  function renderMaps() {
    mapPanels.forEach((state) => {
      if (preference === 'accepted' && state.requested && !state.iframe) {
        const iframe = document.createElement('iframe');
        iframe.className = 'map-frame';
        iframe.title = `Mapa de ${city}`;
        iframe.loading = 'lazy';
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
        iframe.src = embed;
        state.panel.after(iframe);
        state.iframe = iframe;
      }
      if (preference !== 'accepted') {
        state.iframe?.remove();
        state.iframe = null;
        state.requested = false;
      }
    });
  }

  if (banner) {
    banner.hidden = ['accepted', 'rejected'].includes(preference);
    cookieButtons.forEach((button) => button.addEventListener('click', () => {
      preference = button.dataset.cookieChoice;
      try { localStorage.setItem(preferenceKey, preference); } catch { /* Choice is available in memory. */ }
      banner.hidden = true;
      renderMaps();
      preferencesOpener?.focus({ preventScroll: true });
      preferencesOpener = null;
    }));
    document.querySelector('[data-open-preferences]')?.addEventListener('click', (event) => openPreferences(event.currentTarget));
    window.addEventListener('storage', (event) => {
      if (event.key !== preferenceKey && event.key !== null) return;
      preference = event.newValue;
      banner.hidden = ['accepted', 'rejected'].includes(preference);
      renderMaps();
    });
  }

  const form = document.querySelector('[data-appointment]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = form.querySelector('.form-status');
    const button = form.querySelector('button[type="submit"], button');
    const label = button.querySelector('[data-submit-label]');
    const endpoint = config.appointmentEndpoint || '';
    if (!endpoint) {
      status.textContent = 'El formulario todavía no está habilitado. Tu solicitud no se ha enviado.';
      return;
    }

    button.disabled = true;
    label.textContent = 'Enviando…';
    form.setAttribute('aria-busy', 'true');
    status.textContent = '';
    let sent = false;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 404 || response.status === 405) {
        status.textContent = 'El formulario todavía no está habilitado. Tu solicitud no se ha enviado.';
        return;
      }
      const result = await response.json();
      sent = response.ok && result.ok === true;
      status.textContent = result.message || 'No hemos podido confirmar el envío. Inténtalo de nuevo en unos minutos.';
      if (sent) form.reset();
    } catch {
      status.textContent = 'No hemos podido confirmar el envío. Inténtalo de nuevo en unos minutos.';
    } finally {
      form.setAttribute('aria-busy', 'false');
      label.textContent = sent ? 'Solicitud recibida' : 'Enviar solicitud';
      button.disabled = sent;
    }
  });
})();

