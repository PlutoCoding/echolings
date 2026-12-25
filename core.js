// Sound analysis and creature generation. No DOM here, so it can be tested in Node.
(function (root) {
  const N = 1024;
  const clamp = (v) => Math.max(0, Math.min(1, v));

  function fftPower(frame) {
    const re = Float64Array.from(frame, (v, i) => v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))));
    const im = new Float64Array(N);
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j |= bit;
      if (i < j) [re[i], re[j]] = [re[j], re[i]];
    }
    for (let len = 2; len <= N; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      for (let i = 0; i < N; i += len) {
        for (let k = 0; k < len / 2; k++) {
          const c = Math.cos(ang * k), s = Math.sin(ang * k), a = i + k, b = a + len / 2;
          const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    return Array.from({ length: N / 2 }, (_, i) => re[i] * re[i] + im[i] * im[i]);
  }

  // Normalised autocorrelation; returns [hz, clarity 0..1].
  function pitchOf(frame, rate) {
    const lo = Math.floor(rate / 2000), hi = Math.min(N - 64, Math.ceil(rate / 60));
    const corr = [];
    let best = 0;
    for (let lag = lo; lag <= hi; lag++) {
      let s = 0, a = 0, b = 0;
      for (let i = 0; i < N - lag; i++) {
        s += frame[i] * frame[i + lag];
        a += frame[i] ** 2;
        b += frame[i + lag] ** 2;
      }
      corr[lag] = s / (Math.sqrt(a * b) || 1);
      if (corr[lag] > best) best = corr[lag];
    }
    // First strong peak, to avoid picking an octave too low.
    for (let lag = lo + 1; lag < hi; lag++) {
      if (corr[lag] > best * 0.9 && corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1]) return [rate / lag, corr[lag]];
    }
    return [0, 0];
  }

  /** Returns null if the recording is basically silent, else features in 0..1 plus the trim range. */
  function analyze(x, rate) {
    const hop = N / 2, frames = [];
    for (let i = 0; i + N <= x.length; i += hop) {
      const f = x.subarray(i, i + N);
      let e = 0;
      for (const v of f) e += v * v;
      frames.push({ at: i, rms: Math.sqrt(e / N), f });
    }
    const peak = Math.max(0, ...frames.map((f) => f.rms));
    if (peak < 0.012) return null;
    const gate = Math.max(0.008, peak * 0.12);
    const on = frames.filter((f) => f.rms > gate);

    // Sample at most 40 loud frames so phones stay quick.
    const step = Math.max(1, Math.floor(on.length / 40));
    let cen = 0, flat = 0, pit = 0, clear = 0, n = 0, pn = 0;
    for (let k = 0; k < on.length; k += step) {
      const p = fftPower(on[k].f);
      let sum = 0, weighted = 0, logs = 0;
      for (let i = 1; i < p.length; i++) {
        sum += p[i]; weighted += p[i] * i; logs += Math.log(p[i] + 1e-12);
      }
      cen += ((weighted / sum) * rate) / N;
      flat += Math.exp(logs / (p.length - 1)) / (sum / (p.length - 1));
      const [hz, c] = pitchOf(on[k].f, rate);
      clear += c;
      if (c > 0.6) { pit += hz; pn++; }
      n++;
    }
    let hits = 0, armed = true;
    for (const f of frames) {
      if (armed && f.rms > peak * 0.35) { hits++; armed = false; }
      else if (f.rms < peak * 0.15) armed = true;
    }
    const logScale = (v, lo, hi) => clamp(Math.log(v / lo) / Math.log(hi / lo));
    return {
      loud: logScale(peak, 0.012, 0.5),
      bright: logScale(cen / n, 150, 6000),
      noise: clamp((flat / n) * 2.5),
      tone: clamp(clear / n),
      pitch: pn ? logScale(pit / pn, 60, 2000) : logScale(cen / n, 60, 6000),
      chaos: clamp((hits - 1) / 7),
      length: clamp((on.length * hop) / rate / 3),
      start: on[0].at,
      end: on[on.length - 1].at + N,
    };
  }

  const KEYS = ['loud', 'bright', 'noise', 'tone', 'pitch', 'chaos', 'length'];
  const TYPES = {
    Chime: { hue: 48, a: ['Ti', 'Li', 'Pi', 'Bel'], b: ['nka', 'ri', 'ling', 'mi'] },
    Hum: { hue: 165, a: ['Mo', 'Vo', 'Noo', 'Wom'], b: ['ona', 'mbo', 'lu', 'mm'] },
    Rumble: { hue: 16, a: ['Gru', 'Bro', 'Thu', 'Dom'], b: ['mble', 'gg', 'dder', 'rok'] },
    Hiss: { hue: 200, a: ['Fsh', 'Shi', 'Zha', 'Wis'], b: ['sha', 'ffle', 'ss', 'pa'] },
    Clatter: { hue: 300, a: ['Kli', 'Tak', 'Rat', 'Chi'], b: ['kket', 'tik', 'ta', 'clop'] },
  };

  function typeOf(f) {
    if (f.chaos >= 0.45) return 'Clatter';
    if (f.noise >= 0.35 && f.tone < 0.75) return f.bright < 0.4 ? 'Rumble' : 'Hiss';
    if (f.pitch < 0.3) return 'Rumble';
    return f.pitch > 0.6 ? 'Chime' : 'Hum';
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** A creature is fully determined by its 7 features, so a link can carry all of it. */
  function creature(values) {
    const v = KEYS.map((_, i) => Math.round(Math.max(0, Math.min(99, Number(values[i]) || 0))));
    const f = Object.fromEntries(KEYS.map((k, i) => [k, v[i] / 99]));
    const seed = hash(v.join(','));
    const r = rng(seed);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const type = typeOf(f), t = TYPES[type];
    const roll = r();
    return {
      v, f, type, seed,
      name: pick(t.a) + pick(t.b),
      rarity: roll > 0.97 ? 'Mythic' : roll > 0.85 ? 'Rare' : roll > 0.55 ? 'Uncommon' : 'Common',
      hue: (t.hue + Math.floor(r() * 50) - 25 + 360) % 360,
      eyes: f.chaos > 0.7 ? 3 : r() < 0.12 ? 1 : 2,
      ears: Math.floor(r() * 4),
      feet: 2 + Math.floor(r() * 3),
      tail: r() < 0.5,
      spots: Math.floor(r() * 6),
    };
  }

  const fromFeatures = (f) => creature(KEYS.map((k) => f[k] * 99));

  root.Echo = { analyze, creature, fromFeatures, rng };
  if (typeof module !== 'undefined') module.exports = root.Echo;
})(typeof window !== 'undefined' ? window : globalThis);
