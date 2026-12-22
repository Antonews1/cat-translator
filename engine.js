// Sound recognition. Two steps:
//  1. YAMNet (Google's audio model, 521 sound classes) decides whether a cat is heard and which sound it makes.
//  2. For meows, pitch, length and melody are measured to choose the most likely meaning.
// Everything runs on the device; audio is never uploaded.
const CatEngine = (() => {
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

  // Quick check used while listening
  async function hearsCat(samples, rate) {
    return catScore(scoreWindow(normalize(await resample(samples, rate)))) >= THRESHOLD;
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

  // Full analysis of a recording. Returns { found: true, meaning, confidence, ... }
  // or { found: false, heard }, where heard is what the sound was instead
  async function analyze(samples, rate) {
    await load();
    const x = normalize((await resample(samples, rate)).slice(0, RATE * 30));
    const windows = [];
    for (let i = 0; i === 0 || i + WINDOW / 2 < x.length; i += HOP) {
      const s = scoreWindow(x.subarray(i));
      windows.push({ t: i / RATE, s, score: catScore(s) });
    }
    const top = {};
    for (const w of windows) for (const k in w.s) top[k] = Math.max(g(top, k), w.s[k]);
    const score = Math.max(...windows.map(w => w.score));

    // A dog wins only with a clear lead
    const best2 = a => { const b = [...a].sort((p, q) => q - p).slice(0, 2); return b.reduce((p, q) => p + q, 0) / b.length; };
    const dog = best2(windows.map(w => dogScore(w.s))) > best2(windows.map(w => w.score)) + 0.2;

    if (score < THRESHOLD || dog) {
      const skip = /^(Animal|Domestic animals, pets|Inside, small room|Cat|Meow|Purr|Hiss|Caterwaul)$/;
      const heard = Object.keys(top).filter(k => !skip.test(k)).sort((a, b) => top[b] - top[a])[0];
      return { found: false, score, heard: dog ? 'Dog' : heard };
    }

    const hits = windows.filter(w => w.score >= THRESHOLD);
    const inside = t => hits.some(w => t >= w.t && t < w.t + WINDOW / RATE);
    // Class scores over the cat's part of the recording only
    const avg = k => hits.reduce((a, w) => a + g(w.s, k), 0) / hits.length;
    const kinds = { meow: Math.max(avg('Meow'), avg('Caterwaul')), purr: avg('Purr'), hiss: avg('Hiss'), growl: avg('Growling') };
    let kind = Object.keys(kinds).reduce((a, b) => kinds[b] > kinds[a] ? b : a);
    if (kinds[kind] < 0.08) kind = 'meow';

    let list = [], meaning = kind;
    if (kind === 'meow') { list = calls(x, inside); meaning = meowMeaning(list, top); }
    return { found: true, meaning, score, confidence: score > 0.7 ? 'high' : score > 0.45 ? 'medium' : 'low', kinds, calls: list };
  }

  // A person's speech as short phrases: { at, length, pitch, change }, for turning into meows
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

  return { load, analyze, hearsCat, speech, get ready() { return !!classifier; } };
})();
