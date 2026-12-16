// Efficiency Typing — typing test with finger guide and camera finger checking.

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};

const settings = Object.assign({ dur: 60, numbers: false, punct: false, keyboard: true, camera: false },
  store.get('et-settings', {}));

let S; // test state

// ---------- word generation ----------
function rand(n) { return Math.floor(Math.random() * n); }

function makeWords(n, sentenceState) {
  const out = [];
  const st = sentenceState || { newSentence: true };
  for (let i = 0; i < n; i++) {
    let w = WORDS[rand(WORDS.length)];
    if (settings.numbers && Math.random() < 0.15) w = String(rand(Math.random() < 0.5 ? 100 : 10000));
    if (settings.punct) {
      if (st.newSentence && /^[a-z]/.test(w)) w = w[0].toUpperCase() + w.slice(1);
      st.newSentence = false;
      const r = Math.random();
      if (r < 0.1) { w += '.'; st.newSentence = true; }
      else if (r < 0.13) { w += '?'; st.newSentence = true; }
      else if (r < 0.15) { w += '!'; st.newSentence = true; }
      else if (r < 0.25) w += ',';
      else if (r < 0.27) w += ';';
      else if (r < 0.29) w += ':';
      else if (r < 0.32) w = `"${w}"`;
      else if (r < 0.34) w = `(${w})`;
      else if (r < 0.36) w = `${w}'s`;
      else if (r < 0.38 && i < n - 1) { out.push(w); out.push('-'); continue; }
    }
    out.push(w);
  }
  S && (S.sentence = st);
  return out;
}

// ---------- test lifecycle ----------
const CALIB_TEXT = 'the quick brown fox jumps over the lazy dog pack my box with five dozen liquor jugs';

function reset(calib = false) {
  clearInterval(S && S.interval);
  if (!calib && Cam.calibSamples) Cam.cancelCalibration();
  S = {
    calib,
    words: [], typed: [''], idx: 0, started: false, ended: false, startTime: 0, interval: 0,
    keystrokes: 0, correctKeys: 0, keyMisses: {}, fingerStats: {}, camChecks: [], shift: 0,
    sentence: { newSentence: true },
  };
  S.words = calib ? CALIB_TEXT.split(' ') : makeWords(120, S.sentence);
  $('resultsView').hidden = true;
  $('testView').hidden = false;
  $('historyView').hidden = true;
  $('focusHint').style.opacity = 1;
  $('focusHint').textContent = calib
    ? 'calibrating: type this slowly with the correct fingers · keep hands in view · esc to cancel'
    : 'start typing to begin';
  $('wordsWrap').classList.toggle('calib', calib);
  $('timer').textContent = calib ? 'calibration' : settings.dur;
  $('liveWpm').textContent = '';
  renderWords();
  updateGuide();
  updateCamInfo();
}

function startTest() {
  S.started = true;
  S.startTime = performance.now();
  if (S.calib) return;
  $('focusHint').style.opacity = 0;
  S.interval = setInterval(tick, 100);
}

function tick() {
  const elapsed = (performance.now() - S.startTime) / 1000;
  const left = Math.max(0, settings.dur - elapsed);
  $('timer').textContent = Math.ceil(left);
  if (elapsed > 1) $('liveWpm').textContent = Math.round(calcStats(elapsed).wpm) + ' wpm';
  if (left <= 0) endTest();
}

function calcStats(elapsedSec) {
  let correctChars = 0;
  for (let i = 0; i < S.idx; i++) if (S.typed[i] === S.words[i]) correctChars += S.words[i].length + 1;
  const cur = S.typed[S.idx];
  if (cur && S.words[S.idx].startsWith(cur)) correctChars += cur.length;
  const min = elapsedSec / 60;
  return {
    wpm: correctChars / 5 / min,
    raw: S.keystrokes / 5 / min,
    cpm: correctChars / min,
    acc: S.keystrokes ? (S.correctKeys / S.keystrokes) * 100 : 0,
    correctChars,
  };
}

function endTest() {
  clearInterval(S.interval);
  S.ended = true;
  const st = calcStats(settings.dur);
  const checked = S.camChecks.filter(c => c.status === 'ok');
  const camOk = checked.filter(c => c.ok).length;
  const fingerAcc = checked.length ? (camOk / checked.length) * 100 : null;

  $('rWpm').textContent = Math.round(st.wpm);
  $('rAcc').textContent = Math.round(st.acc) + '%';
  $('rCpm').textContent = Math.round(st.cpm);
  $('rRaw').textContent = Math.round(st.raw);
  $('rFinger').textContent = fingerAcc === null ? '—' : Math.round(fingerAcc) + '%';
  $('rFinger').title = fingerAcc === null ? 'turn on the camera to check finger usage' : `${camOk}/${checked.length} keys pressed with the right finger`;
  const mode = [settings.dur + 's', settings.numbers && 'numbers', settings.punct && 'punctuation'].filter(Boolean).join(' · ');
  $('rSub').textContent = `${mode} · ${S.correctKeys}/${S.keystrokes} keystrokes correct`;

  // personal best
  const hist = store.get('et-history', []);
  const prevBest = Math.max(0, ...hist.filter(h => h.dur === settings.dur).map(h => h.wpm));
  $('rBest').hidden = !(st.wpm > prevBest && hist.some(h => h.dur === settings.dur));
  if (S.keystrokes > 0) {
    hist.unshift({ date: Date.now(), wpm: Math.round(st.wpm), acc: Math.round(st.acc), raw: Math.round(st.raw),
      dur: settings.dur, numbers: settings.numbers, punct: settings.punct,
      finger: fingerAcc === null ? null : Math.round(fingerAcc) });
    store.set('et-history', hist.slice(0, 100));
  }

  renderFingerReport();
  $('testView').hidden = true;
  $('resultsView').hidden = false;
  setExpectedFinger(null);
}

function renderFingerReport() {
  const camOn = S.camChecks.length > 0;
  let html = `<tr><th>finger</th><th>keys</th><th>typo rate</th>${camOn ? '<th>right finger</th><th>usually used instead</th>' : ''}</tr>`;
  const order = ['lp', 'lr', 'lm', 'li', 'th', 'ri', 'rm', 'rr', 'rp'];
  for (const f of order) {
    const fs = S.fingerStats[f] || { total: 0, miss: 0 };
    const checks = S.camChecks.filter(c => c.expected === f && c.status === 'ok');
    if (!fs.total && !checks.length) continue;
    const typo = fs.total ? Math.round((fs.miss / fs.total) * 100) + '%' : '—';
    let camCells = '';
    if (camOn) {
      const ok = checks.filter(c => c.ok).length;
      const pct = checks.length ? Math.round((ok / checks.length) * 100) : null;
      const wrong = {};
      checks.filter(c => !c.ok).forEach(c => { wrong[c.detected] = (wrong[c.detected] || 0) + 1; });
      const top = Object.entries(wrong).sort((a, b) => b[1] - a[1])[0];
      camCells = `<td class="${pct !== null && pct < 70 ? 'bad' : ''}">${pct === null ? '—' : pct + '%'}</td>
        <td class="muted">${top ? FINGER_NAMES[top[0]] : ''}</td>`;
    }
    html += `<tr><td><span class="chip" style="background:var(--f-${f === 'th' ? 'lt' : f})"></span>${FINGER_NAMES[f]}</td>
      <td>${fs.total}</td><td class="${fs.total && fs.miss / fs.total > 0.1 ? 'bad' : ''}">${typo}</td>${camCells}</tr>`;
  }
  $('fingerTable').innerHTML = html;
  const missed = Object.entries(S.keyMisses).sort((a, b) => b[1] - a[1]).slice(0, 6);
  $('missedKeys').innerHTML = missed.length
    ? 'most missed keys: ' + missed.map(([k, n]) => `<kbd>${escapeHtml(k === ' ' ? 'space' : k)}</kbd>×${n}`).join(' ')
    : 'no missed keys — nice.';
  if (!camOn) $('missedKeys').innerHTML += '<br>turn on <b>camera</b> to check whether you use the right finger for each key.';
}

function escapeHtml(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- rendering words ----------
function renderWords() {
  const box = $('words');
  box.innerHTML = '';
  S.words.forEach((w, i) => {
    const el = document.createElement('div');
    el.className = 'word';
    box.appendChild(el);
    updateWord(i, el);
  });
  S.shift = 0;
  box.style.transform = 'translateY(0)';
}

function wordEl(i) { return $('words').children[i]; }

function updateWord(i, el = wordEl(i)) {
  if (!el) return;
  const w = S.words[i], t = S.typed[i] || '';
  let html = '';
  const len = Math.max(w.length, t.length);
  for (let j = 0; j < len; j++) {
    let cls = '';
    let ch = j < w.length ? w[j] : t[j];
    if (j < t.length) cls = j >= w.length ? 'extra' : (t[j] === w[j] ? 'ok' : 'bad');
    if (i === S.idx && j === t.length) cls += ' cur';
    html += `<span class="${cls}">${escapeHtml(ch)}</span>`;
  }
  el.innerHTML = html;
  el.classList.toggle('cur-end', i === S.idx && t.length >= w.length);
  el.classList.toggle('error', i < S.idx && t !== w);
}

function scrollWords() {
  const el = wordEl(S.idx);
  if (!el) return;
  const lh = el.offsetHeight + 0; // one line
  const top = el.offsetTop;
  if (top - S.shift > lh * 1.5) S.shift = top - lh;
  else if (top < S.shift) S.shift = top;
  $('words').style.transform = `translateY(${-S.shift}px)`;
}

function ensureWords() {
  if (S.calib) return;
  if (S.words.length - S.idx < 40) {
    const more = makeWords(60, S.sentence);
    const start = S.words.length;
    S.words.push(...more);
    more.forEach((w, k) => {
      const el = document.createElement('div');
      el.className = 'word';
      $('words').appendChild(el);
      updateWord(start + k, el);
    });
  }
}

// ---------- input ----------
function nextExpected() {
  const w = S.words[S.idx], t = S.typed[S.idx];
  if (t.length > w.length) return 'Backspace';
  if (t.length === w.length) return ' ';
  return w[t.length];
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { e.preventDefault(); reset(S && S.calib); return; }
  if (e.key === 'Escape') { reset(); return; }
  if (e.ctrlKey && e.key !== 'Backspace' || e.metaKey || e.altKey) return;
  if (!$('historyView').hidden) $('historyView').hidden = true;
  if (S.ended) return;
  if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();

  const t0 = e.timeStamp || performance.now();

  if (e.key === 'Backspace') {
    e.preventDefault();
    if (!S.started) return;
    if (S.typed[S.idx] === '') {
      // Allow going back into the previous word only if it was mistyped.
      if (S.idx > 0 && S.typed[S.idx - 1] !== S.words[S.idx - 1]) {
        S.typed.pop();
        S.idx--;
        updateWord(S.idx + 1);
        if (e.ctrlKey) S.typed[S.idx] = '';
      }
    } else {
      S.typed[S.idx] = e.ctrlKey ? '' : S.typed[S.idx].slice(0, -1);
    }
    updateWord(S.idx);
    scrollWords();
    flashKey('Backspace', true);
    camCheck('Backspace', t0);
    updateGuide();
    return;
  }

  if (e.key.length !== 1) return;
  e.preventDefault();
  const ch = e.key;
  if (!S.started) { if (ch === ' ') return; startTest(); }

  const w = S.words[S.idx];
  const typed = S.typed[S.idx];
  const expected = typed.length < w.length ? w[typed.length] : ' ';
  const fExp = fingerFor(expected) || 'th';

  if (ch === ' ') {
    if (typed === '') return;
    if (S.calib && S.idx === S.words.length - 1) { finishCalibration(); return; }
    const ok = typed === w;
    countKey(ok, ' ', 'th');
    S.idx++;
    S.typed.push('');
    updateWord(S.idx - 1);
    updateWord(S.idx);
    ensureWords();
    scrollWords();
  } else {
    if (typed.length >= w.length + 10) return;
    const ok = ch === expected;
    countKey(ok, typed.length < w.length ? expected : ' ', fExp);
    S.typed[S.idx] = typed + ch;
    updateWord(S.idx);
    scrollWords();
  }
  flashKey(CHAR_MAP[ch] ? CHAR_MAP[ch].id : null, true);
  camCheck(ch, t0);
  updateGuide();
  if (S.calib && S.idx === S.words.length - 1 && S.typed[S.idx].length >= S.words[S.idx].length) finishCalibration();
});

function countKey(ok, expectedChar, finger) {
  S.keystrokes++;
  const fs = S.fingerStats[finger] || (S.fingerStats[finger] = { total: 0, miss: 0 });
  fs.total++;
  if (ok) S.correctKeys++;
  else { fs.miss++; S.keyMisses[expectedChar] = (S.keyMisses[expectedChar] || 0) + 1; }
}

// ---------- camera checking ----------
function camCheck(ch, t) {
  if (!Cam.ready) return;
  if (S.calib) { Cam.calibSample(ch, t); return; }
  const expected = fingerFor(ch);
  if (!expected) return;
  const inTest = S.started && !S.ended;
  const record = S;
  Cam.detect(ch, t, (r) => {
    const res = { key: ch, expected, status: r.status, detected: r.finger, ok: fingerMatches(expected, r.finger) };
    if (inTest && record === S) S.camChecks.push(res);
    showCamResult(res);
  });
}

function showCamResult(r) {
  const key = r.key === ' ' ? 'space' : r.key === 'Backspace' ? 'backspace' : r.key;
  let msg;
  if (r.status === 'nohands') msg = `<span class="muted">no hands visible</span>`;
  else if (r.status === 'unsure') msg = `<kbd>${escapeHtml(key)}</kbd> <span class="muted">couldn't tell which finger</span>`;
  else if (r.ok) msg = `<kbd>${escapeHtml(key)}</kbd> <span class="good">✓ ${FINGER_NAMES[r.detected]}</span>`;
  else msg = `<kbd>${escapeHtml(key)}</kbd> <span class="bad">✗ used ${FINGER_NAMES[r.detected]}</span> — should be ${FINGER_NAMES[r.expected]}`;
  $('camLast').innerHTML = msg;
  if (r.status === 'ok') {
    Cam.showFlash(r.detected, r.ok);
    flashFinger(r.detected, r.ok ? 'good' : 'bad');
  }
  updateCamInfo();
}

function updateCamInfo() {
  if (!S) return;
  const checked = S.camChecks.filter(c => c.status === 'ok');
  const ok = checked.filter(c => c.ok).length;
  $('camAcc').textContent = checked.length
    ? `right finger ${Math.round((ok / checked.length) * 100)}% · ${checked.length} keys checked`
    : 'keep both hands in view of the camera';
}

async function setCamera(on) {
  settings.camera = on;
  saveSettings();
  $('cameraBtn').classList.toggle('active', on);
  $('camBox').hidden = !on;
  $('camInfo').hidden = !on;
  if (on) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      Cam.onStatus('camera needs https or localhost — see README', true);
      return;
    }
    await Cam.start($('video'), $('overlay'));
    // Finger detection is far more accurate once calibrated, so start that right away the first time.
    if (Cam.ready && !Cam.calib && S && !S.started && !S.calib) startCalibration();
  } else {
    Cam.stop();
  }
}

// ---------- calibration ----------
function startCalibration() {
  if (!Cam.ready) { $('calibStatus').textContent = 'turn the camera on and wait for it to load first'; return; }
  reset(true);
  Cam.startCalibration();
  $('calibStatus').textContent = 'calibrating…';
}

function finishCalibration() {
  if (S.ended) return;
  S.ended = true;
  setExpectedFinger(null);
  $('focusHint').textContent = 'processing…';
  setTimeout(() => {
    const r = Cam.finishCalibration();
    reset();
    updateCalibStatus(r.msg, !r.ok);
  }, 500); // let the last keypresses be measured
}

function updateCalibStatus(msg, isError) {
  const el = $('calibStatus');
  el.classList.toggle('bad', !!isError);
  el.textContent = msg || (Cam.calib
    ? `calibrated · fit ±${Cam.calib.err.toFixed(2)} keys`
    : 'not calibrated — click calibrate for accurate finger detection');
  $('calibBtn').textContent = Cam.calib ? 'recalibrate' : 'calibrate';
  // Once calibrated, hands are placed by keyboard position, so manual swapping isn't needed.
  $('swapBtn').hidden = !!Cam.calib;
}
Cam.onCalibChange = () => updateCalibStatus();

Cam.onStatus = (msg, isError) => {
  $('camMsg').hidden = !msg;
  $('camMsg').textContent = msg || '';
  $('camMsg').classList.toggle('err', !!isError);
};

// ---------- finger guide (keyboard + hands) ----------
function buildKeyboard() {
  const kb = $('keyboard');
  kb.innerHTML = '';
  KEYS.forEach(row => {
    const r = document.createElement('div');
    r.className = 'kb-row';
    row.forEach(k => {
      const el = document.createElement('div');
      el.style.setProperty('--w', k.w || 1);
      if (k.spacer) { el.className = 'key spacer'; r.appendChild(el); return; }
      el.className = `key f-${k.f === 'th' ? 'lt' : k.f}`;
      el.id = 'key-' + k.id;
      el.dataset.finger = k.f;
      el.title = FINGER_NAMES[k.f];
      if (k.base) {
        const isLetter = /[a-z]/.test(k.base);
        el.innerHTML = isLetter ? `<span>${k.base.toUpperCase()}</span>`
          : `<span class="sh">${escapeHtml(k.shift)}</span><span>${escapeHtml(k.base)}</span>`;
        if (k.base === 'f' || k.base === 'j') el.classList.add('home');
      } else {
        el.innerHTML = `<span class="mod">${k.label}</span>`;
        el.classList.add('modkey');
      }
      r.appendChild(el);
    });
    kb.appendChild(r);
  });

  const legend = [['lp', 'pinky'], ['lr', 'ring'], ['lm', 'middle'], ['li', 'left index'], ['ri', 'right index'], ['lt', 'thumbs']];
  $('legend').innerHTML = legend.map(([f, n]) => `<span><i class="chip" style="background:var(--f-${f})"></i>${n}</span>`).join('');
}

function buildHands() {
  // Left-hand geometry; right hand is mirrored.
  const fingers = [
    { k: 'p', x: 30, top: 58, label: 'P' },
    { k: 'r', x: 60, top: 30, label: 'R' },
    { k: 'm', x: 90, top: 18, label: 'M' },
    { k: 'i', x: 120, top: 34, label: 'I' },
  ];
  const svg = (side) => {
    let s = side === 'r' ? '<g transform="translate(200,0) scale(-1,1)">' : '<g>';
    s += '<rect class="palm" x="28" y="96" width="122" height="84" rx="26"/>';
    fingers.forEach(f => {
      s += `<rect class="finger f-${side}${f.k}" data-f="${side}${f.k}" x="${f.x}" y="${f.top}" width="27" height="${120 - f.top}" rx="13.5"/>`;
    });
    s += `<rect class="finger f-${side}t" data-f="${side}t" x="139" y="100" width="27" height="70" rx="13.5" transform="rotate(32 152 168)"/>`;
    s += '</g>';
    // labels (not mirrored so the text reads correctly)
    const lx = (x) => side === 'r' ? 200 - x - 13.5 : x + 13.5;
    fingers.forEach(f => { s += `<text x="${lx(f.x)}" y="${f.top + 20}">${f.label}</text>`; });
    return s;
  };
  $('handL').innerHTML = svg('l');
  $('handR').innerHTML = svg('r');
}

let expectedFinger = null;
function setExpectedFinger(info) {
  document.querySelectorAll('.key.next, .finger.next').forEach(el => el.classList.remove('next'));
  Cam.nextKey = info ? info.keys[0].id : null;
  if (!info) { $('nextFinger').textContent = ''; return; }
  info.keys.forEach(k => {
    const el = $('key-' + k.id);
    if (el) el.classList.add('next');
    const fs = k.f === 'th' ? ['lt', 'rt'] : [k.f];
    fs.forEach(f => document.querySelectorAll(`.finger[data-f="${f}"]`).forEach(x => x.classList.add('next')));
  });
  const main = info.keys[0];
  let txt = `next: ${info.label} → ${FINGER_NAMES[main.f]}`;
  if (info.keys[1]) txt += ` + ${FINGER_NAMES[info.keys[1].f]} on shift`;
  $('nextFinger').textContent = txt;
}

function updateGuide() {
  if (!S || S.ended) return setExpectedFinger(null);
  const ch = nextExpected();
  const keys = keysFor(ch);
  if (!keys.length) return setExpectedFinger(null);
  const label = ch === ' ' ? 'space' : ch === 'Backspace' ? 'backspace' : ch;
  setExpectedFinger({ keys, label });
}

function flashKey(id, ok) {
  if (!id) return;
  const el = $('key-' + id);
  if (!el) return;
  el.classList.remove('press');
  void el.offsetWidth;
  el.classList.add('press');
}

function flashFinger(f, cls) {
  document.querySelectorAll(`.finger[data-f="${f}"]`).forEach(el => {
    el.classList.remove('good', 'bad');
    el.classList.add(cls);
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove(cls), 500);
  });
}

// ---------- history ----------
function showHistory() {
  const hist = store.get('et-history', []);
  const best = {};
  hist.forEach(h => { best[h.dur] = Math.max(best[h.dur] || 0, h.wpm); });
  let html = '<tr><th>date</th><th>mode</th><th>wpm</th><th>acc</th><th>raw</th><th>fingers</th></tr>';
  if (!hist.length) html += '<tr><td colspan="6" class="muted">no tests yet</td></tr>';
  hist.forEach(h => {
    const d = new Date(h.date);
    const mode = [h.dur + 's', h.numbers && 'num', h.punct && 'punct'].filter(Boolean).join(' ');
    html += `<tr><td>${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
      <td>${mode}</td><td class="${h.wpm === best[h.dur] ? 'pb' : ''}">${h.wpm}</td><td>${h.acc}%</td><td>${h.raw}</td>
      <td>${h.finger === null ? '—' : h.finger + '%'}</td></tr>`;
  });
  $('historyTable').innerHTML = html;
  $('historyView').hidden = false;
  $('historyView').scrollIntoView({ behavior: 'smooth' });
}

// ---------- toolbar ----------
function saveSettings() { store.set('et-settings', settings); }

function syncToolbar() {
  document.querySelectorAll('#durations button').forEach(b => b.classList.toggle('active', +b.dataset.dur === settings.dur));
  $('numbersBtn').classList.toggle('active', settings.numbers);
  $('punctBtn').classList.toggle('active', settings.punct);
  $('keyboardBtn').classList.toggle('active', settings.keyboard);
  $('guide').classList.toggle('nokb', !settings.keyboard);
  $('swapBtn').classList.toggle('active', Cam.swap);
}

document.querySelectorAll('#durations button').forEach(b => b.addEventListener('click', () => {
  settings.dur = +b.dataset.dur; saveSettings(); syncToolbar(); reset();
}));
$('numbersBtn').onclick = () => { settings.numbers = !settings.numbers; saveSettings(); syncToolbar(); reset(); };
$('punctBtn').onclick = () => { settings.punct = !settings.punct; saveSettings(); syncToolbar(); reset(); };
$('keyboardBtn').onclick = () => { settings.keyboard = !settings.keyboard; saveSettings(); syncToolbar(); };
$('cameraBtn').onclick = () => setCamera(!settings.camera);
$('calibBtn').onclick = startCalibration;
$('swapBtn').onclick = () => { Cam.swap = !Cam.swap; localStorage.setItem('et-swap', Cam.swap ? '1' : '0'); syncToolbar(); };
$('resetBtn').onclick = () => reset();
$('againBtn').onclick = () => reset();
$('historyBtn').onclick = () => ($('historyView').hidden ? showHistory() : ($('historyView').hidden = true));
$('clearHistory').onclick = () => { if (confirm('Clear all saved results?')) { store.set('et-history', []); showHistory(); } };
$('themeBtn').onclick = () => {
  const dark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('et-theme', dark ? 'dark' : 'light');
};
// Clicking toolbar buttons shouldn't keep focus (space would re-click them).
document.querySelectorAll('button').forEach(b => b.addEventListener('mouseup', () => b.blur()));
window.addEventListener('resize', () => S && scrollWords());

// ---------- init ----------
buildKeyboard();
buildHands();
syncToolbar();
reset();
updateCalibStatus();
if (settings.camera) setCamera(true);
