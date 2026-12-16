// Efficiency Typing — typing test with finger guide and camera finger checking.

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};

const settings = Object.assign({ dur: 60, numbers: false, punct: false, keyboard: true },
  store.get('et-settings', {}));
let cameraOn = false;

let S; // test state

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
const keyLabel = (ch) => ch === ' ' ? 'space' : ch === 'Backspace' ? 'backspace' : ch;
const fingerPill = (f) => `<span class="pill f-${f === 'th' ? 'lt' : f}">${FINGER_NAMES[f]}</span>`;
// Fingers that light up on the hand diagrams for a finger id.
const handFingers = (f) => f === 'th' ? ['lt', 'rt'] : f === 'ix' ? ['li', 'ri'] : [f];

// ---------- word generation ----------
function rand(n) { return Math.floor(Math.random() * n); }

function makeWords(n, st) {
  const out = [];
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
  return out;
}

// ---------- test lifecycle ----------
function reset() {
  clearInterval(S && S.interval);
  S = {
    words: [], typed: [''], idx: 0, started: false, ended: false, startTime: 0, interval: 0,
    keystrokes: 0, correctKeys: 0, keyMisses: {}, fingerStats: {}, camChecks: [], shift: 0,
    sentence: { newSentence: true },
  };
  S.words = makeWords(120, S.sentence);
  $('resultsView').hidden = true;
  $('testView').hidden = false;
  $('focusHint').style.opacity = 1;
  $('timer').textContent = settings.dur;
  $('liveWpm').textContent = '0';
  $('liveAcc').textContent = '100';
  renderWords();
  updateGuide();
  updateCamInfo();
}

function startTest() {
  S.started = true;
  S.startTime = performance.now();
  $('focusHint').style.opacity = 0;
  S.interval = setInterval(tick, 100);
}

function tick() {
  const elapsed = (performance.now() - S.startTime) / 1000;
  const left = Math.max(0, settings.dur - elapsed);
  $('timer').textContent = Math.ceil(left);
  if (elapsed > 1) {
    const st = calcStats(elapsed);
    $('liveWpm').textContent = Math.round(st.wpm);
    $('liveAcc').textContent = Math.round(st.acc);
  }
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
    acc: S.keystrokes ? (S.correctKeys / S.keystrokes) * 100 : 100,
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
  const mode = [settings.dur + ' seconds', settings.numbers && 'numbers', settings.punct && 'punctuation'].filter(Boolean).join(' · ');
  $('rSub').textContent = `${mode} · ${S.correctKeys} of ${S.keystrokes} keystrokes correct`;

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
  for (const f of ['lp', 'lr', 'lm', 'li', 'ix', 'th', 'ri', 'rm', 'rr', 'rp']) {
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
    html += `<tr><td><span class="chip f-${f === 'th' ? 'lt' : f}"></span>${FINGER_NAMES[f]}</td>
      <td>${fs.total}</td><td class="${fs.total && fs.miss / fs.total > 0.1 ? 'bad' : ''}">${typo}</td>${camCells}</tr>`;
  }
  $('fingerTable').innerHTML = html;
  const missed = Object.entries(S.keyMisses).sort((a, b) => b[1] - a[1]).slice(0, 6);
  $('missedKeys').innerHTML = missed.length
    ? 'Most missed keys: ' + missed.map(([k, n]) => `<kbd>${escapeHtml(keyLabel(k))}</kbd> ×${n}`).join('&nbsp; ')
    : 'No missed keys. Nice.';
  if (!camOn) $('missedKeys').innerHTML += '<br><span class="muted">Turn on the <b>camera</b> to see whether you use the right finger for each key.</span>';
}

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
  box.appendChild(caret);
  requestAnimationFrame(placeCaret);
}

function wordEl(i) { return $('words').querySelectorAll('.word')[i]; }

// One caret element that slides between letters (sits in the gap, never on top of a glyph).
const caret = document.createElement('div');
caret.className = 'caret idle';
let caretIdleTimer = 0;
function placeCaret() {
  const box = $('words');
  if (caret.parentNode !== box) box.appendChild(caret);
  const el = wordEl(S.idx);
  if (!el) return;
  const cur = el.querySelector('.cur');
  const spans = el.querySelectorAll('span');
  let x, ref;
  if (cur) { ref = cur; x = cur.offsetLeft; }
  else { ref = spans[spans.length - 1]; x = ref.offsetLeft + ref.offsetWidth; }
  caret.style.left = (x - 1) + 'px';
  caret.style.top = (ref.offsetTop + (ref.offsetHeight - caret.offsetHeight) / 2) + 'px';
  // Solid while typing, blinking when idle.
  caret.classList.remove('idle');
  clearTimeout(caretIdleTimer);
  caretIdleTimer = setTimeout(() => caret.classList.add('idle'), 600);
}

function updateWord(i, el = wordEl(i)) {
  if (!el) return;
  const w = S.words[i], t = S.typed[i] || '';
  let html = '';
  for (let j = 0; j < Math.max(w.length, t.length); j++) {
    let cls = '';
    const ch = j < w.length ? w[j] : t[j];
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
  // Keep the current line second from the top, so one finished line stays visible above it.
  const shift = Math.max(0, el.offsetTop - el.offsetHeight);
  $('words').style.transform = `translateY(${-shift}px)`;
  placeCaret();
}

function ensureWords() {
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
  if ($('calibModal').open) { handleModalKey(e); return; }
  if (e.key === 'Tab') { e.preventDefault(); reset(); return; }
  if (e.key === 'Escape') { reset(); return; }
  if (e.ctrlKey && e.key !== 'Backspace' || e.metaKey || e.altKey) return;
  if (!$('historyView').hidden && e.key.length === 1) $('historyView').hidden = true;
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
    flashKey('Backspace');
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

  if (ch === ' ') {
    if (typed === '') return;
    countKey(typed === w, ' ', 'th');
    S.idx++;
    S.typed.push('');
    updateWord(S.idx - 1);
    updateWord(S.idx);
    ensureWords();
    scrollWords();
  } else {
    if (typed.length >= w.length + 10) return;
    countKey(ch === expected, expected, fingerFor(expected) || 'th');
    S.typed[S.idx] = typed + ch;
    updateWord(S.idx);
    scrollWords();
  }
  flashKey(CHAR_MAP[ch] ? CHAR_MAP[ch].id : null);
  camCheck(ch, t0);
  updateGuide();
});

function countKey(ok, expectedChar, finger) {
  S.keystrokes++;
  const fs = S.fingerStats[finger] || (S.fingerStats[finger] = { total: 0, miss: 0 });
  fs.total++;
  if (ok) S.correctKeys++;
  else { fs.miss++; S.keyMisses[expectedChar] = (S.keyMisses[expectedChar] || 0) + 1; }
}

// ---------- camera checking during the test ----------
function camCheck(ch, t) {
  if (!cameraOn || !Cam.ready || !Cam.calib) return;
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
  const key = `<kbd>${escapeHtml(keyLabel(r.key))}</kbd>`;
  let msg;
  if (r.status === 'nohands') msg = `<span class="muted">No hands in view</span>`;
  else if (r.status === 'unsure') msg = `${key} <span class="muted">couldn't tell which finger</span>`;
  else if (r.ok) msg = `${key} <span class="tag good">✓ ${FINGER_NAMES[r.detected]}</span>`;
  else msg = `${key} <span class="tag bad">✗ ${FINGER_NAMES[r.detected]}</span> <span class="muted">use ${FINGER_NAMES[r.expected]}</span>`;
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
  const fit = Cam.calib ? `calibrated, ±${Cam.calib.err.toFixed(2)} keys` : '';
  $('camAcc').textContent = checked.length
    ? `Right finger ${Math.round((ok / checked.length) * 100)}% of ${checked.length} keys · ${fit}`
    : `Keep both hands in view · ${fit}`;
}
Cam.onCalibChange = () => updateCamInfo();

Cam.onStatus = (msg, isError) => {
  $('camMsg').hidden = !msg;
  $('camMsg').textContent = msg || '';
  $('camMsg').classList.toggle('err', !!isError);
};

// ---------- camera setup + calibration modal ----------
const CALIB_TEXT = 'the quick brown fox jumps over the lazy dog pack my box with five dozen liquor jugs';
const modal = $('calibModal');
let setup = { step: 1, done: false, wasOn: false, pos: 0, handTimer: 0, finishing: false };

function moveCam(slotId) {
  $(slotId).appendChild($('camBox'));
  const v = $('video');
  if (v.srcObject) v.play().catch(() => {});
}

async function openCamSetup() {
  setup = { step: 1, done: false, wasOn: cameraOn, pos: 0, handTimer: 0, finishing: false };
  moveCam('modalSlot');
  $('camPanel').hidden = true;
  $('useSavedBtn').hidden = !Cam.calib;
  goStep(1);
  modal.showModal();
  $('startCalBtn').focus();
  setup.handTimer = setInterval(updateHandCheck, 250);
  if (!Cam.enabled) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      Cam.onStatus('The camera needs an https:// or localhost address.', true);
      return;
    }
    await Cam.start($('video'), $('overlay'));
  }
  updateHandCheck();
}

function goStep(n) {
  setup.step = n;
  document.querySelectorAll('.modal .step').forEach(el => { el.hidden = +el.dataset.step !== n; });
  document.querySelectorAll('#steps li').forEach(li => {
    li.classList.toggle('active', +li.dataset.step === n);
    li.classList.toggle('done', +li.dataset.step < n);
  });
  Cam.nextKey = null;
}

function updateHandCheck() {
  const last = Cam.frames[Cam.frames.length - 1];
  const n = last && performance.now() - last.t < 600 ? last.hands.length : 0;
  const li = $('chkHands');
  li.classList.toggle('ok', n === 2);
  li.classList.toggle('warn', n === 1);
  $('chkHandsText').textContent = !Cam.ready ? 'Both hands visible on the keyboard'
    : n === 2 ? 'Both hands visible ✓' : n === 1 ? 'Only one hand visible' : 'No hands visible yet';
  $('startCalBtn').disabled = !Cam.ready;
}

function startCalibrationStep() {
  if (!Cam.ready) return;
  goStep(2);
  setup.pos = 0;
  setup.finishing = false;
  Cam.startCalibration();
  renderCalibText();
}

function renderCalibText() {
  const p = setup.pos;
  $('calibText').innerHTML = [...CALIB_TEXT].map((c, i) =>
    `<span class="${i < p ? 'ok' : i === p ? 'cur' : ''}">${c === ' ' ? '&nbsp;' : escapeHtml(c)}</span>`).join('').replace(/&nbsp;<\/span>/g, ' </span>');
  if (p >= CALIB_TEXT.length) { $('calibHint').textContent = 'Working it out…'; Cam.nextKey = null; return; }
  const ch = CALIB_TEXT[p];
  const f = fingerFor(ch);
  $('calibHint').innerHTML = `next <kbd>${keyLabel(ch)}</kbd> with ${fingerPill(f)} &nbsp;·&nbsp; ${p} / ${CALIB_TEXT.length}`;
  Cam.nextKey = keyIdFor(ch);
  setExpectedFinger({ keys: keysFor(ch), label: keyLabel(ch) });
}

function handleModalKey(e) {
  if (e.key === 'Escape') return; // handled by the dialog's cancel event
  if (setup.step !== 2) {
    if (e.key === 'Enter' && document.activeElement.tagName !== 'BUTTON') {
      e.preventDefault();
      (setup.step === 1 ? $('startCalBtn') : $('doneBtn')).click();
    }
    return;
  }
  if (e.key === 'Tab' || e.key === ' ' || e.key.length === 1) e.preventDefault();
  if (e.key.length !== 1 || setup.finishing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key !== CALIB_TEXT[setup.pos]) {
    const el = $('calibText');
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
    return;
  }
  Cam.calibSample(e.key, e.timeStamp || performance.now());
  flashKey(CHAR_MAP[e.key] && CHAR_MAP[e.key].id);
  setup.pos++;
  renderCalibText();
  if (setup.pos >= CALIB_TEXT.length) {
    setup.finishing = true;
    setTimeout(finishCalibrationStep, 500); // let the last keypresses be measured
  }
}

function finishCalibrationStep() {
  const r = Cam.finishCalibration();
  goStep(3);
  const box = $('calibResult');
  box.className = 'calib-result ' + (r.ok ? 'ok' : 'fail');
  box.innerHTML = r.ok
    ? `<strong>Calibrated.</strong><small>${escapeHtml(r.msg.replace(/^calibrated\s*/, ''))}</small>`
    : `<strong>That didn't work.</strong><small>${escapeHtml(r.msg.replace(/^calibration failed\s*—\s*/, ''))}</small>`;
  $('calibResultHelp').hidden = !r.ok;
  $('doneBtn').disabled = !r.ok;
  if (r.ok) setup.done = true;
  (r.ok ? $('doneBtn') : $('redoBtn')).focus();
  updateGuide();
}

function finishSetup() {
  setup.done = true;
  modal.close();
}

function setCameraUi(on) {
  cameraOn = on;
  $('cameraBtn').classList.toggle('active', on);
  $('cameraLabel').textContent = on ? 'camera on' : 'camera';
  $('camPanel').hidden = !on;
  $('guideRow').classList.toggle('with-cam', on);
  if (on) moveCam('panelSlot');
}

function cameraOff() {
  Cam.stop();
  setCameraUi(false);
}

modal.addEventListener('cancel', (e) => {
  // Esc during typing goes back a step instead of closing.
  if (setup.step === 2) { e.preventDefault(); Cam.cancelCalibration(); goStep(1); updateGuide(); }
});
modal.addEventListener('close', () => {
  clearInterval(setup.handTimer);
  Cam.cancelCalibration();
  Cam.nextKey = null;
  if (setup.done || (setup.wasOn && Cam.calib)) { setCameraUi(true); reset(); }
  else cameraOff();
  updateGuide();
});

$('startCalBtn').onclick = startCalibrationStep;
$('useSavedBtn').onclick = finishSetup;
$('calBackBtn').onclick = () => { Cam.cancelCalibration(); goStep(1); updateGuide(); };
$('redoBtn').onclick = startCalibrationStep;
$('doneBtn').onclick = finishSetup;
$('modalClose').onclick = () => modal.close();
$('recalBtn').onclick = openCamSetup;
$('camOffBtn').onclick = cameraOff;
$('cameraBtn').onclick = () => (cameraOn ? cameraOff() : openCamSetup());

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
      el.title = FINGER_NAMES[k.f];
      if (k.base) {
        el.innerHTML = /[a-z]/.test(k.base) ? `<span>${k.base.toUpperCase()}</span>`
          : `<span class="sh">${escapeHtml(k.shift)}</span><span>${escapeHtml(k.base)}</span>`;
        if (k.base === 'f' || k.base === 'j') el.classList.add('home');
      } else {
        el.innerHTML = `<span class="mod">${k.label}</span>`;
      }
      r.appendChild(el);
    });
    kb.appendChild(r);
  });

  const legend = [['lp', 'pinkies'], ['lr', 'ring'], ['lm', 'middle'], ['li', 'left index'], ['ix', 'either index'], ['ri', 'right index'], ['lt', 'thumbs']];
  $('legend').innerHTML = legend.map(([f, n]) => `<span><i class="chip f-${f}"></i>${n}</span>`).join('');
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
    const lx = (x) => side === 'r' ? 200 - x - 13.5 : x + 13.5;
    fingers.forEach(f => { s += `<text x="${lx(f.x)}" y="${f.top + 20}">${f.label}</text>`; });
    return s;
  };
  $('handL').innerHTML = svg('l');
  $('handR').innerHTML = svg('r');
}

function setExpectedFinger(info) {
  document.querySelectorAll('.key.next, .finger.next').forEach(el => el.classList.remove('next'));
  if (!modal.open) Cam.nextKey = info ? info.keys[0].id : null;
  if (!info) { $('nextFinger').innerHTML = ''; return; }
  info.keys.forEach(k => {
    const el = $('key-' + k.id);
    if (el) el.classList.add('next');
    const fs = handFingers(k.f);
    fs.forEach(f => document.querySelectorAll(`.finger[data-f="${f}"]`).forEach(x => x.classList.add('next')));
  });
  let html = `next <kbd>${escapeHtml(info.label)}</kbd> with ${fingerPill(info.keys[0].f)}`;
  if (info.keys[1]) html += `<br><span class="muted">shift with</span> ${fingerPill(info.keys[1].f)}`;
  $('nextFinger').innerHTML = html;
}

function updateGuide() {
  if (modal.open && setup.step === 2) return; // calibration drives the guide
  if (!S || S.ended) return setExpectedFinger(null);
  const ch = nextExpected();
  const keys = keysFor(ch);
  if (!keys.length) return setExpectedFinger(null);
  setExpectedFinger({ keys, label: keyLabel(ch) });
}

function flashKey(id) {
  const el = id && $('key-' + id);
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
  let html = '<tr><th>date</th><th>mode</th><th>wpm</th><th>accuracy</th><th>raw</th><th>right finger</th></tr>';
  if (!hist.length) html += '<tr><td colspan="6" class="muted">No tests yet.</td></tr>';
  hist.forEach(h => {
    const d = new Date(h.date);
    const mode = [h.dur + 's', h.numbers && 'numbers', h.punct && 'punctuation'].filter(Boolean).join(' · ');
    html += `<tr><td>${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
      <td>${mode}</td><td class="${h.wpm === best[h.dur] ? 'pb' : ''}">${h.wpm}</td><td>${h.acc}%</td><td>${h.raw}</td>
      <td>${h.finger === null ? '—' : h.finger + '%'}</td></tr>`;
  });
  $('historyTable').innerHTML = html;
  $('historyView').hidden = false;
  $('historyView').scrollIntoView({ behavior: 'smooth' });
}

// ---------- controls ----------
function saveSettings() { store.set('et-settings', settings); }

function syncControls() {
  document.querySelectorAll('#durations button').forEach(b => b.classList.toggle('active', +b.dataset.dur === settings.dur));
  $('numbersBtn').classList.toggle('active', settings.numbers);
  $('punctBtn').classList.toggle('active', settings.punct);
  $('keyboardBtn').classList.toggle('active', settings.keyboard);
  $('guideRow').classList.toggle('nokb', !settings.keyboard);
}

document.querySelectorAll('#durations button').forEach(b => b.addEventListener('click', () => {
  settings.dur = +b.dataset.dur; saveSettings(); syncControls(); reset();
}));
$('numbersBtn').onclick = () => { settings.numbers = !settings.numbers; saveSettings(); syncControls(); reset(); };
$('punctBtn').onclick = () => { settings.punct = !settings.punct; saveSettings(); syncControls(); reset(); };
$('keyboardBtn').onclick = () => { settings.keyboard = !settings.keyboard; saveSettings(); syncControls(); };
$('resetBtn').onclick = () => reset();
$('againBtn').onclick = () => reset();
$('historyBtn').onclick = () => ($('historyView').hidden ? showHistory() : ($('historyView').hidden = true));
$('clearHistory').onclick = () => { if (confirm('Clear all saved results?')) { store.set('et-history', []); showHistory(); } };
$('themeBtn').onclick = () => {
  const dark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('et-theme', dark ? 'dark' : 'light');
  syncThemeLabel();
};
function syncThemeLabel() { $('themeBtn').textContent = document.documentElement.classList.contains('dark') ? 'light' : 'dark'; }
syncThemeLabel();
// Clicked buttons shouldn't keep focus (space would click them again).
document.querySelectorAll('main button, header button').forEach(b => b.addEventListener('mouseup', () => b.blur()));
window.addEventListener('resize', () => S && scrollWords());
document.fonts && document.fonts.ready.then(() => S && scrollWords()); // re-measure once the web font loads

// ---------- init ----------
buildKeyboard();
buildHands();
syncControls();
reset();
