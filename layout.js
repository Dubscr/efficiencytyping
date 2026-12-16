// Standard US QWERTY layout with touch-typing finger assignments.
// Finger ids: l/r + p(inky) r(ing) m(iddle) i(ndex) t(humb). 'th' = either thumb.
// 'ix' = either index finger: the centre keys (5 6 T Y G H B N) can be pressed by either hand.

const FINGERS = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];

const FINGER_NAMES = {
  lp: 'left pinky', lr: 'left ring', lm: 'left middle', li: 'left index', lt: 'left thumb',
  rt: 'right thumb', ri: 'right index', rm: 'right middle', rr: 'right ring', rp: 'right pinky',
  th: 'either thumb', ix: 'either index',
};

// [base, shifted, finger] or {id, label, f, w}
const KEY_ROWS = [
  [['`', '~', 'lp'], ['1', '!', 'lp'], ['2', '@', 'lr'], ['3', '#', 'lm'], ['4', '$', 'li'], ['5', '%', 'ix'],
   ['6', '^', 'ix'], ['7', '&', 'ri'], ['8', '*', 'rm'], ['9', '(', 'rr'], ['0', ')', 'rp'], ['-', '_', 'rp'],
   ['=', '+', 'rp'], { id: 'Backspace', label: 'backspace', f: 'rp', w: 2 }],
  [{ id: 'Tab', label: 'tab', f: 'lp', w: 1.5 }, ['q', 'Q', 'lp'], ['w', 'W', 'lr'], ['e', 'E', 'lm'],
   ['r', 'R', 'li'], ['t', 'T', 'ix'], ['y', 'Y', 'ix'], ['u', 'U', 'ri'], ['i', 'I', 'rm'], ['o', 'O', 'rr'],
   ['p', 'P', 'rp'], ['[', '{', 'rp'], [']', '}', 'rp'], ['\\', '|', 'rp', 1.5]],
  [{ id: 'CapsLock', label: 'caps', f: 'lp', w: 1.75 }, ['a', 'A', 'lp'], ['s', 'S', 'lr'], ['d', 'D', 'lm'],
   ['f', 'F', 'li'], ['g', 'G', 'ix'], ['h', 'H', 'ix'], ['j', 'J', 'ri'], ['k', 'K', 'rm'], ['l', 'L', 'rr'],
   [';', ':', 'rp'], ["'", '"', 'rp'], { id: 'Enter', label: 'enter', f: 'rp', w: 2.25 }],
  [{ id: 'ShiftLeft', label: 'shift', f: 'lp', w: 2.25 }, ['z', 'Z', 'lp'], ['x', 'X', 'lr'], ['c', 'C', 'lm'],
   ['v', 'V', 'li'], ['b', 'B', 'ix'], ['n', 'N', 'ix'], ['m', 'M', 'ri'], [',', '<', 'rm'], ['.', '>', 'rr'],
   ['/', '?', 'rp'], { id: 'ShiftRight', label: 'shift', f: 'rp', w: 2.75 }],
  [{ spacer: true, w: 3.75 }, { id: 'Space', label: '', f: 'th', w: 6.25 }, { spacer: true, w: 5 }],
];

// Normalise row entries into objects.
const KEYS = KEY_ROWS.map(row => row.map(k => {
  if (Array.isArray(k)) return { id: 'k' + k[0], base: k[0], shift: k[1], label: k[0], f: k[2], w: k[3] || 1 };
  return k;
}));

// char -> { id, f, shift }
const CHAR_MAP = {};
KEYS.flat().forEach(k => {
  if (k.base) {
    CHAR_MAP[k.base] = { id: k.id, f: k.f, shift: false };
    CHAR_MAP[k.shift] = { id: k.id, f: k.f, shift: true };
  }
});
CHAR_MAP[' '] = { id: 'Space', f: 'th', shift: false };

// Key centres in keyboard units (1 = one key width, rows 0..4), used by camera calibration.
const KEY_GEOM = {};
KEYS.forEach((row, r) => {
  let x = 0;
  row.forEach(k => {
    const w = k.w || 1;
    if (!k.spacer) KEY_GEOM[k.id] = { cx: x + w / 2, cy: r, w };
    x += w;
  });
});

function keyIdFor(ch) {
  if (ch === 'Backspace') return 'Backspace';
  const m = CHAR_MAP[ch];
  return m ? m.id : null;
}

// Which finger should press the key that produces `ch` (or a named key).
function fingerFor(ch) {
  if (ch === 'Backspace') return 'rp';
  const m = CHAR_MAP[ch];
  return m ? m.f : null;
}

// Keys to highlight for a character: the key, plus the opposite-hand shift if needed.
function keysFor(ch) {
  if (ch === 'Backspace') return [{ id: 'Backspace', f: 'rp' }];
  const m = CHAR_MAP[ch];
  if (!m) return [];
  const out = [{ id: m.id, f: m.f }];
  if (m.shift) {
    // Centre keys: use the shift opposite the side of the keyboard the key is on.
    const leftHand = m.f === 'ix' ? '5%tTgGbB'.includes(ch) : m.f[0] === 'l';
    out.push(leftHand ? { id: 'ShiftRight', f: 'rp' } : { id: 'ShiftLeft', f: 'lp' });
  }
  return out;
}

function fingerMatches(expected, detected) {
  if (!expected || !detected) return false;
  if (expected === 'th') return detected === 'lt' || detected === 'rt';
  if (expected === 'ix') return detected === 'li' || detected === 'ri';
  return expected === detected;
}

const WORDS = `the be of and a to in he have it that for they with as not on she at by this we you do but from or
which one would all will there say who make when can more if no man out other so what time up go about than into
could state only new year some take come these know see use get like then first any work now may such give over
think most even find day also after way many must look before great back through long where much should well people
down own just because good each those feel seem how high too place little world very still nation hand old life tell
write become here show house both between need mean call develop under last right move thing general school never
same another begin while number part turn real leave might want point form off child few small since against ask
late home interest large person end open public follow during present without again hold govern around possible
head consider word program problem however lead system set order eye plan run keep face fact group play stand
increase early course change help line city put close case force meet once water upon war build hear light unite
live every country bring center let side try provide continue name certain power pay result question study woman
member until far night always service away report something company week church toward start social room figure
nature though young less enough almost read include president nothing yet better big boy cost business value
second why clear expect family complete act sense mind experience art next near direct car law industry important
girl god several matter usual rather per often kind among white reason action return foot care simple within love
human along appear doctor believe speak active student month drive concern best door hope example inform body
ever least probable understand reach effect different idea whole control condition field pass fall note special
talk particular today measure walk teach low hour type carry rate remain full street easy although record sit
paper book shape music sleep produce letter ready spell tail box air among four ago children such`.split(/\s+/).filter(Boolean);
