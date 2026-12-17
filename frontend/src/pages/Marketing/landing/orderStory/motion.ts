import { followScroll } from './followScroll';

// Only animate elements inside this mounted journey. Never intercept native scrolling.
export function mountOrderStory(story: HTMLElement) {
  const $ = (selector: string) => story.querySelector<HTMLElement>(selector)!;
  const $$ = (selector: string) => Array.from(story.querySelectorAll<HTMLElement>(selector));
  const stage = $('.gxos-stage'),
    scene = $('.gxos-scene'),
    header = story.closest('.gx-campaign')?.querySelector('header');
  const food = $('.gxos-food'),
    stack = $('.gxos-stack'),
    phone = $('.gxos-device'),
    target = $('.gxos-product');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const touch = matchMedia('(pointer: coarse)');
  const portrait = matchMedia('(max-width:700px),(max-width:900px) and (orientation:portrait)');
  const compact = matchMedia('(orientation:landscape) and (max-height:580px)');
  const hero = $('.gxos-hero'),
    panel1 = $('.gxos-text1'),
    panel2 = $('.gxos-text2'),
    panel3 = $('.gxos-text3');
  const printer = $('.gxos-printer'),
    receipt = $('.gxos-paper'),
    map = $('.gxos-map'),
    mapInside = $('.gxos-map-inside'),
    courier = $('.gxos-rider'),
    route = story.querySelector<SVGPathElement>('#gx-order-route')!;
  const routeLength = route.getTotalLength();
  const hint = $('.gxos-hint'),
    controls = $('.gxos-transport'),
    play = $('#gx-order-playback'),
    stops = $$('.gxos-stops button');
  const stopsLine = $('.gxos-stops span'),
    glow = $('.gxos-glow'),
    orbit = $('.gxos-orbit');
  const wipe = $('.gxos-wipe');
  const garnish = $('.gxos-garnish'),
    shadow = $('.gxos-shadow'),
    order = $('.gxos-order'),
    pix = $('.gxos-pix'),
    delivered = $('.gxos-delivered');
  const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const ease = (x: number) => x * x * (3 - 2 * x);
  const ramp = (a: number, b: number, v: number) => ease(clamp((v - a) / (b - a)));
  const transform = (node: HTMLElement, v: string) => {
    node.style.transform = v;
  };
  const show = (node: HTMLElement, value: number, interactive = false) => {
    node.style.opacity = String(value);
    node.style.visibility = value < 0.001 ? 'hidden' : 'visible';
    if (interactive && node.inert !== value < 0.6) node.inert = value < 0.6;
  };
  const tags = (name: string, parent: HTMLElement) => {
    const el = document.createElement('div');
    el.className = name ? 'gxos-' + name : '';
    parent.append(el);
    return el;
  };
  // Each ingredient has an independent position in the opening composition and in the bun.
  const edges = [0, 340, 571, 831, 1024, 1265, 1536];
  const layers = [
    // horizontal offset, loose height, tilt, width, height scale, assembled height
    [0.026, -0.53, -7, 1.04, 0.92, -0.304],
    [-0.03, -0.229, 4, 0.94, 0.83, -0.139],
    [0.025, 0.009, -5, 1.04, 0.94, -0.014],
    [-0.012, 0.222, 5, 0.99, 0.63, 0.107],
    [0.019, 0.393, -3, 0.98, 0.69, 0.194],
    [-0.019, 0.585, 3, 1.04, 0.72, 0.314],
  ].map((data, i) => {
    const el = tags('slice', stack),
      img = tags('', el);
    const height = edges[i + 1] - edges[i];
    el.style.height = (100 * height) / 1024 + '%';
    el.style.top = (0.5 - (0.5 * height) / 1024) * 100 + '%';
    el.style.zIndex = String(7 - i);
    img.style.backgroundPosition = '0 ' + (100 * edges[i]) / (1536 - height) + '%';
    img.style.setProperty('--delay', -1.75 * i + 's');
    return { el, data, height };
  });
  const spiceList = [
    // sprite, horizontal position, vertical position, size, rotation, blur
    [0, -7, -5, 24, -20, 1.2],
    [1, 88, 8, 25, 14, 0.15],
    [2, 95, 51, 27, 66, 1.8],
    [0, -15, 78, 21, 88, 0],
    [3, 10, 13, 3.1, -5, 0.4],
    [3, 92, 38, 3.6, 0, 0.2],
    [3, 4, 67, 2.9, 128, 0.45],
    [3, 26, 115, 3, 0, 1],
    [3, 101, 26, 2, 0, 1.1],
    [3, 83, 109, 4.4, 0, 1.3],
    [3, 24, -10, 1.8, 0, 0.4],
    [3, -4, 58, 2.4, 0, 0.5],
  ];
  const seeds = [
    [15, -6, 2.5, -40],
    [21, 3, 2.2, 64],
    [10, 5, 2.7, -2],
    [34, -16, 2.5, 62],
    [66, -16, 2, 19],
    [86, 2, 2.8, 48],
    [97, 2, 1.9, -63],
    [94, 34, 2.5, 42],
    [8, 43, 2.5, 66],
    [100, 45, 2.4, -17],
    [-6, 49, 2.6, -55],
    [-9, 63, 2, -30],
    [3, 75, 2, 32],
    [6, 97, 2.5, -46],
    [19, 113, 2.7, 22],
    [79, 107, 2.1, 62],
    [99, 73, 2.5, 7],
  ];
  const decorations = [...spiceList, ...seeds.map((x) => [-1, ...x, 0])];
  decorations.forEach(([sprite, x, y, w, r, blur], idx) => {
    const el = tags(sprite < 0 ? 'seed' : 'spice', garnish);
    Object.assign(el.style, {
      left: x + '%',
      top: y + '%',
      width: w + '%',
      rotate: r + 'deg',
      backgroundPosition: (sprite % 2 ? '100%' : '0') + ' ' + (sprite >= 2 ? '100%' : '0'),
      filter: blur ? 'blur(' + blur + 'px)' : 'none',
    });
    el.style.setProperty('--delay', -1.47 * idx + 's');
  });
  let height = 0,
    travel = 0,
    unit = 1,
    small = false,
    foodSize = 0,
    flightX = 0,
    flightY = 0,
    ratio = 1,
    storyTop = 0,
    sceneWidth = 0,
    mapSize = 0,
    wipeScale = 0,
    lastStep = -1;
  let stopDims: number[][] = [];
  const chapters = [0, 1.06, 2.09, 3.43];
  const end = 3.55;
  function measure() {
    height = stage.offsetHeight;
    storyTop = story.getBoundingClientRect().top + window.scrollY;
    sceneWidth = scene.clientWidth;
    mapSize = mapInside.clientWidth;
    lastStep = -1;
    // CSS circle percentages use the normalised diagonal. The disc is one stage height wide.
    wipeScale = (1.15 * Math.SQRT2 * Math.hypot(stage.clientWidth, height)) / height;
    travel = story.offsetHeight - height;
    unit = Math.max(1, travel / end);
    small = portrait.matches && !compact.matches;
    foodSize = food.offsetWidth;
    // Use layout coordinates, independent of the current scroll and 3D transforms.
    const foodCenter = { x: food.offsetLeft, y: food.offsetTop };
    const phoneCenter = { x: phone.offsetLeft, y: phone.offsetTop };
    let dx = 0,
      dy = 0;
    for (
      let node: HTMLElement | null = target;
      node && node !== phone;
      node = node.offsetParent as HTMLElement | null
    ) {
      dx += node.offsetLeft;
      dy += node.offsetTop;
    }
    flightX = phoneCenter.x - phone.offsetWidth / 2 + dx + target.offsetWidth / 2 - foodCenter.x;
    flightY = phoneCenter.y - phone.offsetHeight / 2 + dy + target.offsetHeight / 2 - foodCenter.y;
    ratio = Math.min(target.offsetWidth * 0.87, target.offsetHeight * 1.08) / foodSize;
    stopDims = stops.map((b) => [b.offsetLeft, b.offsetWidth]);
    stopsLine.style.width = Math.max(1, stopDims[0][1]) + 'px';
  }
  function drawBurger(t: number) {
    const pack = ramp(0, 0.55, t),
      fly = ramp(0.33, 0.91, t),
      spin = Math.sin(Math.PI * fly);
    const alive = 1 - ramp(0.03, 0.34, t);
    const zoom = mix(1, ratio, fly) + 0.055 * Math.sin(Math.PI * pack);
    transform(
      food,
      'translate(-50%,-50%) translate3d(' +
        flightX * fly +
        'px,' +
        (flightY * fly - spin * height * 0.075) +
        'px,0) rotate(' +
        -spin * 13 +
        'deg) scale(' +
        zoom +
        ')',
    );
    for (const {
      el,
      data: [x, y, r, s, h, b],
      height: part,
    } of layers) {
      const v = mix(y, b, pack);
      transform(
        el,
        'translate3d(' +
          100 * x * (1 - pack) +
          '%,' +
          ((v * 1024) / part) * 100 +
          '%,0) rotate(' +
          r * (1 - pack) +
          'deg) scale(' +
          s +
          ',' +
          h +
          ')',
      );
    }
    show(food, 1 - ramp(1.27, 1.44, t));
    show(garnish, alive);
    // Fan out the decorations as one layer instead of moving every seed individually.
    transform(garnish, `scale(${1 + (1 - alive) * 0.55}, ${1 + (1 - alive) * 0.65})`);
    show(shadow, 1 - fly);
    transform(
      shadow,
      'translateY(' + -pack * 0.21 * foodSize + 'px) scale(' + (1 - 0.4 * pack) + ')',
    );
    for (const [index, n] of [order, pix].entries()) {
      transform(
        n,
        'translateX(' +
          (index ? 1 : -1) * 70 * (1 - alive) +
          '%) scale(' +
          (1 - (1 - alive) * 0.18) +
          ')',
      );
      show(n, alive);
    }
  }
  function copy(el: HTMLElement, opacity: number, offset: number) {
    show(el, opacity, true);
    transform(el, 'translate3d(0,calc(' + (small ? '0%' : '-50%') + ' + ' + offset + 'px),0)');
  }
  let active = -1;
  function draw(p: number) {
    const step = ramp(2.73, 3.38, p);
    // SVG geometry reads can flush pending style changes. Read before writing the scene.
    if (p > 2.55 && step !== lastStep) {
      const pt = route.getPointAtLength(routeLength * step);
      const x = (pt.x / 500) * mapSize;
      const y = (pt.y / 500) * mapSize;
      route.style.strokeDashoffset = String(1 - step);
      transform(courier, `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`);
      lastStep = step;
    }
    const first = ramp(0.28, 0.92, p),
      dark = ramp(1.21, 1.88, p);
    // Switch the underlying colour only while the dark circle covers the whole stage.
    stage.style.backgroundColor = p < 2.1 ? '#ffefde' : '#fff7e8';
    const radius = wipeScale * (ramp(1.43, 1.79, p) - ramp(2.42, 2.79, p));
    transform(wipe, `translate(-50%,-50%) scale(${radius})`);
    const introOut = ramp(0.02, 0.42, p),
      oneIn = ramp(0.58, 0.95, p),
      oneOut = ramp(1.22, 1.51, p),
      twoIn = ramp(1.62, 1.95, p),
      twoOut = ramp(2.28, 2.57, p),
      threeIn = ramp(2.72, 3.05, p);
    copy(hero, 1 - introOut, -introOut * 88);
    copy(panel1, oneIn - oneOut, (1 - oneIn - oneOut) * 85);
    copy(panel2, twoIn - twoOut, (1 - twoIn - twoOut) * 86);
    copy(panel3, threeIn, (1 - threeIn) * 72);
    show(glow, 1 - first);
    show(orbit, first * (1 - dark));
    transform(orbit, 'translate(-50%,-50%) scale(' + (0.4 + 0.6 * first + 0.5 * dark) + ')');
    show(hint, 1 - ramp(0.02, 0.17, p), true);
    if (p < 1.44 || lastDraw < 1.44) {
      drawBurger(p);
      food.classList.toggle('gxos-resting', p >= 1.44);
    }
    const phoneIn = ramp(0.42, 0.9, p),
      phoneOut = ramp(1.36, 1.78, p);
    transform(
      phone,
      'translate(-50%,-50%) translate3d(' +
        -phoneOut * sceneWidth * 0.3 +
        'px,' +
        height * (0.64 * (1 - phoneIn) - 0.15 * phoneOut) +
        'px,0) rotateY(' +
        (-32 * (1 - phoneIn) + 58 * phoneOut) +
        'deg) rotate(' +
        (-17 * (1 - phoneIn) - phoneOut * 14) +
        'deg) scale(' +
        (1 - 0.37 * (1 - phoneIn) - 0.21 * phoneOut) +
        ')',
    );
    show(phone, phoneIn * (1 - phoneOut), true);
    const slip = ramp(1.34, 1.89, p),
      away = ramp(2.29, 2.85, p);
    show(printer, slip * (1 - away), true);
    transform(
      printer,
      'translate(-50%,-50%) translateY(' +
        -height * (0.22 * (1 - slip) + 0.28 * away) +
        'px) rotate(' +
        (17 * (1 - slip) + 3.6 - away * 16) +
        'deg) scale(' +
        (0.74 + 0.26 * slip - 0.32 * away) +
        ')',
    );
    transform(receipt, 'translateY(' + (-100 + 100 * ramp(1.59, 2.035, p)) + '%)');
    const reveal = ramp(2.55, 2.94, p);
    show(map, reveal);
    transform(
      map,
      'translate(-50%,-50%) rotate(' +
        (-35 + 24 * reveal + 11 * ramp(2.85, 3.43, p)) +
        'deg) scale(' +
        (0.3 + 0.7 * reveal) +
        ')',
    );
    const done = ramp(3.27, 3.43, p);
    show(delivered, done);
    transform(delivered, 'translateY(' + (1 - done) * 38 + 'px)');
    show(courier, 1 - done);
    const controlIn = ramp(0.55, 0.87, p);
    show(controls, controlIn, true);
    const pos = p < 1.6 ? 0 : p < 2.64 ? 1 : 2;
    if (active !== pos) {
      stops.forEach((b, i) => b.setAttribute('aria-current', i === pos ? 'step' : 'false'));
      active = pos;
    }
    const a = ramp(1.2, 1.96, p),
      b = ramp(2.28, 3.08, p);
    const interpolate = (k: number) =>
      mix(mix(stopDims[0][k], stopDims[1][k], a), stopDims[2][k], b);
    transform(
      stopsLine,
      `translate3d(${interpolate(0)}px,0,0) scaleX(${interpolate(1) / Math.max(1, stopDims[0][1])})`,
    );
    header?.classList.toggle('gx-order-dark', p > 1.6 && p < 2.6);
  }

  let playing = false,
    anim: null | { start: number; startY: number; endY: number; duration: number } = null,
    raf = 0,
    lastDraw = -1,
    locationP = 0,
    previousTime = 0;
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };
  function frame(now: number) {
    raf = 0;
    const ms = previousTime ? clamp(now - previousTime, 1, 66) : 1000 / 60;
    const automated = playing || anim !== null;
    const reduceMotion = reduced.matches;
    if (anim) {
      const progress = clamp((now - anim.start) / anim.duration);
      const y = mix(anim.startY, anim.endY, ease(progress));
      window.scrollTo({ top: y, behavior: 'instant' });
      if (progress >= 1) anim = null;
    }
    if (playing) {
      const phase = (window.scrollY - storyTop) / unit;
      if (phase >= 3.44) stop();
      else {
        const hold = chapters.slice(1, 3).some((c) => Math.abs(phase - c) < 0.115);
        locationP += ms * (hold ? 0.000079 : 0.000352);
        window.scrollTo({ top: storyTop + locationP * unit, behavior: 'instant' });
      }
    }
    const offset = window.scrollY - storyTop;
    const raw = clamp(offset / unit, 0, end);
    // Smooth only the illustration. Playback and chapter links already have their own easing.
    let next = raw;
    if (reduceMotion) {
      next = chapters[raw < 0.5 ? 0 : raw < 1.55 ? 1 : raw < 2.55 ? 2 : 3];
    } else if (!automated && lastDraw >= 0 && offset <= travel) {
      next = followScroll(lastDraw, raw, ms, unit, touch.matches);
    }
    if (next !== lastDraw) {
      draw(next);
      lastDraw = next;
    }
    header?.classList.toggle('gx-order-solid', offset > travel + 3);
    const moving = playing || anim || (!reduceMotion && next !== raw);
    previousTime = moving ? now : 0;
    if (moving) schedule();
  }
  function stop() {
    anim = null;
    if (playing) {
      playing = false;
      play.dataset.playing = 'false';
      play.setAttribute('aria-label', 'Reproduzir animação');
    }
  }
  function resize() {
    measure();
    lastDraw = -1;
    schedule();
  }
  function moveTo(y: number, duration = 900) {
    stop();
    if (reduced.matches) {
      window.scrollTo({ top: y, behavior: 'instant' });
      return;
    }
    anim = { start: performance.now(), startY: scrollY, endY: y, duration };
    schedule();
  }
  function jump(n: number) {
    moveTo(
      storyTop + chapters[n] * unit,
      clamp(Math.abs(n - (window.scrollY - storyTop) / unit) * 1350, 840, 2300),
    );
  }
  function playStory() {
    if (playing) {
      stop();
      return;
    }
    if (reduced.matches) {
      jump(active === 2 ? 0 : (window.scrollY - storyTop) / unit < 0.5 ? 1 : active + 2);
      return;
    }
    locationP = (window.scrollY - storyTop) / unit;
    if (locationP > 3.38) {
      window.scrollTo({ top: storyTop, behavior: 'instant' });
      locationP = 0;
    }
    playing = true;
    anim = null;
    previousTime = performance.now();
    play.dataset.playing = 'true';
    play.setAttribute('aria-label', 'Pausar animação');
    schedule();
  }

  const controller = new AbortController();
  const { signal } = controller;
  const passive = { passive: true, signal };
  $('#gx-order-start').addEventListener('click', playStory, { signal });
  play.addEventListener('click', playStory, { signal });
  $$('[data-to]').forEach((btn) =>
    btn.addEventListener('click', () => jump(Number(btn.dataset.to)), { signal }),
  );
  window.addEventListener('scroll', schedule, passive);
  window.addEventListener('pageshow', resize, passive);
  reduced.addEventListener(
    'change',
    () => {
      stop();
      resize();
    },
    { signal },
  );
  for (const event of ['wheel', 'touchstart', 'pointerdown']) {
    window.addEventListener(
      event,
      (e) => {
        if (!play.contains(e.target as Node)) stop();
      },
      passive,
    );
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        [
          ' ',
          'Escape',
          'Tab',
          'ArrowDown',
          'ArrowUp',
          'PageUp',
          'PageDown',
          'Home',
          'End',
        ].includes(e.key) &&
        !(e.key === ' ' && document.activeElement === play)
      )
        stop();
    },
    { signal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden && playing) stop();
    },
    { signal },
  );
  const observer = new ResizeObserver(resize);
  // Mobile browser chrome can resize the window without changing our stable svh stage.
  for (const node of [stage, target, controls, mapInside]) observer.observe(node);
  measure();
  frame(performance.now());
  document.fonts.ready.then(() => {
    if (!signal.aborted) resize();
  });
  return () => {
    controller.abort();
    observer.disconnect();
    cancelAnimationFrame(raf);
    header?.classList.remove('gx-order-dark', 'gx-order-solid');
    stack.replaceChildren();
    garnish.replaceChildren();
  };
}
