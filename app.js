const $ = (id) => document.getElementById(id);
const STORE = 'echolings';
let list = [];
try { list = JSON.parse(localStorage.getItem(STORE)) || []; } catch {}
let current = null; // { id, v, clip?, rate?, visitor? }
let audio;

const ctxAudio = () => {
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  return audio;
};

// Recordings live in IndexedDB; they never leave the phone.
function db(mode, fn) {
  return new Promise((done, fail) => {
    const open = indexedDB.open(STORE, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('clips');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('clips', mode);
      const req = fn(tx.objectStore('clips'));
      tx.oncomplete = () => { open.result.close(); done(req.result); };
      tx.onerror = () => fail(tx.error);
    };
  });
}

function draw(canvas, c, time) {
  const g = canvas.getContext('2d'), W = canvas.width, r = Echo.rng(c.seed);
  g.clearRect(0, 0, W, W);
  g.save();
  g.scale(W / 200, W / 200);
  const size = 46 + c.f.loud * 18, breathe = Math.sin(time / (500 - c.f.chaos * 300)) * 3;
  const rx = size * (1.15 - c.f.pitch * 0.3), ry = size * (0.85 + c.f.pitch * 0.3) + breathe;
  const cx = 100, cy = 165 - ry;
  const main = `hsl(${c.hue} 75% 62%)`, dark = `hsl(${c.hue} 60% 40%)`;
  const dot = (x, y, w, h, fill) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, w, h, 0, 0, 7); g.fill(); };

  if (c.rarity === 'Mythic' || c.rarity === 'Rare') dot(cx, cy, rx + 24, ry + 20, `hsl(${c.hue} 90% 70% / .16)`);
  dot(100, 172, rx, 7, '#0006');
  if (c.tail) {
    g.strokeStyle = dark; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx + rx * 0.7, cy + ry * 0.4);
    g.quadraticCurveTo(cx + rx + 30, cy + 20, cx + rx + 14 + breathe * 2, cy - 18); g.stroke();
  }
  for (let i = 0; i < c.feet; i++) dot(cx - rx * 0.6 + (rx * 1.2 * i) / (c.feet - 1), 167, 11, 8, dark);
  for (const side of [-1, 1]) {
    const x = cx + side * rx * 0.55, y = cy - ry * 0.7;
    g.fillStyle = dark; g.strokeStyle = dark; g.lineWidth = 4;
    if (c.ears === 0) { g.beginPath(); g.moveTo(x - 14, y); g.lineTo(x + side * 10, y - 34); g.lineTo(x + 14, y); g.fill(); }
    if (c.ears === 1) dot(x, y - 8, 15, 15, dark);
    if (c.ears === 2) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + side * 12, y - 28 + breathe); g.stroke(); dot(x + side * 12, y - 28 + breathe, 6, 6, main); }
    if (c.ears === 3) dot(x + side * 8, y - 10, 9, 24, dark);
  }

  // Noisy sounds grow fuzzy edges; tonal ones stay smooth.
  g.fillStyle = main; g.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2, k = 1 + (i % 2) * c.f.noise * 0.16;
    g.lineTo(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k);
  }
  g.fill();
  dot(cx, cy + ry * 0.4, rx * 0.55, ry * 0.42, `hsl(${c.hue} 80% 82%)`);
  for (let i = 0; i < c.spots; i++) dot(cx + (r() - 0.5) * rx * 1.3, cy - ry * (0.45 + r() * 0.35), 3 + r() * 4, 3 + r() * 3, dark);

  const blink = (time + (c.seed % 3000)) % 3500 < 130;
  const eye = c.eyes === 1 ? 17 : 11;
  for (let i = 0; i < c.eyes; i++) {
    const x = cx + (i - (c.eyes - 1) / 2) * 30, y = cy - ry * 0.15 - (c.eyes === 3 && i === 1 ? 12 : 0);
    dot(x, y, eye, blink ? 1.5 : eye, '#fff');
    if (!blink) { dot(x, y + 1, eye * 0.55, eye * 0.6, '#171230'); dot(x - 2, y - 3, 2.2, 2.2, '#fff'); }
  }
  dot(cx, cy + ry * 0.24, 5 + c.f.loud * 7, 2 + c.f.length * 7, '#171230');
  g.restore();
}

function show(entry) {
  current = entry;
  const c = Echo.creature(entry.v);
  $('card').hidden = false;
  $('name').textContent = c.name;
  $('tag').textContent = `${entry.visitor ? "A friend's " : ''}${c.rarity} ${c.type}`;
  $('stats').replaceChildren(...[['Volume', c.f.loud], ['Pitch', c.f.pitch], ['Fuzz', c.f.noise], ['Chaos', c.f.chaos]].flatMap(([label, val]) => {
    const s = document.createElement('span'), bar = document.createElement('i');
    s.textContent = label; bar.style.width = `${8 + val * 92}%`;
    return [s, bar];
  }));
  $('keep').hidden = !entry.visitor;
  $('free').hidden = !!entry.visitor;
  $('orig').hidden = !!entry.visitor;
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(list)); }
  catch { $('msg').textContent = "Couldn't save. Is this a private tab?"; }
}

function grid() {
  $('count').textContent = list.length ? `(${list.length})` : '';
  $('grid').replaceChildren(...list.map((e) => {
    const c = Echo.creature(e.v), b = document.createElement('button'), cv = document.createElement('canvas');
    cv.width = cv.height = 200;
    draw(cv, c, 1000);
    b.append(cv, c.name);
    b.onclick = () => { show(e); scrollTo({ top: 0, behavior: 'smooth' }); };
    return b;
  }));
}

function cry() {
  const c = Echo.creature(current.v), a = ctxAudio(), r = Echo.rng(c.seed + 1);
  const base = 110 * 2 ** (c.f.pitch * 3);
  const notes = 2 + Math.round(c.f.chaos * 4);
  for (let i = 0; i < notes; i++) {
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * 0.13;
    o.type = c.f.noise > 0.5 ? 'sawtooth' : c.f.tone > 0.8 ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(base * (0.8 + r() * 0.6), t);
    o.frequency.exponentialRampToValueAtTime(base * (0.6 + r()), t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(a.destination);
    o.start(t); o.stop(t + 0.16);
  }
}

async function original() {
  const clip = await db('readonly', (s) => s.get(current.id)).catch(() => null);
  if (!clip) { $('msg').textContent = 'No recording saved for this one.'; return; }
  const a = ctxAudio(), buf = a.createBuffer(1, clip.data.length, clip.rate), src = a.createBufferSource();
  buf.getChannelData(0).set(clip.data);
  src.buffer = buf; src.connect(a.destination); src.start();
}

/** Turns a recording into a creature. Also the hook used for testing without a mic. */
async function hatch(samples, rate) {
  const f = Echo.analyze(samples, rate);
  if (!f) { $('msg').textContent = 'Too quiet. Get closer and try again.'; return null; }
  const entry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, v: Echo.fromFeatures(f).v };
  await db('readwrite', (s) => s.put({ rate, data: samples.slice(f.start, f.end) }, entry.id)).catch(() => {});
  list.unshift(entry);
  save(); grid(); show(entry); cry();
  $('msg').textContent = 'It hatched!';
  return entry;
}

async function record() {
  const btn = $('rec');
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    $('msg').textContent = 'This browser cannot record. Open the https link in Safari or Chrome.';
    return;
  }
  btn.disabled = true;
  let stream;
  try {
    const a = ctxAudio();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const rec = new MediaRecorder(stream), chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((done) => (rec.onstop = done));
    rec.start();
    $('msg').textContent = 'Listening… make the noise now!';
    for (let s = 3; s > 0; s--) {
      btn.textContent = `● ${s}`;
      await new Promise((done) => setTimeout(done, 1000));
    }
    rec.stop();
    await stopped;
    const bytes = await new Blob(chunks).arrayBuffer();
    const buf = await new Promise((done, fail) => a.decodeAudioData(bytes, done, fail));
    await hatch(buf.getChannelData(0), buf.sampleRate);
  } catch (err) {
    $('msg').textContent = err.name === 'NotAllowedError' ? 'Echolings needs the microphone to catch sounds.' : "That didn't work. Try again.";
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    btn.disabled = false;
    btn.textContent = 'Catch a sound';
  }
}

async function share() {
  const url = `${location.origin}${location.pathname}#e=${current.v.join('.')}`;
  const c = Echo.creature(current.v);
  try {
    if (navigator.share) await navigator.share({ title: 'Echolings', text: `I caught a ${c.rarity} ${c.name}!`, url });
    else { await navigator.clipboard.writeText(url); $('msg').textContent = 'Link copied.'; }
  } catch (err) {
    if (err.name !== 'AbortError') $('msg').textContent = url;
  }
}

function visitor() {
  const m = location.hash.match(/^#e=(\d{1,2}(\.\d{1,2}){6})$/);
  if (!m) return;
  show({ visitor: true, v: m[1].split('.').map(Number) });
  $('msg').textContent = 'A visitor! Keep it, or go catch your own.';
}

$('rec').onclick = record;
$('cry').onclick = cry;
$('orig').onclick = original;
$('share').onclick = share;
$('keep').onclick = () => {
  const entry = { id: `${Date.now()}-friend`, v: current.v };
  list.unshift(entry);
  save(); grid(); show(entry);
  history.replaceState(null, '', location.pathname);
  $('msg').textContent = 'Added to your collection.';
};
$('free').onclick = async () => {
  if (!confirm('Release this echoling for good?')) return;
  list = list.filter((e) => e.id !== current.id);
  await db('readwrite', (s) => s.delete(current.id)).catch(() => {});
  save(); grid();
  $('card').hidden = true;
  current = null;
  $('pet').getContext('2d').clearRect(0, 0, 640, 640);
};

addEventListener('hashchange', visitor);
grid();
if (list.length) show(list[0]);
visitor();
(function loop(t) {
  if (current) draw($('pet'), Echo.creature(current.v), t || 0);
  requestAnimationFrame(loop);
})();
