// Camera interpolation, depth projection, and motion loop adapted from
// OpenKrillion contributors (MIT), public/ocean.mjs and public/presentation.mjs.
// The atoll, terrain, submersible, and chat bubbles are original drawings.
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const easeOut = t => 1 - (1 - t) ** 3;

const seaColors = [
  [0, [24, 104, 119]],
  [90, [10, 73, 94]],
  [240, [9, 42, 67]],
  [490, [10, 27, 52]],
  [760, [10, 17, 40]],
  [1250, [9, 12, 31]],
  [2000, [6, 9, 23]],
];
const surfaceViews = new Set(['home', 'gate', 'intro', 'login']);
const resultViews = new Set(['result', 'results', 'done', 'archive']);
const feedbackViews = new Set(['feedback', 'landed', 'plunge', 'reveal']);
const surfaceDepth = -27;

function seed(n) {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return v - Math.floor(v);
}

function colorAt(depth) {
  const i = seaColors.findIndex(([d]) => d > depth);
  if (i < 0) return seaColors.at(-1)[1];
  if (i === 0) return seaColors[0][1];
  const [a, shallow] = seaColors[i - 1];
  const [b, deep] = seaColors[i];
  return shallow.map((n, j) => Math.round(mix(n, deep[j], (depth - a) / (b - a))));
}

function polygon(ctx, color, points) {
  ctx.fillStyle = color;
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  ctx.fill();
}

function sun(ctx, x, y, r) {
  ctx.fillStyle = '#ffd48a';
  ctx.fillRect(x - r, y - r * .57, r * 2, r * 1.14);
  ctx.fillRect(x - r * .83, y - r * .78, r * 1.66, r * 1.56);
  ctx.fillRect(x - r * .57, y - r, r * 1.14, r * 2);
  ctx.fillStyle = '#f6a66f';
  ctx.fillRect(x - r * .80, y + r * .47, r * 1.60, r * .07);
  ctx.fillRect(x - r * .65, y + r * .68, r * 1.30, r * .06);
  ctx.fillRect(x - r * .42, y + r * .89, r * .84, r * .06);
}

function island(ctx, x, water, width, height, color) {
  const ridge = [0, .18, .18, .36, .36, .48, .48, .76, .76, .91, .91, .79, .79, .65, .65, .50, .50, .35, .35, .17, .17, 0];
  const points = ridge.map((n, i) => [x + i * width / (ridge.length - 1), water - n * height]);
  points.push([x + width, water + 2], [x, water + 2]);
  polygon(ctx, color, points);
}

function paintSky(ctx, width, height, sea, time) {
  const sky = ctx.createLinearGradient(0, 0, 0, Math.max(sea, height * .39));
  sky.addColorStop(0, '#224966');
  sky.addColorStop(.47, '#479397');
  sky.addColorStop(.84, '#9ac7a7');
  sky.addColorStop(1, '#e0d0a7');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, Math.ceil(sea + 6));

  const sunSize = clamp(width * .056, 26, 82);
  const sunX = width * .78;
  const sunY = sea - height * .217;
  sun(ctx, sunX, sunY, sunSize);

  for (let i = 0; i < 12; i++) {
    const x = width * seed(i + 31) + Math.sin(time * .10 + i) * 12;
    const y = sea - height * (.12 + seed(i + 64) * .36);
    const length = (29 + seed(i + 21) * 116) * clamp(width / 1000, .49, 1.45);
    ctx.fillStyle = i % 3 ? '#dbebcc31' : '#f9e8c35a';
    ctx.fillRect(x - length / 2, y + 3, length, 2);
    ctx.fillRect(x - length / 3, y, length * .69, 3);
  }

  const darkRidge = '#16455b';
  island(ctx, width * .01, sea + 2, width * .35, height * .084, '#496f70');
  island(ctx, width * .16, sea + 2, width * .19, height * .067, '#234f60');
  island(ctx, width * .82, sea + 1, width * .22, height * .060, '#507579');
  island(ctx, width * .88, sea + 2, width * .15, height * .036, darkRidge);
  polygon(ctx, darkRidge, [[0, sea-6], [width*.085, sea-1], [width*.19, sea+3], [0, sea+3]]);

  // Small antenna station above the atoll. The silhouette is drawn from scratch.
  const stationX = width * .232;
  const stationY = sea - height * .053;
  ctx.fillStyle = '#1d4659';
  ctx.fillRect(stationX - 8, stationY - 4, 16, 13);
  ctx.fillRect(stationX - 6, stationY - 7, 12, 3);
  ctx.fillRect(stationX + 1, stationY - 15, 2, 9);
  ctx.fillStyle = '#f7c27d';
  ctx.fillRect(stationX - 4, stationY, 3, 3);
  ctx.fillRect(stationX + 2, stationY, 3, 3);
}

function paintSubmersible(ctx, x, y, size, time, bright) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + Math.sin(time * 1.3) * 4));
  ctx.scale(size, size);
  ctx.fillStyle = bright ? '#24445c' : '#142741';
  ctx.fillRect(-32, -8, 58, 17);
  ctx.fillRect(-25, -13, 39, 6);
  ctx.fillRect(-23, 8, 40, 5);
  ctx.fillRect(24, -5, 7, 11);
  ctx.fillRect(-41, -4, 11, 8);
  ctx.fillStyle = '#d79576';
  ctx.fillRect(-31, 2, 53, 3);
  ctx.fillStyle = '#355477';
  ctx.fillRect(-13, -17, 16, 5);
  ctx.fillRect(-7, -23, 3, 7);
  ctx.fillStyle = '#8ccabd';
  ctx.fillRect(-7, -24, 9, 2);
  ctx.fillRect(-21, -6, 6, 5);
  ctx.fillRect(-9, -6, 6, 5);
  ctx.fillRect(3, -6, 6, 5);
  ctx.fillStyle = '#f3d68e';
  ctx.fillRect(26, -2, 4, 3);
  for (let i = 0; i < 4; i++) paintHeart(ctx, -14 + i * 7, 7, 1, '#e792a0');
  ctx.restore();
}

function paintHeart(ctx, x, y, pixel, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 2 * pixel, pixel);
  ctx.fillRect(x + 3 * pixel, y, 2 * pixel, pixel);
  ctx.fillRect(x, y + pixel, 5 * pixel, pixel);
  ctx.fillRect(x + pixel, y + 2 * pixel, 3 * pixel, pixel);
  ctx.fillRect(x + 2 * pixel, y + 3 * pixel, pixel, pixel);
}

function paintChatBubble(ctx, x, y, size, fill, ink) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, size * 1.33, size * .78);
  ctx.fillRect(x + size * .76, y + size * .78, size * .29, size * .21);
  ctx.fillStyle = ink;
  for (let i = 0; i < 3; i++) ctx.fillRect(x + size * (.25 + i * .32), y + size * .30, size * .13, size * .13);
}

class ClubScene {
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.depth = surfaceDepth;
    this.target = surfaceDepth;
    this.time = 0;
    this.last = 0;
    this.view = 'home';
    this.round = 0;
    this.score = 0;
    this.points = 0;
    this.particles = [];
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.motionChanged = () => this.refresh();
    this.visibilityChanged = () => this.refresh();
    this.motion.addEventListener('change', this.motionChanged);
    document.addEventListener('visibilitychange', this.visibilityChanged);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    this.refresh();
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.width = Math.ceil(width);
    this.height = Math.ceil(height);
    // Render at half scale like the upstream pixel canvas and cap screen area.
    const resolution = Math.min(.65, Math.sqrt(850000 / (width * height)));
    this.canvas.width = Math.max(1, Math.ceil(width * resolution));
    this.canvas.height = Math.max(1, Math.ceil(height * resolution));
    this.ctx.setTransform(this.canvas.width / width, 0, 0, this.canvas.height / height, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.draw();
  }

  refresh() {
    cancelAnimationFrame(this.frame);
    this.last = 0;
    if (document.hidden) return;
    if (this.motion.matches) {
      this.depth = this.target;
      this.transition = null;
      this.particles = [];
      this.draw();
      return;
    }
    this.frame = requestAnimationFrame(now => this.tick(now));
  }

  update({ view = this.view, round = this.round, score = this.score, points = 0 } = {}) {
    const diving = !surfaceViews.has(view) && !resultViews.has(view);
    const landing = feedbackViews.has(view);
    const changed = view !== this.view || this.round !== round || this.score !== score || this.points !== points;
    if (!changed) return;
    this.view = view;
    this.round = round;
    this.score = score;
    this.points = points;
    const scoreDepth = clamp(Number(score) || 0, 0, 1000) * 1.02;
    const roundDepth = clamp(Number(round) || 0, 0, 7) * 28;
    const depth = diving ? 187 + scoreDepth + roundDepth + (landing ? 43 : 0) : surfaceDepth;
    if (depth !== this.target) {
      this.target = depth;
      if (this.motion.matches) {
        this.depth = depth;
        this.transition = null;
      } else {
        const travel = Math.abs(this.depth - depth);
        this.transition = {
          from: this.depth, to: depth, start: performance.now(),
          duration: clamp(680 + travel * 3, 720, 2500),
          ease: landing ? easeOut : easeInOut,
        };
      }
    }
    if (landing && points > 0 && !this.motion.matches) this.burst(points);
    if (this.motion.matches) this.draw();
  }

  burst(points) {
    if (!this.width || !this.height) return;
    this.particles = Array.from({ length: points >= 80 ? 31 : 13 }, (_, i) => ({
      x: this.width * (i % 2 ? .18 : .82),
      y: this.height * (.56 + seed(i + 82) * .25),
      vx: (seed(i + 6) - .5) * 90,
      vy: -35 - seed(i + 16) * 105,
      life: .68 + seed(i + 29) * .32,
      size: Math.ceil(seed(i + 19) * 5) + 1,
      color: points >= 80 ? '#fac87b' : '#a1e3d1',
    }));
  }

  tick(now) {
    this.frame = requestAnimationFrame(next => this.tick(next));
    // Limit canvas work to about 30 fps. DOM interactions run independently.
    if (this.last && now - this.last < 30) return;
    const dt = Math.min(.05, (now - this.last) / 1000 || .016);
    this.last = now;
    this.time += dt;
    if (this.transition) {
      const { from, to, start, duration, ease } = this.transition;
      const progress = clamp((now - start) / duration, 0, 1);
      this.depth = mix(from, to, ease(progress));
      if (progress === 1) this.transition = null;
    }
    for (const particle of this.particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.life -= dt * .66;
    }
    this.particles = this.particles.filter(particle => particle.life > 0);
    this.draw();
  }

  draw() {
    const { ctx, width, height, time, depth } = this;
    if (!width || !height) return;
    const anchor = height * .45;
    const distance = Math.max(1.22, height / 380);
    const worldY = d => anchor + (d - depth) * distance;
    const sea = worldY(0);
    const top = Math.max(0, sea);
    if (sea > 0) paintSky(ctx, width, height, sea, time);
    if (top < height) {
      const water = ctx.createLinearGradient(0, top, 0, height);
      for (const position of [0, .32, .64, 1]) {
        const y = mix(top, height, position);
        water.addColorStop(position, `rgb(${colorAt(depth + (y - anchor) / distance).join(',')})`);
      }
      ctx.fillStyle = water;
      ctx.fillRect(0, Math.max(0, top - 2), width, height - top + 2);
      this.paintWater(worldY, sea);
    }
    const vignette = ctx.createLinearGradient(0, height * .69, 0, height);
    vignette.addColorStop(0, '#090d2300');
    vignette.addColorStop(1, '#080c20ed');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, height * .69, width, height * .31);

    for (const particle of this.particles) {
      ctx.globalAlpha = particle.life;
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
    }
    ctx.globalAlpha = 1;
  }

  paintWater(worldY, sea) {
    const { ctx, width, height, time, depth } = this;
    if (sea > -8 && sea < height + 8) {
      const surface = x => sea + Math.sin(x * .013 + time * .75) * 2.8 + Math.sin(x * .041 - time * .32) * 1.6;
      ctx.beginPath();
      ctx.moveTo(0, surface(0));
      for (let x = 0; x < width + 12; x += 12) ctx.lineTo(x, surface(x));
      ctx.strokeStyle = '#ade9d9bc';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = 0; i < 13; i++) {
        const x = width * .78 + (seed(i + 32) - .5) * width * (.10 + i * .006);
        ctx.fillStyle = i % 2 ? '#f3d59b54' : '#b6e7ca38';
        ctx.fillRect(x, sea + 5 + i * 2.8, 7 + seed(i + 6) * 24, 1.4);
      }
    }

    const raysEnd = worldY(390);
    if (raysEnd > 0) {
      for (let i = 0; i < 4; i++) {
        const x = width * (.28 + i * .21);
        const drift = Math.sin(time * .22 + i) * width * .017;
        polygon(ctx, '#8defd30b', [[x, sea], [x + width * .03, sea], [x + drift - width * .13, raysEnd], [x + drift - width * .23, raysEnd]]);
      }
    }

    const layerDepth = Math.max(0, Math.floor((depth - 160) / 290));
    for (let i = 0; i < 3; i++) {
      const y = worldY(149 + (layerDepth + i) * 285);
      if (y > height + 60 || y < -height) continue;
      for (const side of [-1, 1]) {
        const reef = Array.from({ length: 12 }, (_, j) => {
          const x = width * j / 56;
          const yy = y + j * 3 + seed(j + i * 19 + side) * 31;
          return [side < 0 ? x : width - x, yy];
        });
        reef.push([side < 0 ? 0 : width, Math.max(height, y + 65)]);
        polygon(ctx, i ? '#0b16385c' : '#102c496d', reef);
      }
    }

    for (let i = 0; i < (width < 700 ? 65 : 105); i++) {
      const x = seed(i + 91) * width + Math.sin(time * .26 + i) * 8;
      const y = ((seed(i + 331) * height + time * (1 + seed(i) * 4) - depth * .38) % height + height) % height;
      if (y < sea + 8) continue;
      ctx.fillStyle = i % 11 === 0 ? '#dfcf84ac' : `rgba(179, 223, 231, ${.07 + seed(i + 2) * .20})`;
      const size = i % 9 === 0 ? 3 : 1.5;
      ctx.fillRect(x, y, size, size);
    }

    for (let i = 0; i < 10; i++) {
      const x = width * (i % 2 ? .06 + seed(i + 76) * .16 : .77 + seed(i + 76) * .17);
      const y = ((seed(i + 31) * height - time * (7 + seed(i + 34) * 9) - depth * .55) % height + height) % height;
      if (y <= sea + 28) continue;
      if (i === 3) paintHeart(ctx, x, y, 1.7, '#e67f9894');
      else paintChatBubble(ctx, x, y, 5 + seed(i + 23) * 13, '#8dc5cc38', '#c0e4d58a');
    }

    const y = clamp(sea + height * .22, height * .53, height * .77);
    if (y > sea + 18 && width > 410) paintSubmersible(ctx, width * .78 + Math.sin(time * .34) * 24, y, clamp(width / 1130, .56, 1.26), time, depth < 230);
  }
}

export function createScene(canvas) {
  const ctx = canvas?.getContext('2d', { alpha: false });
  if (!ctx) return { update() {} };
  const scene = new ClubScene(canvas, ctx);
  return { update: state => scene.update(state) };
}
