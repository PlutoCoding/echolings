// node tools/make-and-test.js  -> writes icon.png and checks the sound analysis on synthetic sounds.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');
const Echo = require('../core.js');

const S = 512, raw = Buffer.alloc(S * (S * 3 + 1));
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const d = (cx, cy) => Math.hypot(x - cx, y - cy);
    let c = [18, 15, 43];
    if (d(256, 280) < 160) c = [143, 123, 255];
    if (d(200, 250) < 42 || d(312, 250) < 42) c = [255, 255, 255];
    if (d(200, 254) < 20 || d(312, 254) < 20 || d(256, 340) < 24) c = [23, 18, 48];
    raw.set(c, y * (S * 3 + 1) + 1 + x * 3);
  }
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([len, body, crc]);
};
const head = Buffer.alloc(13);
head.writeUInt32BE(S, 0); head.writeUInt32BE(S, 4); head.set([8, 2, 0, 0, 0], 8);
fs.writeFileSync(path.join(__dirname, '..', 'icon.png'), Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]));

const rate = 48000, r = Echo.rng(7);
const make = (fn) => Float32Array.from({ length: rate * 2 }, (_, i) => fn(i / rate));
const sine = (hz) => make((t) => 0.3 * Math.sin(2 * Math.PI * hz * t));
const sounds = {
  whistle: [sine(1500), 'Chime'],
  hum: [sine(220), 'Hum'],
  drone: [sine(80), 'Rumble'],
  hiss: [make(() => (r() - 0.5) * 0.4), 'Hiss'],
  claps: [make((t) => (t % 0.25 < 0.04 ? (r() - 0.5) * 0.8 : 0)), 'Clatter'],
};
for (const [label, [samples, type]] of Object.entries(sounds)) {
  const c = Echo.fromFeatures(Echo.analyze(samples, rate));
  console.log(label.padEnd(8), c.type.padEnd(8), c.name, c.v.join('.'));
  assert.strictEqual(c.type, type, label);
  assert.deepStrictEqual(Echo.creature(c.v), c, 'share link must rebuild the same creature');
}
assert.strictEqual(Echo.analyze(new Float32Array(rate), rate), null, 'silence');
console.log('all passed');
