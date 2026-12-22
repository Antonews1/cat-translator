// Real recordings for "Talk to it". They are free recordings from Wikimedia Commons, loaded once and then kept
// on the device. from/to = the part used, in seconds; rate = playing speed (also raises or lowers the pitch).
const Voice = (() => {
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
    eating: { path: '6/62/', name: 'Cat eating noisily.ogg', by: 'admin_phpbb', license: 'Public domain' },
    budgie: { path: '8/83/', name: 'Budgerigar chirping.ogg', by: 'mary905', license: 'Public domain' },
    flock: { path: '9/98/', name: 'Domesticated budgerigars birdsong 02.ogg.mp3', original: true, by: 'Pyb', license: 'CC BY 4.0' },
    cockatiel: { path: '8/8e/', name: 'Nymphicus hollandicus call.ogg', by: 'ZooFari', license: 'CC BY-SA 3.0' },
    grey: { path: 'c/c3/', name: 'Psittacus erithacus making some noise.ogg', by: 'Amada44', license: 'CC BY 3.0' },
    amazon: { path: '3/36/', name: 'Mealy Amazon (Amazona farinosa) (W AMAZONA FARINOSA R1 C5).ogg', by: 'Beeld en Geluid', license: 'CC BY 4.0' },
    laugh: { path: 'b/b9/', name: 'Lora lacht.ogg', by: '1971markus', license: 'CC BY-SA 3.0 DE' },
    lovebird: { path: '8/83/', name: 'Masked lovebirds.ogg', by: 'ZooFari', license: 'CC BY-SA 3.0' },
    ringneck: { path: 'f/f2/', name: 'Perruche.ogg', by: 'Bubulcus', license: 'CC BY 3.0' },
    whistle: { path: 'a/ab/', name: 'Wolf whistle.ogg', by: 'Makemi', license: 'Public domain' },
    rain: { path: '9/92/', name: 'Rain on leaves (Gravity Sound).wav', by: 'Gravity Sound', license: 'CC BY 4.0' }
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
    psps: { word: 'psps' }, // made here: just short puffs of air
    // Parrots
    budgie: { file: 'budgie', from: 0.5, to: 3.4, word: 'chirp', low: 600 },
    budgie1: { file: 'budgie', from: 0.52, to: 0.9, word: 'chirp', low: 600 },
    budgie2: { file: 'budgie', from: 1.41, to: 1.68, word: 'chirp', low: 600 },
    flock: { file: 'flock', from: 10, to: 16.5, word: 'chatter', low: 600 },
    tiel1: { file: 'cockatiel', from: 1.38, to: 1.75, word: 'tweet', low: 600 },
    tiel2: { file: 'cockatiel', from: 3.46, to: 3.85, word: 'tweet', low: 600 },
    tiel3: { file: 'cockatiel', from: 6.5, to: 6.88, word: 'tweet', low: 600 },
    grey1: { file: 'grey', from: 75.84, to: 76.16, word: 'tweet', low: 600 },
    grey2: { file: 'grey', from: 90.33, to: 90.78, word: 'whistle', low: 600 },
    amazon: { file: 'amazon', from: 1.36, to: 2.95, word: 'squawk', low: 500 },
    laugh: { file: 'laugh', from: 0.05, to: 1.52, word: 'laugh', low: 300 },
    love1: { file: 'lovebird', from: 14.02, to: 15.55, word: 'chirp', low: 800 },
    love2: { file: 'lovebird', from: 32.48, to: 33.3, word: 'chirp', low: 800 },
    ring: { file: 'ringneck', from: 0.1, to: 2.2, word: 'chirp', low: 800 },
    ring1: { file: 'ringneck', from: 0.12, to: 0.42, word: 'chirp', low: 800 },
    wolf: { file: 'whistle', from: 1.05, to: 2.15, word: 'whistle', low: 400 },
    rain: { file: 'rain', from: 7.5, to: 13.5, word: 'rain', low: 100 }
  };
  const s = (clip, gap = 0, rate = 1) => ({ clip, gap, rate });
  const CAT_SAY = {
    hello: [s('trill')],
    come: [s('chirrup'), s('call1', 0.25)],
    love: [s('chirrup'), s('purr', 0.2)],
    food: [s('hungry'), s('call2', 0.4)]
  };
  const CAT_TRY = {
    psps: [s('psps')],
    bird: [s('bird')],
    mouse: [s('mouse', 0, 2.2), s('mouse', 0.35, 2.5), s('mouse', 0.15, 2.4), s('mouse', 0.6, 2.2)],
    kitten: [s('kitten', 0, 1.55), s('kitten', 0.5, 1.6)],
    toy: [s('toy'), s('toy', 0.12, 1.08), s('toy', 0.45, 1.03)],
    eating: [s('eating')]
  };
  const PARROT_SAY = {
    contact: [s('tiel2'), s('grey1', 0.7)],
    come: [s('tiel1'), s('tiel2', 0.25), s('tiel3', 0.25), s('grey2', 0.5)],
    love: [s('love2'), s('budgie2', 0.4), s('love2', 0.3, 0.94)],
    food: [s('budgie1'), s('budgie2', 0.15), s('budgie1', 0.15, 1.06), s('grey1', 0.3)],
    calm: [s('flock')],
    whistle: [s('wolf')],
    laugh: [s('laugh')]
  };
  const PARROT_TRY = {
    budgie: [s('budgie')],
    cockatiel: [s('tiel1'), s('tiel2', 0.9), s('tiel3', 0.8)],
    grey: [s('grey1'), s('grey2', 0.6), s('grey1', 0.7)],
    amazon: [s('amazon')],
    lovebird: [s('love1'), s('love2', 0.4)],
    ringneck: [s('ring')],
    rain: [s('rain')]
  };
  // For each animal: phrases to say, and other sounds worth trying
  const SETS = { cat: { say: CAT_SAY, lure: CAT_TRY }, parrot: { say: PARROT_SAY, lure: PARROT_TRY } };
  const clipsOf = animal => { // every clip an animal needs
    const extra = animal === 'parrot' ? CALLS : MEOWS;
    return [...new Set([...Object.values(SETS[animal]).flatMap(o => Object.values(o).flat().map(n => n.clip)), ...extra])];
  };

  const enc = n => encodeURIComponent(n.replace(/ /g, '_'));
  const page = f => 'https://commons.wikimedia.org/wiki/File:' + enc(f.name);
  const credits = animal => [...new Set(clipsOf(animal).map(id => CLIPS[id].file).filter(Boolean))].map(id => FILES[id]).map(f => ({ name: f.name.replace(/\.\w+$/, '').slice(0, 60), by: f.by, license: f.license, page: page(f) }));

  // ---- Loading ----
  const files = {}, clips = {};
  function loadFile(id) {
    files[id] ??= (async () => {
      const f = FILES[id], n = enc(f.name);
      const res = await fetch(f.original ? `${BASE.replace('transcoded/', '')}${f.path}${n}` : `${BASE}${f.path}${n}/${n}.mp3`);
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
      return finish((await ctx.startRendering()).getChannelData(0).slice(), ['purr', 'rain'].includes(c.word) ? 0.12 : 0.16);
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
      const x = n.voice || await loadClip(n.clip), rate = n.rate * (0.98 + Math.random() * 0.04), out = new Float32Array(Math.floor((x.length - 1) / rate));
      for (let i = 0; i < out.length; i++) { const p = i * rate, k = Math.floor(p); out[i] = x[k] + (x[k + 1] - x[k]) * (p - k); }
      parts.push([Math.round(n.gap * RATE), out]);
    }
    const all = new Float32Array(parts.reduce((a, [g, x]) => a + g + x.length, Math.round(RATE * 0.1)));
    let at = 0;
    for (const [g, x] of parts) { all.set(x, at + g); at += g + x.length; }
    return all;
  }

  // The person's own word, cut out of the recording, said a few times with pauses
  async function repeatVoice(samples, rate, parts, times = 4) {
    const last = parts.at(-1), from = Math.max(0, parts[0].at - 0.12), to = Math.min(samples.length / rate, last.at + last.length + 0.2, from + 4);
    const ctx = new OfflineAudioContext(1, Math.ceil((to - from) * RATE), RATE), buf = ctx.createBuffer(1, samples.length, rate), src = ctx.createBufferSource();
    buf.copyToChannel(samples, 0);
    src.buffer = buf; src.connect(ctx.destination); src.start(0, from, to - from);
    const voice = finish((await ctx.startRendering()).getChannelData(0).slice(), 0.16);
    return Array.from({ length: times }, (_, i) => ({ voice, gap: i ? 1.2 : 0, rate: 1 }));
  }

  // Each part of the person's speech becomes the real meow whose length fits best, moved a little towards their melody
  const MEOWS = ['call1', 'call2', 'call3', 'silas', 'siamese', 'female', 'impatient', 'hungry'];
  // Parrot calls from the lowest to the highest, chosen by the melody of the person's voice
  const CALLS = ['grey2', 'budgie2', 'tiel1', 'tiel2', 'tiel3', 'budgie1', 'ring1', 'grey1'];
  function fromSpeech(parts, animal) {
    const known = parts.filter(p => p.pitch).map(p => p.pitch).sort((a, b) => a - b), mid = known[known.length >> 1] || 180;
    const notes = [];
    let end = null, last = '';
    for (const p of parts) {
      const up = 12 * Math.log2((p.pitch || mid) / mid), rate = Math.max(0.88, Math.min(1.15, 2 ** (up / 24)));
      const fits = MEOWS.filter(m => m !== last).sort((a, b) => Math.abs(CLIPS[a].to - CLIPS[a].from - p.length) - Math.abs(CLIPS[b].to - CLIPS[b].from - p.length));
      if (animal === 'parrot') {
        const at = Math.max(0, Math.min(CALLS.length - 1, Math.round(3.5 + up * 0.7 + Math.random() * 2 - 1)));
        const call = CALLS[at] === last ? CALLS[at ? at - 1 : 1] : CALLS[at];
        notes.push(s(call, end === null ? 0 : Math.min(0.6, Math.max(0.12, p.at - end)), rate));
        end = p.at + p.length; last = call;
        continue;
      }
      const clip = p.length < 0.28 ? 'chirrup' : fits[Math.floor(Math.random() * 3)];
      notes.push(s(clip, end === null ? 0 : Math.min(0.6, Math.max(0.08, p.at - end)), rate));
      end = p.at + p.length; last = clip;
    }
    return notes.slice(0, 8);
  }

  const words = notes => notes.map(n => n.voice ? 'voice' : CLIPS[n.clip].word);
  async function preload(animal) {
    for (const id of clipsOf(animal)) await loadClip(id);
    for (const id in files) delete files[id]; // the long originals are no longer needed in memory
  }
  return { RATE, SETS, credits, make, fromSpeech, repeatVoice, words, preload };
})();
