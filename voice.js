// Real recordings for "Talk to it". They are free recordings from Wikimedia Commons, loaded once and then kept
// on the device. from/to = the part used, in seconds; rate = playing speed (also raises or lowers the pitch).
const CatVoice = (() => {
  const RATE = 44100, BASE = 'https://upload.wikimedia.org/wikipedia/commons/transcoded/';
  const FILES = {
    trill: { path: '5/59/', name: 'Gurren einer Katze.ogg', by: 'Mattes', license: 'Public domain' },
    attention: { path: '5/53/', name: 'Felis silvestris catus meows.ogg', by: 'Tobias Puderer', license: 'CC BY-SA 3.0' },
    silas: { path: '6/62/', name: 'Meow.ogg', by: 'Dan Crosby', license: 'CC BY-SA 3.0' },
    siamese: { path: '8/81/', name: 'Meow of a Siamese cat - freemaster2.wav', by: 'freemaster2', license: 'CC0' },
    female: { path: '1/1c/', name: 'Maullido de gata hembra.ogg', by: 'George Miquilena', license: 'CC0' },
    impatient: { path: 'c/c0/', name: 'GettingOutImpatient.ogg', by: 'Heismark', license: 'Public domain' },
    hungry: { path: '0/08/', name: 'Weibliche Britisch Kurzhaar will Futter C1277 MIAUEN.wav', by: 'PantheraLeo1359531', license: 'CC BY 4.0' },
    purr: { path: 'e/ed/', name: 'Jupey purring.wav', by: 'Pangea1962', license: 'CC BY-SA 4.0' },
    sparrow: { path: 'a/aa/', name: 'Joseph Sardin - Passer domesticus tschilp call.oga', by: 'Joseph Sardin', license: 'CC0' },
    mouse: { path: 'e/e6/', name: 'Unusual-Repertoire-of-Vocalizations-in-the-BTBR-T+tfJ-Mouse-Model-of-Autism-pone.0003067.s010.ogg', by: 'Scattoni, Gandhy, Ricceri, Crawley', license: 'CC BY 2.5' },
    toy: { path: 'a/a4/', name: 'Rubber Duck Squeaker.ogg', by: 'Dragonhawk12', license: 'CC BY-SA 4.0' },
    eating: { path: '6/62/', name: 'Cat eating noisily.ogg', by: 'admin_phpbb', license: 'Public domain' }
  };
  // word = how the sound is written on screen; low = frequencies below this (Hz) are only room noise
  const CLIPS = {
    trill: { file: 'trill', from: 22.38, to: 23.02, word: 'trill', low: 150 },
    chirrup: { file: 'trill', from: 19.54, to: 19.94, word: 'trill', low: 150 },
    call1: { file: 'attention', from: 0.44, to: 1.42, word: 'meow', low: 200 },
    call2: { file: 'attention', from: 7.1, to: 8.05, word: 'meow', low: 200 },
    call3: { file: 'attention', from: 9.67, to: 10.4, word: 'meow', low: 200 },
    silas: { file: 'silas', from: 0, to: 0.8, word: 'meow', low: 200 },
    siamese: { file: 'siamese', from: 0.22, to: 1.12, word: 'meow', low: 200 },
    female: { file: 'female', from: 0, to: 1.12, word: 'meow', low: 200 },
    impatient: { file: 'impatient', from: 4.6, to: 5.4, word: 'meow', low: 200 },
    hungry: { file: 'hungry', from: 11.4, to: 12.45, word: 'meow', low: 200 },
    purr: { file: 'purr', from: 3, to: 9, word: 'purr', low: 30 },
    bird: { file: 'sparrow', from: 0.05, to: 2.85, word: 'bird', low: 800 },
    mouse: { file: 'mouse', from: 0.12, to: 1.28, word: 'mouse', low: 800 },
    kitten: { file: 'female', from: 0, to: 1.12, word: 'kitten', low: 200 },
    toy: { file: 'toy', from: 0.62, to: 1.2, word: 'toy', low: 200 },
    eating: { file: 'eating', from: 3, to: 7.5, word: 'eating', low: 150 },
    psps: { word: 'psps' } // made here: just short puffs of air
  };
  const s = (clip, gap = 0, rate = 1) => ({ clip, gap, rate });
  const PHRASES = {
    hello: [s('trill')],
    come: [s('chirrup'), s('call1', 0.25)],
    love: [s('chirrup'), s('purr', 0.2)],
    food: [s('hungry'), s('call2', 0.4)]
  };
  const LURES = {
    psps: [s('psps')],
    bird: [s('bird')],
    mouse: [s('mouse', 0, 2.2), s('mouse', 0.35, 2.5), s('mouse', 0.15, 2.4), s('mouse', 0.6, 2.2)],
    kitten: [s('kitten', 0, 1.55), s('kitten', 0.5, 1.6)],
    toy: [s('toy'), s('toy', 0.12, 1.08), s('toy', 0.45, 1.03)],
    eating: [s('eating')]
  };

  const enc = n => encodeURIComponent(n.replace(/ /g, '_'));
  const page = f => 'https://commons.wikimedia.org/wiki/File:' + enc(f.name);
  const CREDITS = Object.values(FILES).map(f => ({ name: f.name.replace(/\.\w+$/, '').slice(0, 60), by: f.by, license: f.license, page: page(f) }));

  // ---- Loading ----
  const files = {}, clips = {};
  function loadFile(id) {
    files[id] ??= (async () => {
      const f = FILES[id], n = enc(f.name), res = await fetch(`${BASE}${f.path}${n}/${n}.mp3`);
      if (!res.ok) throw new Error('Sound not available: ' + res.status);
      return new OfflineAudioContext(1, 1, RATE).decodeAudioData(await res.arrayBuffer());
    })().catch(e => { delete files[id]; throw e; });
    return files[id];
  }

  // Cuts the clip out, removes rumble, softens the edges and brings all clips to a similar loudness
  function loadClip(id) {
    clips[id] ??= (async () => {
      const c = CLIPS[id];
      if (!c.file) return finish(puffs(), 0.12);
      const buf = await loadFile(c.file), length = Math.min(c.to, buf.duration) - c.from;
      const ctx = new OfflineAudioContext(1, Math.ceil(length * RATE), RATE), src = ctx.createBufferSource();
      const one = ctx.createBiquadFilter(), two = ctx.createBiquadFilter();
      src.buffer = buf;
      one.type = two.type = 'highpass'; one.frequency.value = two.frequency.value = c.low;
      src.connect(one).connect(two).connect(ctx.destination);
      src.start(0, c.from, length);
      return finish((await ctx.startRendering()).getChannelData(0).slice(), c.word === 'purr' ? 0.12 : 0.16);
    })().catch(e => { delete clips[id]; throw e; });
    return clips[id];
  }
  function finish(x, loudness) {
    let peak = 0, sum = 0;
    const edge = Math.min(RATE * 0.03, x.length / 4);
    for (let i = 0; i < x.length; i++) x[i] *= Math.min(1, i / edge * 3, (x.length - i) / edge / 2);
    for (const v of x) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    // Crackly sounds have sharp peaks, so peaks are rounded off a little instead of keeping everything quiet
    const gain = Math.min(1.3 / (peak || 1), loudness / (Math.sqrt(sum / x.length) || 1));
    return x.map(v => { const y = v * gain, a = Math.abs(y); return a < 0.5 ? y : Math.sign(y) * (0.5 + 0.38 * Math.tanh((a - 0.5) / 0.38)); });
  }
  // "Ps-ps-ps": a small pop, then hissing air between 4 and 11 kHz
  function puffs() {
    const out = new Float32Array(Math.round(RATE * 1.5));
    for (let k = 0; k < 5; k++) {
      const at = Math.round(RATE * (0.02 + k * 0.27 + Math.random() * 0.02)), n = Math.round(RATE * (0.15 + Math.random() * 0.03));
      let a = 0, b = 0, p = 0, q = 0;
      for (let i = 0; i < n; i++) {
        const t = i / RATE, w = Math.random() * 2 - 1;
        a += (w - a) * 0.75; b += (a - b) * 0.42; // air: the "s"
        p += (w - p) * 0.2; q += (p - q) * 0.2;   // lips: the "p"
        const pop = t < 0.015 ? q * 1.6 * (1 - t / 0.015) : 0;
        const air = (a - b) * Math.min(1, Math.max(0, t - 0.01) / 0.03) * Math.min(1, (n - i) / (RATE * 0.07));
        out[at + i] = pop + air;
      }
    }
    return out;
  }

  // Notes -> samples. Tiny random changes keep repeated sounds from being identical, so cats lose interest more slowly.
  async function make(notes) {
    const parts = [];
    for (const n of notes) {
      const x = await loadClip(n.clip), rate = n.rate * (0.98 + Math.random() * 0.04), out = new Float32Array(Math.floor((x.length - 1) / rate));
      for (let i = 0; i < out.length; i++) { const p = i * rate, k = Math.floor(p); out[i] = x[k] + (x[k + 1] - x[k]) * (p - k); }
      parts.push([Math.round(n.gap * RATE), out]);
    }
    const all = new Float32Array(parts.reduce((a, [g, x]) => a + g + x.length, Math.round(RATE * 0.1)));
    let at = 0;
    for (const [g, x] of parts) { all.set(x, at + g); at += g + x.length; }
    return all;
  }

  // Each part of the person's speech becomes the real meow whose length fits best, moved a little towards their melody
  const MEOWS = ['call1', 'call2', 'call3', 'silas', 'siamese', 'female', 'impatient', 'hungry'];
  function fromSpeech(parts) {
    const known = parts.filter(p => p.pitch).map(p => p.pitch).sort((a, b) => a - b), mid = known[known.length >> 1] || 180;
    const notes = [];
    let end = null, last = '';
    for (const p of parts) {
      const up = 12 * Math.log2((p.pitch || mid) / mid), rate = Math.max(0.88, Math.min(1.15, 2 ** (up / 24)));
      const fits = MEOWS.filter(m => m !== last).sort((a, b) => Math.abs(CLIPS[a].to - CLIPS[a].from - p.length) - Math.abs(CLIPS[b].to - CLIPS[b].from - p.length));
      const clip = p.length < 0.28 ? 'chirrup' : fits[Math.floor(Math.random() * 3)];
      notes.push(s(clip, end === null ? 0 : Math.min(0.6, Math.max(0.08, p.at - end)), rate));
      end = p.at + p.length; last = clip;
    }
    return notes.slice(0, 8);
  }

  const words = notes => notes.map(n => CLIPS[n.clip].word);
  async function preload() { for (const id of Object.keys(CLIPS)) await loadClip(id); }
  return { RATE, PHRASES, LURES, CREDITS, make, fromSpeech, words, preload };
})();
