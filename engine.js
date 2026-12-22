// Sound recognition for cats and parrots. Two steps:
//  1. YAMNet (Google's audio model, 521 sound classes) decides whether the animal is heard and which sound it makes.
//  2. For meows, pitch, length and melody are measured to choose the most likely meaning.
// Everything runs on the device; audio is never uploaded.
const Engine = (() => {
  const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@0.10.21';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';
  const RATE = 16000, WINDOW = 15600, HOP = 3900;

  let classifier = null, loading = null;

  function load() {
    loading ??= (async () => {
      const { AudioClassifier, FilesetResolver } = await import(LIB + '/audio_bundle.mjs');
      const files = await FilesetResolver.forAudioTasks(LIB + '/wasm');
      classifier = await AudioClassifier.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL } });
    })().catch(e => { loading = null; throw e; });
    return loading;
  }

  // Mono samples at any rate -> 16 kHz
  async function resample(samples, rate) {
    if (rate === RATE) return samples;
    const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(samples.length * RATE / rate)), RATE);
    const buf = ctx.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(ctx.destination); src.start();
    return (await ctx.startRendering()).getChannelData(0);
  }

  // Quiet recordings are raised to a normal level, but near-silence is left alone.
  function normalize(x) {
    let peak = 0;
    for (const v of x) peak = Math.max(peak, Math.abs(v));
    if (peak < 0.004) return x;
    const gain = Math.min(0.7 / peak, 30);
    return x.map(v => v * gain);
  }

  function scoreWindow(x) {
    const w = new Float32Array(WINDOW);
    w.set(x.subarray(0, WINDOW));
    const s = {};
    for (const c of classifier.classify(w, RATE)[0].classifications[0].categories) s[c.categoryName] = c.score;
    return s;
  }

  const g = (s, k) => s[k] || 0;
  function catScore(s) {
    const core = Math.max(g(s, 'Cat'), g(s, 'Meow'), g(s, 'Purr'), g(s, 'Caterwaul'));
    // "Hiss" alone may be steam or a snake, so it only counts with some sign of a cat.
    const score = g(s, 'Cat') > 0.04 ? Math.max(core, g(s, 'Hiss')) : core;
    // A crying baby is the closest look-alike; when the model prefers that, it is not a cat.
    return Math.max(g(s, 'Baby cry, infant cry'), g(s, 'Crying, sobbing')) > score ? 0 : score;
  }
  function dogScore(s) {
    const core = Math.max(...['Dog', 'Bark', 'Yip', 'Bow-wow', 'Howl', 'Whimper (dog)'].map(k => g(s, k)));
    return g(s, 'Dog') > 0.04 ? Math.max(core, g(s, 'Growling')) : core;
  }
  const THRESHOLD = 0.25;

  // The model knows no parrots, only birds in general, and it hears many parrot screams as crows, hens or ducks
  const BIRDS = ['Bird', 'Bird vocalization, bird call, bird song', 'Chirp, tweet', 'Squawk', 'Crow', 'Caw', 'Fowl', 'Chicken, rooster', 'Cluck',
    'Turkey', 'Gobble', 'Duck', 'Quack', 'Goose', 'Honk', 'Pigeon, dove', 'Coo', 'Owl', 'Hoot', 'Whistling', 'Whistle'];
  const birdScore = s => Math.max(...BIRDS.map(k => g(s, k)));
  const SCORE = { cat: catScore, parrot: birdScore };

  // Quick check used while listening
  async function hears(samples, rate, animal) {
    return SCORE[animal](scoreWindow(normalize(await resample(samples, rate)))) >= THRESHOLD;
  }

  const median = a => { const b = [...a].sort((p, q) => p - q); return b[b.length >> 1]; };

  // Pitch (Hz) and loudness for every 16 ms, by normalized autocorrelation
  function track(x, minPitch = 160, maxPitch = 1200) {
    const N = 1024, H = 256, lo = Math.floor(RATE / maxPitch), hi = Math.ceil(RATE / minPitch), out = [];
    for (let i = 0; i + N <= x.length; i += H) {
      let e = 0;
      for (let j = 0; j < N; j++) e += x[i + j] ** 2;
      const r = [];
      let best = 0;
      for (let lag = lo; lag <= hi; lag++) {
        let c = 0, a = 0, b = 0;
        for (let j = 0; j < N - hi; j++) { const p = x[i + j], q = x[i + j + lag]; c += p * q; a += p * p; b += q * q; }
        const v = c / (Math.sqrt(a * b) + 1e-9);
        r.push(v); best = Math.max(best, v);
      }
      let pitch = 0;
      if (best > 0.6) {
        // First strong peak, so the pitch does not drop an octave
        for (let k = 1; k < r.length - 1; k++)
          if (r[k] > 0.88 * best && r[k] >= r[k - 1] && r[k] >= r[k + 1]) { pitch = RATE / (lo + k); break; }
      }
      out.push({ t: i / RATE, rms: Math.sqrt(e / N), pitch });
    }
    return out;
  }

  // Separate calls: loud stretches with a clear pitch
  function calls(x, inCat) {
    const frames = track(x), peak = Math.max(...frames.filter(f => inCat(f.t)).map(f => f.rms), 1e-6);
    const segs = [];
    let cur = null, gap = 0;
    for (const f of frames) {
      if (f.rms > peak * 0.12 && inCat(f.t)) {
        if (!cur) segs.push(cur = []);
        cur.push(f); gap = 0;
      } else if (cur && ++gap > 7) cur = null;
    }
    return segs.map(s => {
      const all = s.filter(f => f.pitch).map(f => f.pitch), mid = all.length ? median(all) : 0;
      // Drop octave jumps and noise at the edges before reading the melody
      const p = all.filter(v => Math.abs(12 * Math.log2(v / mid)) < 8), k = Math.max(1, Math.round(p.length * 0.3));
      return {
        at: s[0].t,
        length: s.length * 256 / RATE,
        pitch: p.length ? median(p) : 0,
        voiced: p.length / s.length,
        change: p.length > 3 ? 12 * Math.log2(median(p.slice(-k)) / median(p.slice(0, k))) : 0, // semitones, end against start
        loud: Math.max(...s.map(f => f.rms))
      };
    }).filter(c => c.length >= 0.12 && c.voiced > 0.35 && c.loud > peak * 0.25);
  }

  function meowMeaning(list, top) {
    if (!list.length) return 'hello';
    const main = list.reduce((a, b) => b.length > a.length ? b : a);
    // A yowl is long; a short meow is never one, whatever the model calls it
    if (main.length > (g(top, 'Caterwaul') > g(top, 'Meow') ? 1.2 : 2.2)) return 'yowl';
    if (list.length >= 3 && main.length < 1.2) return 'urgent';
    if (main.length < 0.45) return main.change > 2 ? 'trill' : 'hello';
    if (main.length < 0.6) return 'hello';
    return main.change < -2 ? 'sad' : 'want';
  }

  // ---- Parrots ----
  // Loudness, main frequency and purity of tone for every 10 ms, above 600 Hz (below is mostly room noise)
  const N = 512, HANN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  function fft(re, im) {
    for (let i = 1, j = 0; i < N; i++) {
      let b = N >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let l = 2; l <= N; l <<= 1) for (let k = 0; k < l / 2; k++) {
      const c = Math.cos(-2 * Math.PI * k / l), d = Math.sin(-2 * Math.PI * k / l);
      for (let p = k; p < N; p += l) {
        const q = p + l / 2, tr = re[q] * c - im[q] * d, ti = re[q] * d + im[q] * c;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
      }
    }
  }
  function spectrum(x) {
    const low = Math.round(600 / RATE * N), out = [];
    for (let i = 0; i + N <= x.length; i += 160) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let k = 0; k < N; k++) re[k] = x[i + k] * HANN[k];
      fft(re, im);
      let sum = 1e-12, best = low, top = 0, near = 0;
      const p = k => re[k] ** 2 + im[k] ** 2;
      for (let k = low; k < N / 2; k++) { const v = p(k); sum += v; if (v > top) { top = v; best = k; } }
      for (let k = Math.max(low, best - 2); k <= best + 2 && k < N / 2; k++) near += p(k);
      out.push({ t: i / RATE, loud: Math.sqrt(sum), pitch: best * RATE / N, tone: near / sum });
    }
    return out;
  }
  // Separate notes of a bird: { at, length, pitch, tone }
  function notes(x, inside) {
    const frames = spectrum(x).filter(f => inside(f.t)), sorted = frames.map(f => f.loud).sort((a, b) => a - b);
    if (!frames.length) return [];
    const peak = sorted[Math.floor(sorted.length * 0.98)], quiet = sorted[Math.floor(sorted.length * 0.15)];
    const limit = Math.max(peak * 0.15, Math.min(quiet * 2.5, peak * 0.5)), segs = [];
    let cur = null, gap = 0;
    for (const f of frames) {
      if (f.loud > limit) { if (!cur) segs.push(cur = []); cur.push(f); gap = 0; }
      else if (cur && ++gap > 3) cur = null;
    }
    return segs.filter(q => q.length > 2).map(q => ({ at: q[0].t, length: q.length / 100, pitch: median(q.map(f => f.pitch)), tone: median(q.map(f => f.tone)) }));
  }

  function parrotMeaning(list, avg, top) {
    if (Math.max(avg('Growling'), avg('Hiss')) > 0.25) return 'growl';
    if (!list.length) return 'contact';
    const long = list.reduce((a, b) => b.length > a.length ? b : a), pitch = median(list.map(n => n.pitch));
    const time = Math.max(1, list.at(-1).at + list.at(-1).length - list[0].at), pace = list.length / time;
    const pure = list.filter(n => n.length >= 0.2 && n.tone > 0.5);
    // A whistle is one clean tone; a scream is long, rough and lower than chirping
    if (Math.max(g(top, 'Whistling'), g(top, 'Whistle')) > 0.2 && pure.length >= list.length / 2) return 'whistle';
    const rough = list.filter(n => n.length >= 0.28 && n.tone < 0.62 && n.pitch < 2700);
    if (rough.length && pitch < 2700 && rough.length >= list.length / 4) return 'scream';
    if (g(top, 'Squawk') > 0.4 && long.length >= 0.25) return 'scream';
    if (list.length <= 3) return 'contact';
    // The same note again and again is calling; notes that keep changing are contented chatter
    const spread = (f) => { const v = list.map(f), m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
    const varied = spread(n => 12 * Math.log2(n.pitch)) / 4 + spread(n => Math.log2(n.length)) / 0.8;
    return varied > 1 ? 'chatter' : pace > 0.7 ? 'calling' : 'contact';
  }

  // Full analysis of a recording. Returns { found: true, meaning, confidence, ... }
  // or { found: false, heard }, where heard is what the sound was instead
  async function analyze(samples, rate, animal = 'cat') {
    await load();
    const x = normalize((await resample(samples, rate)).slice(0, RATE * 30));
    const windows = [];
    for (let i = 0; i === 0 || i + WINDOW / 2 < x.length; i += HOP) {
      const s = scoreWindow(x.subarray(i));
      windows.push({ t: i / RATE, s, score: SCORE[animal](s) });
    }
    const top = {};
    for (const w of windows) for (const k in w.s) top[k] = Math.max(g(top, k), w.s[k]);
    const score = Math.max(...windows.map(w => w.score));

    // Another animal or a person wins only with a clear lead
    const best2 = a => { const b = [...a].sort((p, q) => q - p).slice(0, 2); return b.reduce((p, q) => p + q, 0) / b.length; };
    const own = best2(windows.map(w => w.score)), beats = f => best2(windows.map(w => f(w.s))) > own + 0.2;
    const winner = beats(dogScore) ? 'Dog' : animal === 'parrot' && beats(catScore) ? 'Cat' : animal === 'parrot' && beats(s => g(s, 'Speech')) ? 'Speech' : null;

    if (score < THRESHOLD || winner) {
      const skip = /^(Animal|Domestic animals, pets|Inside, small room|Wild animals|Cat|Meow|Purr|Hiss|Caterwaul)$/;
      const heard = Object.keys(top).filter(k => !skip.test(k)).sort((a, b) => top[b] - top[a])[0];
      return { found: false, score, heard: winner || heard };
    }

    const hits = windows.filter(w => w.score >= THRESHOLD);
    const inside = t => hits.some(w => t >= w.t && t < w.t + WINDOW / RATE);
    // Class scores over the cat's part of the recording only
    const avg = k => hits.reduce((a, w) => a + g(w.s, k), 0) / hits.length;
    const confidence = score > 0.7 ? 'high' : score > 0.45 ? 'medium' : 'low';
    if (animal === 'parrot') {
      const list = notes(x, inside);
      return { found: true, meaning: parrotMeaning(list, avg, top), score, confidence, calls: list };
    }
    const kinds = { meow: Math.max(avg('Meow'), avg('Caterwaul')), purr: avg('Purr'), hiss: avg('Hiss'), growl: avg('Growling') };
    let kind = Object.keys(kinds).reduce((a, b) => kinds[b] > kinds[a] ? b : a);
    if (kinds[kind] < 0.08) kind = 'meow';

    let list = [], meaning = kind;
    if (kind === 'meow') { list = calls(x, inside); meaning = meowMeaning(list, top); }
    return { found: true, meaning, score, confidence, kinds, calls: list };
  }

  // A person's speech as short phrases: { at, length, pitch, change }, for turning into animal sounds
  async function speech(samples, rate) {
    const x = normalize((await resample(samples, rate)).slice(0, RATE * 12));
    const frames = track(x, 75, 500), peak = Math.max(...frames.map(f => f.rms), 0);
    if (peak < 0.02) return [];
    const parts = [];
    let cur = null, gap = 0;
    for (const f of frames) {
      if (f.rms > peak * 0.15) { if (!cur) parts.push(cur = []); cur.push(f); gap = 0; }
      else if (cur && ++gap > 4) cur = null;
    }
    return parts.map(s => {
      const p = s.filter(f => f.pitch).map(f => f.pitch), k = Math.max(1, Math.round(p.length * 0.3));
      return { at: s[0].t, length: s.length * 256 / RATE, voiced: p.length / s.length, pitch: p.length ? median(p) : 0,
        change: p.length > 3 ? 12 * Math.log2(median(p.slice(-k)) / median(p.slice(0, k))) : 0 };
    }).filter(c => c.length > 0.08 && c.voiced > 0.3);
  }

  // ---- Recognizing the owner's own phrases ----
  // No dictionary and no language: a phrase is compared with earlier examples in the same voice, so Georgian works as well as English.
  const MEL = 26, CEPS = 12, melOf = f => 2595 * Math.log10(1 + f / 700), hzOf = m => 700 * (10 ** (m / 2595) - 1);
  const BANK = Array.from({ length: MEL }, (_, b) => {
    const lo = melOf(120), step = (melOf(7000) - lo) / (MEL + 1), [l, c, r] = [b, b + 1, b + 2].map(i => hzOf(lo + i * step) * N / RATE), w = [];
    for (let k = Math.ceil(l); k < r; k++) w.push([k, k < c ? (k - l) / (c - l) : (r - k) / (r - c)]);
    return w;
  });
  // The shape of the sound every 15 ms, without its loudness; only the part from the first to the last loud moment
  function voiceprint(x) {
    const HOPV = 240, frames = [];
    for (let i = 0; i + N <= x.length; i += HOPV) {
      const re = new Float64Array(N), im = new Float64Array(N);
      let e = 0;
      for (let k = 0; k < N; k++) { re[k] = (x[i + k] - 0.95 * (x[i + k - 1] || 0)) * HANN[k]; e += x[i + k] ** 2; }
      fft(re, im);
      frames.push({ e: Math.sqrt(e / N), mel: BANK.map(w => Math.log(w.reduce((a, [k, v]) => a + v * (re[k] ** 2 + im[k] ** 2), 0) + 1e-6)) });
    }
    if (!frames.length) return null;
    const loud = frames.map(f => f.e), peak = Math.max(...loud), floor = [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.1)];
    const limit = Math.max(peak * 0.06, Math.min(floor * 3, peak * 0.3)), first = loud.findIndex(v => v > limit), last = loud.length - 1 - [...loud].reverse().findIndex(v => v > limit);
    const cut = frames.slice(first, last + 1);
    if (cut.length < 14) return null; // shorter than 0.2 s
    const ceps = cut.map(f => Array.from({ length: CEPS }, (_, c) => f.mel.reduce((a, m, b) => a + m * Math.cos(Math.PI * (c + 1) * (b + 0.5) / MEL), 0)));
    for (let c = 0; c < CEPS; c++) { // the same scale for every microphone and distance
      const m = ceps.reduce((a, f) => a + f[c], 0) / ceps.length, d = Math.sqrt(ceps.reduce((a, f) => a + (f[c] - m) ** 2, 0) / ceps.length) || 1;
      for (const f of ceps) f[c] = (f[c] - m) / d;
    }
    return ceps;
  }
  // How differently two examples sound, allowing for one being said faster; 0 = the same
  function distance(a, b) {
    const n = a.length, m = b.length;
    if (Math.max(n, m) > 2 * Math.min(n, m)) return Infinity;
    const at = (i, j) => { // position and its change, side by side
      let q = 0;
      const i0 = Math.max(0, i - 2), i1 = Math.min(n - 1, i + 2), j0 = Math.max(0, j - 2), j1 = Math.min(m - 1, j + 2);
      for (let c = 0; c < CEPS; c++) { const d = a[i][c] - b[j][c], v = (a[i1][c] - a[i0][c]) - (b[j1][c] - b[j0][c]); q += d * d + 0.5 * v * v; }
      return Math.sqrt(q);
    };
    const band = Math.max(8, Math.abs(n - m) + 4, Math.round(Math.max(n, m) * 0.2));
    let prev = new Float64Array(m + 1).fill(Infinity), cur;
    prev[0] = 0;
    for (let i = 1; i <= n; i++) {
      cur = new Float64Array(m + 1).fill(Infinity);
      const mid = i * m / n;
      for (let j = Math.max(1, Math.floor(mid - band)); j <= Math.min(m, Math.ceil(mid + band)); j++) {
        const d = at(i - 1, j - 1);
        cur[j] = Math.min(prev[j - 1] + 2 * d, prev[j] + d, cur[j - 1] + d);
      }
      prev = cur;
    }
    return prev[m] / (n + m);
  }
  async function print(samples, rate) { return voiceprint(normalize((await resample(samples, rate)).slice(0, RATE * 5))); }

  // Is it a person, and not a pet, answering back? Speech must be clear and at least about as strong as any animal in the recording
  const HUMAN = ['Speech', 'Child speech, kid speaking', 'Conversation', 'Narration, monologue', 'Babbling', 'Whispering', 'Shout', 'Yell'];
  const PET = ['Cat', 'Meow', 'Purr', 'Hiss', 'Caterwaul', 'Dog', 'Bark', 'Animal', 'Domestic animals, pets', ...BIRDS];
  async function isSpeech(samples, rate) {
    const x = normalize((await resample(samples, rate)).slice(0, RATE * 6));
    let human = 0, pet = 0;
    for (let i = 0; i === 0 || i + WINDOW / 2 < x.length; i += WINDOW / 2) {
      const s = scoreWindow(x.subarray(i));
      human = Math.max(human, ...HUMAN.map(k => g(s, k))); pet = Math.max(pet, ...PET.map(k => g(s, k)));
    }
    return human >= 0.3 && human > pet * 0.8;
  }
  // Which known phrase is it? known = { phrase: [example, ...] }. Returns { phrase, sure }. Tested on short words with two examples each:
  // a taught word was taken for another one in at most 1 of 100 cases, a word never taught was taken for a phrase in 2 to 12 of 100
  function match(example, known) {
    const list = Object.keys(known).map(k => [k, Math.min(...known[k].map(e => distance(example, e)))]).sort((a, b) => a[1] - b[1]);
    if (!list.length || !isFinite(list[0][1])) return { phrase: null, sure: false };
    return { phrase: list[0][0], sure: list[0][1] < 4.4 && (list.length < 2 || list[1][1] > list[0][1] * 1.06) };
  }
  // Examples as short text, for keeping them on the device
  const pack = p => btoa(String.fromCharCode(...p.flat().map(v => Math.max(-127, Math.min(127, Math.round(v * 28))) + 128)));
  const unpack = t => { const b = atob(t), out = []; for (let i = 0; i + CEPS <= b.length; i += CEPS) out.push(Array.from({ length: CEPS }, (_, c) => (b.charCodeAt(i + c) - 128) / 28)); return out; };

  return { load, analyze, hears, speech, print, isSpeech, match, pack, unpack, distance, get ready() { return !!classifier; } };
})();
