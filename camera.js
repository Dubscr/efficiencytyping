// Camera-based finger checking using MediaPipe Hand Landmarker (runs locally in the browser).
//
// Two signals decide which finger pressed a key:
//  1. Position (main signal, needs calibration). A short calibration learns a perspective
//     mapping (homography) from camera image → keyboard coordinates. At each keypress, the
//     fingertip closest to the pressed key is the one that pressed it.
//  2. Motion (tie-breaker / fallback). How sharply each fingertip dipped toward the keyboard
//     around the keypress, relative to that finger's normal jitter.
// Calibration also measures the camera's delay so keypresses line up with the right video frames,
// and figures out automatically if left/right hands are mirrored.

const MP_VERSION = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// Landmark indices: [tip, knuckle(MCP)] per finger.
const FINGER_LM = { t: [4, 2], i: [8, 5], m: [12, 9], r: [16, 13], p: [20, 17] };
const HAND_LINKS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const OPP = (f) => (f[0] === 'l' ? 'r' : 'l') + f[1];
const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---------- homography (image → keyboard) ----------
const Homog = {
  solve(A, b) { // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  },
  mul(A, B) { return A.map((r, i) => B[0].map((_, j) => r.reduce((s, _, k) => s + A[i][k] * B[k][j], 0))); },
  inv(m) {
    const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-15) return null;
    return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
            [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
            [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
  },
  apply(H, x, y) {
    const w = H[2][0] * x + H[2][1] * y + H[2][2];
    return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w];
  },
  normT(pts) {
    const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const md = pts.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / pts.length || 1;
    const s = Math.SQRT2 / md;
    return { T: [[s, 0, -s * mx], [0, s, -s * my], [0, 0, 1]], Ti: [[1 / s, 0, mx], [0, 1 / s, my], [0, 0, 1]] };
  },
  // pts: [{x, y, u, v}] maps image (x, y) → keyboard (u, v)
  fit(pts) {
    if (pts.length < 6) return null;
    const nx = this.normT(pts.map(p => [p.x, p.y])), nu = this.normT(pts.map(p => [p.u, p.v]));
    const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0)), Atb = new Array(8).fill(0);
    for (const p of pts) {
      const [x, y] = this.apply(nx.T, p.x, p.y), [u, v] = this.apply(nu.T, p.u, p.v);
      for (const [row, rhs] of [[[x, y, 1, 0, 0, 0, -x * u, -y * u], u], [[0, 0, 0, x, y, 1, -x * v, -y * v], v]]) {
        for (let i = 0; i < 8; i++) { Atb[i] += row[i] * rhs; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; }
      }
    }
    const h = this.solve(AtA, Atb);
    if (!h) return null;
    return this.mul(nu.Ti, this.mul([[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]], nx.T));
  },
  residuals(H, pts) { return pts.map(p => { const [u, v] = this.apply(H, p.x, p.y); return Math.hypot(u - p.u, v - p.v); }); },
  // Fit, throw away outliers, refit. Returns { H, err (median error in key widths), inliers }.
  robust(pts) {
    let H = this.fit(pts);
    if (!H) return null;
    let res = this.residuals(H, pts);
    const cut = Math.max(0.5, 2.5 * median(res));
    const keep = pts.filter((_, i) => res[i] <= cut);
    if (keep.length >= 8 && keep.length < pts.length) {
      const H2 = this.fit(keep);
      if (H2) H = H2;
    }
    res = this.residuals(H, keep);
    const vs = keep.map(p => p.v);
    if (keep.length < 8 || Math.max(...vs) - Math.min(...vs) < 1.5) return null; // need several rows
    return { H, err: median(res), inliers: keep };
  },
};

// Distance (in key widths) from keyboard point (u, v) to a key. Wide keys count along their length.
function keyDist(g, u, v) {
  const half = Math.max(0, g.w / 2 - 0.5);
  return Math.hypot(Math.max(0, Math.abs(u - g.cx) - half), v - g.cy);
}

const Cam = {
  enabled: false,
  ready: false,
  landmarker: null,
  stream: null,
  frames: [],          // { t, hands: [{ side, lm }], vals: { lp: dip }, tips: { lp: {x, y} } }
  swap: localStorage.getItem('et-swap') === '1',
  lastVideoTime: -1,
  lastTs: 0,
  gen: 0,
  flash: null,
  calib: null,         // { H (image→keyboard), Hinv, err, latency }
  samples: [],         // calibration points, refined while typing
  newSamples: 0,
  calibSamples: null,  // collecting during a calibration run
  nextKey: null,       // key id to highlight in the overlay
  onStatus: () => {},
  onCalibChange: () => {},

  get latency() { return this.calib ? this.calib.latency : 60; },

  loadCalib() {
    try {
      const c = JSON.parse(localStorage.getItem('et-calib'));
      if (c && c.H) { c.Hinv = Homog.inv(c.H); this.calib = c; this.samples = c.samples || []; }
    } catch { /* ignore */ }
  },
  saveCalib() {
    if (!this.calib) { localStorage.removeItem('et-calib'); return; }
    const { H, err, latency } = this.calib;
    localStorage.setItem('et-calib', JSON.stringify({ H, err, latency, samples: this.samples.slice(-200) }));
  },
  clearCalib() { this.calib = null; this.samples = []; this.saveCalib(); this.onCalibChange(); },

  async start(video, canvas) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.enabled = true;
    const gen = ++this.gen;
    try {
      this.onStatus('requesting camera…');
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, facingMode: 'user' }, audio: false,
      });
      if (!this.enabled || gen !== this.gen) return this.stop();
      video.srcObject = this.stream;
      await video.play();

      if (!this.landmarker) {
        this.onStatus('loading hand model…');
        const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
        const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
        const opts = (delegate) => ({
          baseOptions: { modelAssetPath: MP_MODEL, delegate },
          runningMode: 'VIDEO', numHands: 2,
          minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
        });
        try {
          this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, opts('GPU'));
        } catch (e) {
          this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, opts('CPU'));
        }
      }
      if (!this.enabled || gen !== this.gen) return this.stop();
      this.ready = true;
      this.onStatus(null);
      this.schedule(gen);
    } catch (err) {
      console.error(err);
      this.enabled = false;
      this.onStatus(err && err.name === 'NotAllowedError'
        ? 'camera permission denied'
        : 'could not start camera: ' + (err && err.message ? err.message : err), true);
      this.stop(true);
    }
  },

  stop(keepStatus) {
    this.enabled = false;
    this.ready = false;
    this.gen++;
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.frames = [];
    if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!keepStatus) this.onStatus(null);
  },

  // Prefer requestVideoFrameCallback: runs once per real camera frame and can give the capture time.
  schedule(gen) {
    if (!this.enabled || gen !== this.gen) return;
    const v = this.video;
    if (v.requestVideoFrameCallback) {
      v.requestVideoFrameCallback((now, meta) => this.onFrame(gen, meta && meta.captureTime ? meta.captureTime : null));
    } else {
      requestAnimationFrame(() => this.onFrame(gen, null));
    }
  },

  onFrame(gen, captureTime) {
    if (!this.enabled || gen !== this.gen) return;
    const v = this.video;
    if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      const now = performance.now();
      const ts = Math.max(now, this.lastTs + 1);
      this.lastTs = ts;
      let res = null;
      try { res = this.landmarker.detectForVideo(v, ts); } catch (e) { /* skip frame */ }
      if (res) this.process(res, captureTime || now);
    }
    this.draw();
    this.schedule(gen);
  },

  // Which detected hand is the user's left / right. The preview is mirrored,
  // so the hand on the left of the preview is the left hand.
  assignSides(landmarks) {
    const hands = landmarks.slice(0, 2).map(lm => ({ lm, dx: 1 - lm[0].x }));
    // Calibrated: place hands by where they sit on the keyboard (immune to mirroring).
    if (this.calib) {
      hands.forEach(h => { const [u] = Homog.apply(this.calib.H, h.lm[9].x, h.lm[9].y); h.u = isFinite(u) ? u : 7.25; });
      if (hands.length === 2) {
        hands.sort((a, b) => a.u - b.u);
        hands[0].side = 'l';
        hands[1].side = 'r';
      } else if (hands.length === 1) {
        hands[0].side = hands[0].u < 7.25 ? 'l' : 'r';
      }
      return hands;
    }
    if (hands.length === 2) {
      hands.sort((a, b) => a.dx - b.dx);
      hands[0].side = 'l';
      hands[1].side = 'r';
    } else if (hands.length === 1) {
      hands[0].side = hands[0].dx < 0.5 ? 'l' : 'r';
    }
    if (this.swap) hands.forEach(h => { h.side = h.side === 'l' ? 'r' : 'l'; });
    return hands;
  },

  process(res, t) {
    const hands = this.assignSides(res.landmarks || []);
    const vals = {}, tips = {};
    hands.forEach(h => {
      const lm = h.lm;
      const scale = Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y) || 0.1;
      for (const [k, [tip, mcp]] of Object.entries(FINGER_LM)) {
        vals[h.side + k] = (lm[tip].y - lm[mcp].y) / scale;
        tips[h.side + k] = { x: lm[tip].x, y: lm[tip].y };
      }
    });
    this.frames.push({ t, hands, vals, tips });
    while (this.frames.length && this.frames[0].t < t - 2500) this.frames.shift();
  },

  // Indices of frames whose (latency-corrected) time is within [keyT + a, keyT + b].
  win(keyT, a, b, lat = this.latency) {
    const out = [];
    this.frames.forEach((f, i) => { const t = f.t - lat; if (t >= keyT + a && t <= keyT + b) out.push(i); });
    return out;
  },

  // Fingertip position averaged over neighbouring frames (reduces landmark jitter).
  tipAt(i, f) {
    let x = 0, y = 0, n = 0;
    for (let j = i - 1; j <= i + 1; j++) {
      const p = this.frames[j] && this.frames[j].tips[f];
      if (p) { x += p.x; y += p.y; n++; }
    }
    return n ? { x: x / n, y: y / n } : null;
  },

  // How sharply finger f dipped around the keypress, in units of its own jitter.
  motion(f, keyT, lat) {
    const base = this.win(keyT, -450, -130, lat).map(i => this.frames[i].vals[f]).filter(v => v !== undefined);
    const peakIdx = this.win(keyT, -80, 110, lat).filter(i => this.frames[i].vals[f] !== undefined);
    if (!peakIdx.length) return null;
    let best = peakIdx[0];
    peakIdx.forEach(i => { if (this.frames[i].vals[f] > this.frames[best].vals[f]) best = i; });
    if (base.length < 2) return { z: 0, idx: best };
    const mean = base.reduce((a, b) => a + b, 0) / base.length;
    const sd = Math.sqrt(base.reduce((a, b) => a + (b - mean) ** 2, 0) / base.length);
    return { z: (this.frames[best].vals[f] - mean) / Math.max(sd, 0.03), idx: best };
  },

  // Work out which finger pressed key `ch` at time keyT.
  // cb({ status: 'ok'|'unsure'|'nohands', finger })
  detect(ch, keyT, cb) {
    if (!this.ready) return;
    const id = keyIdFor(ch);
    const g = KEY_GEOM[id];
    setTimeout(() => {
      const lat = this.latency;
      const near = this.win(keyT, -70, 80, lat);
      if (!near.some(i => this.frames[i].hands.length)) return cb({ status: 'nohands' });

      const cands = [];
      for (const f of FINGERS) {
        const m = this.motion(f, keyT, lat);
        if (!m) continue;
        const c = { f, z: Math.max(0, Math.min(m.z, 5)), dist: Infinity, idx: m.idx };
        if (this.calib && g) {
          for (const i of near) {
            const p = this.tipAt(i, f);
            if (!p) continue;
            const [u, v] = Homog.apply(this.calib.H, p.x, p.y);
            const d = keyDist(g, u, v);
            if (d < c.dist) { c.dist = d; c.idx = i; c.pos = p; }
          }
          c.cost = c.dist - 0.05 * Math.min(c.z, 4);
        } else {
          c.cost = -c.z;
        }
        cands.push(c);
      }
      if (!cands.length) return cb({ status: 'nohands' });
      cands.sort((a, b) => a.cost - b.cost);
      const [best, second] = cands;
      const margin = second ? second.cost - best.cost : Infinity;

      let status = 'ok';
      if (this.calib && g) {
        if (best.dist > 1.3 || margin < 0.12) status = 'unsure';
        // Confident and close: use it to keep the calibration fresh.
        if (status === 'ok' && best.dist < 0.6 && margin > 0.4 && g.w <= 1.5 && best.pos) {
          this.addSample({ x: best.pos.x, y: best.pos.y, u: g.cx, v: g.cy });
        }
      } else if (best.z < 1.5 || margin < 0.6) {
        status = 'unsure';
      }
      cb({ status, finger: best.f });
    }, 280);
  },

  addSample(s) {
    this.samples.push(s);
    if (this.samples.length > 200) this.samples.shift();
    if (++this.newSamples < 20) return;
    this.newSamples = 0;
    const fit = Homog.robust(this.samples);
    if (fit && fit.err <= Math.max(this.calib.err * 1.3, 0.45)) {
      this.calib.H = fit.H;
      this.calib.Hinv = Homog.inv(fit.H);
      this.calib.err = fit.err;
      this.saveCalib();
      this.onCalibChange();
    }
  },

  // ---------- calibration ----------
  // Old calibration is set aside while recalibrating (the camera may have moved).
  startCalibration() { this.calibSamples = []; this.prevCalib = this.calib; this.calib = null; },
  cancelCalibration() {
    if (!this.calibSamples) return;
    this.calibSamples = null;
    this.calib = this.prevCalib;
    this.onCalibChange();
  },

  // During calibration the user types with the correct fingers, so we know which finger pressed
  // each key. Record that fingertip's path around the keypress (for both possible hand labelings).
  calibSample(ch, keyT) {
    if (!this.ready || !this.calibSamples || ch === ' ') return;
    const id = keyIdFor(ch), g = KEY_GEOM[id], f = fingerFor(ch);
    if (!g || !f || f === 'th' || f === 'ix' || g.w > 1.5) return; // skip keys with no single correct finger
    const list = this.calibSamples;
    setTimeout(() => {
      const idxs = this.win(keyT, -60, 320, 0); // raw frame time; camera delay is solved later
      const s = { u: g.cx, v: g.cy, a: [], b: [] };
      for (const [key, ff] of [['a', f], ['b', OPP(f)]]) {
        for (const i of idxs) {
          const p = this.tipAt(i, ff);
          if (p) s[key].push({ dt: this.frames[i].t - keyT, x: p.x, y: p.y });
        }
      }
      if (s.a.length || s.b.length) list.push(s);
    }, 380);
  },

  // Try each possible camera delay and hand labeling; keep the one whose fingertip positions
  // line up best with the keys that were typed. Returns { ok, msg }.
  finishCalibration() {
    const raw = this.calibSamples || [];
    this.calibSamples = null;
    let pick = null;
    for (const key of ['a', 'b']) {
      for (let lat = 0; lat <= 260; lat += 15) {
        const pts = [];
        for (const s of raw) {
          let best = null;
          for (const p of s[key]) if (!best || Math.abs(p.dt - lat) < Math.abs(best.dt - lat)) best = p;
          if (best && Math.abs(best.dt - lat) <= 30) pts.push({ x: best.x, y: best.y, u: s.u, v: s.v });
        }
        if (pts.length < 10) continue;
        const r = Homog.robust(pts);
        if (!r) continue;
        // Prefer low error, and penalise fits that had to throw many points away.
        const score = r.err * (1 + 1.5 * (1 - r.inliers.length / pts.length));
        if (!pick || score < pick.score) pick = { ...r, score, key, lat };
      }
    }
    if (!pick) {
      this.calib = this.prevCalib;
      this.onCalibChange();
      return { ok: false, msg: 'calibration failed — make sure the camera sees your hands on the keyboard, then try again' };
    }
    const swapped = pick.key === 'b';
    if (swapped) { this.swap = !this.swap; localStorage.setItem('et-swap', this.swap ? '1' : '0'); }
    this.calib = { H: pick.H, Hinv: Homog.inv(pick.H), err: pick.err, latency: pick.lat };
    this.samples = pick.inliers;
    this.newSamples = 0;
    this.saveCalib();
    this.onCalibChange();
    const quality = pick.err < 0.35 ? 'great' : pick.err < 0.6 ? 'good' : 'rough — try a steadier camera angle and recalibrate';
    return { ok: true, msg: `calibrated (${quality}) · ${pick.inliers.length} points${swapped ? ' · fixed left/right hands' : ''}` };
  },

  showFlash(f, ok) { this.flash = { f, ok, until: performance.now() + 450 }; },

  draw() {
    const c = this.canvas, ctx = this.ctx, v = this.video;
    if (v.videoWidth && c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);

    // Keyboard grid projected into the image (shows calibration quality).
    if (this.calib && this.calib.Hinv) {
      const proj = (u, vv) => { const [x, y] = Homog.apply(this.calib.Hinv, u, vv); return [x * W, y * H]; };
      ctx.lineWidth = 1;
      for (const [id, g] of Object.entries(KEY_GEOM)) {
        const x0 = g.cx - g.w / 2 + 0.06, x1 = g.cx + g.w / 2 - 0.06, y0 = g.cy - 0.44, y1 = g.cy + 0.44;
        const pts = [proj(x0, y0), proj(x1, y0), proj(x1, y1), proj(x0, y1)];
        if (pts.some(p => !isFinite(p[0]) || !isFinite(p[1]))) continue;
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        if (id === this.nextKey) { ctx.fillStyle = 'rgba(224,122,82,0.45)'; ctx.fill(); }
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.stroke();
      }
    }

    const last = this.frames[this.frames.length - 1];
    if (!last) return;
    const css = getComputedStyle(document.documentElement);
    const flash = this.flash && this.flash.until > performance.now() ? this.flash : null;
    last.hands.forEach(h => {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      HAND_LINKS.forEach(([a, b]) => {
        ctx.moveTo(h.lm[a].x * W, h.lm[a].y * H);
        ctx.lineTo(h.lm[b].x * W, h.lm[b].y * H);
      });
      ctx.stroke();
      for (const [k, [tip]] of Object.entries(FINGER_LM)) {
        const f = h.side + k, p = h.lm[tip];
        ctx.fillStyle = css.getPropertyValue('--f-' + f).trim() || '#fff';
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (flash && flash.f === f) {
          ctx.strokeStyle = flash.ok ? '#4caf50' : '#e5484d';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(p.x * W, p.y * H, 15, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    });
  },
};
Cam.loadCalib();
