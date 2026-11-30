// Mono grafitero: respira, mira hacia el cursor y su aerosol pinta "CARTEL" sobre la pantalla.
(function () {
  const roots = document.querySelectorAll('[data-monkey-scene]');
  if (!roots.length) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const palettes = [['#ff4d6d', '#ffb703'], ['#4cc9f0', '#f72585'], ['#ffb703', '#4cc9f0'], ['#f72585', '#ff8a3d']];
  const fontReady = document.fonts && document.fonts.load
    ? document.fonts.load('400 120px "Permanent Marker"').catch(function () {})
    : Promise.resolve();

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function mix(a, b, t) {
    const x = hexToRgb(a);
    const y = hexToRgb(b);
    return 'rgb(' + x.map(function (v, i) { return Math.round(v + (y[i] - v) * t); }).join(',') + ')';
  }

  function Scene(root) {
    this.root = root;
    this.paint = root.querySelector('.spray-canvas');
    this.fx = this.paint.cloneNode();
    this.fx.classList.add('spray-fx');
    root.appendChild(this.fx);
    this.pctx = this.paint.getContext('2d');
    this.fctx = this.fx.getContext('2d');
    this.rig = root.querySelector('[data-monkey-rig]');
    this.nozzle = root.querySelector('[data-nozzle]');
    this.tag = {
      x: parseFloat(root.dataset.tagX) || 0.4,
      y: parseFloat(root.dataset.tagY) || 0.28,
      w: parseFloat(root.dataset.tagW) || 0.6
    };
    this.points = [];
    this.particles = [];
    this.drips = [];
    this.state = 'spray';
    this.index = 0;
    this.carry = 0;
    this.timer = 0;
    this.cycle = 0;
    this.visible = true;
    this.pointer = { x: 0, y: 0 };
    this.tilt = { x: 0, y: 0 };
    this.time = 0;
  }

  Scene.prototype.resize = function () {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    [this.paint, this.fx].forEach(function (c) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    });
    this.pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
    this.buildTargets();
    this.restart();
    if (reduceMotion) this.paintAll();
  };

  // Muestrea los píxeles de "CARTEL" escrito con fuente de grafiti para saber dónde echar pintura.
  Scene.prototype.buildTargets = function () {
    const off = document.createElement('canvas');
    off.width = this.w;
    off.height = this.h;
    const o = off.getContext('2d');
    const family = '"Permanent Marker", "Space Grotesk", sans-serif';
    o.font = '400 100px ' + family;
    // En pantallas angostas el grafiti va arriba, a lo ancho, para no tapar al mono.
    const tag = this.w < 600 ? { x: 0.5, y: 0.1, w: 0.78 } : this.tag;
    const size = Math.max(36, Math.min(220, 100 * (this.w * tag.w) / o.measureText('CARTEL').width));
    o.font = '400 ' + size + 'px ' + family;
    o.textAlign = 'center';
    o.textBaseline = 'middle';
    o.translate(this.w * tag.x, this.h * tag.y);
    o.rotate(-0.07);
    o.fillText('CARTEL', 0, 0);

    const data = o.getImageData(0, 0, this.w, this.h).data;
    const step = Math.max(3, Math.round(size / 24));
    const pts = [];
    for (let y = 0; y < this.h; y += step) {
      for (let x = 0; x < this.w; x += step) {
        if (data[(y * this.w + x) * 4 + 3] > 128) {
          pts.push({ x: x + (Math.random() - 0.5) * step, y: y + (Math.random() - 0.5) * step });
        }
      }
    }
    // Barrido de izquierda a derecha con un leve zigzag vertical, como un brazo pintando.
    const band = size * 0.5;
    pts.sort(function (a, b) {
      const ca = Math.floor(a.x / band);
      const cb = Math.floor(b.x / band);
      if (ca !== cb) return ca - cb;
      return ca % 2 === 0 ? a.y - b.y : b.y - a.y;
    });
    this.points = pts;
    this.size = size;
    this.dot = Math.max(2.2, size / 24);
    this.minX = pts.length ? Math.min.apply(null, pts.map(function (p) { return p.x; })) : 0;
    this.maxX = pts.length ? Math.max.apply(null, pts.map(function (p) { return p.x; })) : 1;
    this.midY = this.h * tag.y;
  };

  Scene.prototype.restart = function () {
    this.pctx.clearRect(0, 0, this.w, this.h);
    this.fctx.clearRect(0, 0, this.w, this.h);
    this.particles.length = 0;
    this.drips.length = 0;
    this.state = 'spray';
    this.index = 0;
    this.carry = 0;
    this.palette = palettes[this.cycle % palettes.length];
  };

  Scene.prototype.colorAt = function (x) {
    const t = (x - this.minX) / Math.max(1, this.maxX - this.minX);
    return mix(this.palette[0], this.palette[1], Math.min(1, Math.max(0, t)));
  };

  Scene.prototype.splat = function (p) {
    const c = this.pctx;
    const color = this.colorAt(p.x);
    c.fillStyle = color;
    c.globalAlpha = 0.92;
    c.beginPath();
    c.arc(p.x, p.y, this.dot * 1.15, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 0.55;
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = this.dot * (1.2 + Math.random() * 1.6);
      c.beginPath();
      c.arc(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, this.dot * (0.25 + Math.random() * 0.35), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    return color;
  };

  Scene.prototype.paintAll = function () {
    this.palette = palettes[0];
    for (let i = 0; i < this.points.length; i++) this.splat(this.points[i]);
  };

  Scene.prototype.nozzlePoint = function () {
    const r = this.root.getBoundingClientRect();
    const n = this.nozzle.getBoundingClientRect();
    return { x: n.left - r.left, y: n.top - r.top };
  };

  Scene.prototype.update = function (dt) {
    this.time += dt;

    // Mirada / giro hacia el cursor (o un vaivén suave en pantallas táctiles)
    const target = finePointer ? this.pointer : { x: Math.sin(this.time * 0.6) * 0.35, y: Math.sin(this.time * 0.9) * 0.15 };
    this.tilt.x += (target.x - this.tilt.x) * Math.min(1, dt * 4);
    this.tilt.y += (target.y - this.tilt.y) * Math.min(1, dt * 4);
    this.rig.style.transform = 'perspective(900px) rotateY(' + (this.tilt.x * 14).toFixed(2) + 'deg) rotateX(' + (-this.tilt.y * 7).toFixed(2) + 'deg)';

    const spraying = this.state === 'spray';
    this.rig.classList.toggle('spraying', spraying);

    if (spraying) {
      const nozzle = this.nozzlePoint();
      this.carry += (this.points.length / 4.2) * dt;
      while (this.carry >= 1 && this.index < this.points.length) {
        const p = this.points[this.index++];
        this.carry -= 1;
        const color = this.splat(p);
        if (this.index % 3 === 0) {
          this.particles.push({ x0: nozzle.x, y0: nozzle.y, x1: p.x, y1: p.y, t: 0, dur: 0.16 + Math.random() * 0.14, color: color });
        }
        if (p.y > this.midY + this.size * 0.15 && Math.random() < 0.012) {
          this.drips.push({ x: p.x, y: p.y, len: 0, max: this.size * (0.15 + Math.random() * 0.35), color: color, w: this.dot * 0.8 });
        }
      }
      if (this.index >= this.points.length) {
        this.state = 'hold';
        this.timer = 2.8;
      }
    } else if (this.state === 'hold') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = 'fade';
        this.timer = 1.2;
      }
    } else if (this.state === 'fade') {
      this.timer -= dt;
      const c = this.pctx;
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = 'rgba(0,0,0,' + Math.min(1, dt * 2.6) + ')';
      c.fillRect(0, 0, this.w, this.h);
      c.globalCompositeOperation = 'source-over';
      if (this.timer <= 0) {
        this.cycle++;
        this.restart();
      }
    }

    // Chorreones de pintura
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      if (d.len >= d.max) { this.drips.splice(i, 1); continue; }
      const grow = Math.min(d.max - d.len, dt * this.size * 0.35);
      const c = this.pctx;
      c.strokeStyle = d.color;
      c.lineWidth = d.w;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(d.x, d.y + d.len);
      c.lineTo(d.x, d.y + d.len + grow);
      c.stroke();
      d.len += grow;
    }

    // Gotas volando desde la boquilla y nube de spray
    const f = this.fctx;
    f.clearRect(0, 0, this.w, this.h);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.t += dt / q.dur;
      if (q.t >= 1) { this.particles.splice(i, 1); continue; }
      const e = 1 - Math.pow(1 - q.t, 2);
      f.globalAlpha = 0.85 * (1 - q.t * 0.4);
      f.fillStyle = q.color;
      f.beginPath();
      f.arc(q.x0 + (q.x1 - q.x0) * e, q.y0 + (q.y1 - q.y0) * e, 1.4 + q.t * this.dot * 0.6, 0, Math.PI * 2);
      f.fill();
    }
    f.globalAlpha = 1;
    if (spraying) {
      const n = this.nozzlePoint();
      const r = this.dot * (5 + Math.random() * 3);
      const g = f.createRadialGradient(n.x, n.y, 0, n.x, n.y, r);
      g.addColorStop(0, 'rgba(255,240,220,0.55)');
      g.addColorStop(1, 'rgba(255,240,220,0)');
      f.fillStyle = g;
      f.beginPath();
      f.arc(n.x, n.y, r, 0, Math.PI * 2);
      f.fill();
    }
  };

  const scenes = Array.prototype.map.call(roots, function (root) { return new Scene(root); });

  fontReady.then(function () {
    scenes.forEach(function (s) { s.resize(); });
    if (reduceMotion) return;

    if ('ResizeObserver' in window) {
      let pending = null;
      const ro = new ResizeObserver(function () {
        clearTimeout(pending);
        pending = setTimeout(function () { scenes.forEach(function (s) { s.resize(); }); }, 150);
      });
      scenes.forEach(function (s) { ro.observe(s.root); });
    }

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          const s = scenes.find(function (x) { return x.root === entry.target; });
          if (s) s.visible = entry.isIntersecting;
        });
      });
      scenes.forEach(function (s) { io.observe(s.root); });
    }

    if (finePointer) {
      window.addEventListener('pointermove', function (event) {
        scenes.forEach(function (s) {
          const r = s.rig.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height * 0.3;
          s.pointer.x = Math.max(-1, Math.min(1, (event.clientX - cx) / (window.innerWidth / 2)));
          s.pointer.y = Math.max(-1, Math.min(1, (event.clientY - cy) / (window.innerHeight / 2)));
        });
      }, { passive: true });
    }

    let last = performance.now();
    function loop(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!document.hidden) {
        scenes.forEach(function (s) { if (s.visible && s.w) s.update(dt); });
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  });
})();
