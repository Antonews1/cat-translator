{
  const $ = id => document.getElementById(id), body = document.body;
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('cat-' + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('cat-' + k, JSON.stringify(v)); } catch { /* private mode */ } }
  };

  let lang = store.get('lang', /^ka/.test(navigator.language) ? 'ka' : 'en');
  let animal = store.get('animal', 'cat'), mode = store.get('mode', 'translate');
  let history = store.get('history', []).filter(h => h.a !== 'dog');
  let known = store.get('voice', {}); // phrase -> examples of the owner's voice
  let tally = store.get('tally', {}); // sound -> [times the cat reacted, times asked]
  let state = 'idle', session = null;
  let result = null, heard = null, context = null, entry = null; // translating
  let notes = null, phrase = null, answered = false, taught = null, spoken = null; // talking; spoken = the phrase said last, taught = the person's own word, kept only until the next one

  // What differs between the animals. ask = meanings that depend on the situation, so the app asks about it;
  // manual = what the owner can choose when a sound was not recognized; soundOf = the sound behind a meaning
  const PETS = {
    cat: {
      mood: { purr: 'happy', petted: 'happy', home: 'happy', hiss: 'angry', growl: 'angry', enough: 'angry', sad: 'worried', yowl: 'worried', urgent: 'worried' },
      soundOf: m => ['purr', 'hiss', 'growl', 'yowl', 'trill'].includes(m) ? m : 'meow',
      ask: ['trill', 'hello', 'want', 'sad', 'urgent'],
      manual: { meow: 'hello', purr: 'purr', hiss: 'hiss', growl: 'growl' },
      pause: 1300
    },
    parrot: {
      mood: { chatter: 'happy', grind: 'happy', play: 'happy', back: 'happy', growl: 'angry', scream: 'worried', left: 'worried', strange: 'worried', calling: 'worried' },
      soundOf: m => m,
      ask: ['contact', 'calling', 'scream', 'whistle'],
      manual: { contact: 'contact', chatter: 'chatter', whistle: 'whistle', scream: 'scream', talk: 'talk', growl: 'growl', grind: 'grind' },
      pause: 2000 // parrots leave longer gaps between calls
    }
  };
  if (!PETS[animal]) animal = 'cat';
  const texts = () => animal === 'cat' ? TEXTS[lang] : { ...TEXTS[lang], ...TEXTS[lang][animal] };
  const mine = h => (h.a || 'cat') === animal; // entries from before the parrot have no animal

  // Cat and parrot share some phrases, but not what works for them
  const tallyKey = k => animal !== 'cat' && (Voice.SETS.cat.say[k] || Voice.SETS.cat.lure[k]) ? animal + ':' + k : k;

  // The situation says more about a meow than its melody does
  const finalMeaning = () => !context ? result.meaning
    : context === 'petted' && result.meaning === 'sad' ? 'enough' : context;

  function heardLabel() {
    const kinds = { speech: /speech|narration|conversation|laugh/i, baby: /baby|crying/i, dog: /dog|bark|whimper|bow-wow/i, cat: /^cat$/i,
      bird: /bird|chirp|crow|fowl|chicken|rooster|pigeon|owl/i, music: /music|sing|guitar|piano/i };
    const k = Object.keys(kinds).find(k => kinds[k].test(heard || ''));
    return k && k !== animal && TEXTS[lang].other[k];
  }

  function group(title, chips) {
    const p = document.createElement('p'), d = document.createElement('div');
    p.textContent = title; p.hidden = !title; d.className = 'chips'; d.append(...chips);
    return [p, d];
  }
  function chip(label, pressed, onclick) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.onclick = onclick;
    if (pressed !== null) b.setAttribute('aria-pressed', pressed);
    return b;
  }

  function thumb(up) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', up ? 'thumb' : 'thumb down'); svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', 'M2 10h4v11H2zM8 21V10l5-8c1.6 0 2.6 1.3 2.3 2.9L14.5 9H20c1.5 0 2.4 1.3 2 2.700l-2.200 7.600c-.3 1-1.200 1.700-2.300 1.700z');
    svg.append(path);
    return svg;
  }
  function thumbChip(up) {
    const b = chip('', entry.r === up, () => rate(up));
    b.className = 'rate'; b.append(thumb(up), up ? TEXTS[lang].right : TEXTS[lang].wrong);
    return b;
  }

  const LIVE = ['listening', 'hearing', 'speaking', 'playing'], BUSY = ['loading', 'thinking'];

  function render() {
    const T = texts(), P = PETS[animal], S = Voice.SETS[animal], talk = mode === 'talk';
    document.documentElement.lang = lang;
    document.title = T.title;
    document.querySelectorAll('[data-t]').forEach(e => e.textContent = T[e.dataset.t]);
    document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === lang));
    document.querySelectorAll('[data-mode-to]').forEach(b => b.setAttribute('aria-pressed', b.dataset.modeTo === mode));

    document.querySelectorAll('[data-tab]').forEach(b => {
      b.setAttribute('aria-selected', b.dataset.tab === animal);
      b.tabIndex = b.dataset.tab === animal ? 0 : -1;
    });
    $('panel').setAttribute('aria-labelledby', 'tab-' + animal);

    Object.assign(body.dataset, { animal, mode, state, mood: 'calm' });
    let sound = '', groups = [];
    let [head, text] = T[state] || ['', ''];

    if (talk) {
      if (state === 'idle') [head, text] = T.talk;
      const handsfree = !!session?.handsfree;
      if (state === 'playing' || state === 'said' || (state === 'speaking' && spoken)) {
        const words = Voice.words(notes), own = words[0] === 'voice';
        sound = own ? T.teachName : phrase ? T.phrases[phrase][0] : T.yourWords;
        head = words.slice(0, 5).map((w, i) => i ? T.words[w].toLowerCase() : T.words[w]).join(', ') + (words.length > 5 ? '…' : '!');
        text = own ? T.teachText : phrase ? T.phrases[phrase][1] : '';
      }
      if (state === 'speaking' && spoken) text = spoken.phrase ? T.goOn : T.newPhrase;
      if ((state === 'said' || (state === 'speaking' && spoken?.phrase)) && phrase) groups.push(answered ? [T.noted, []] : [T.react, [chip(T.yes, null, () => answer(1)), chip(T.no, null, () => answer(0))]]);
      if (handsfree && spoken && ['speaking', 'playing'].includes(state)) {
        const all = Object.keys(SOUNDS()).sort((a, b) => (b === spoken.guess) - (a === spoken.guess)).map(k => chip(T.phrases[k][0], k === spoken.phrase, () => meant(k)));
        if (animal === 'parrot' && taught) groups.push(['', [chip(T.teach, null, () => { session.next = { notes: taught, name: null }; stopSound(); })]]);
        groups.push([spoken.phrase ? T.wrongPhrase : T.meant, all]);
      } else if (!BUSY.includes(state) && state !== 'speaking') {
        const pick = o => Object.keys(o).map(k => chip(T.phrases[k][0], k === phrase, () => play(o[k], k)));
        if (state === 'said' && !phrase) {
          const again = [chip(T.replay, null, () => play(notes, null))];
          if (animal === 'parrot' && taught && notes !== taught) again.push(chip(T.teach, null, () => play(taught, null)));
          groups.push(['', again]);
        }
        groups.push([T.say, pick(S.say)], [T.lure, pick(S.lure)]);
      }
    } else if (state === 'result') {
      const m = finalMeaning();
      [head, text] = T.meanings[m];
      body.dataset.mood = P.mood[m] || 'calm';
      sound = `${T.sounds[P.soundOf(result.meaning)]} · ${T.sure[result.confidence]}`;
      if (P.ask.includes(result.meaning)) groups.push([T.ask, Object.keys(T.context).map(k =>
        chip(T.context[k], context === k, () => { context = context === k ? null : k; updateEntry(); render(); }))]);
      groups.push([entry.r === undefined ? T.rate : T.noted, [thumbChip(1), thumbChip(0)]]);
    } else if (state === 'none') {
      const x = heardLabel();
      if (heard === 'Silence') text = T.quiet + ' ' + text;
      else if (animal === 'parrot' && x === T.other.speech) text = T.isSpeech;
      else if (x) text = T.soundsLike.replace('{x}', x) + ' ' + text;
      groups.push(['', Object.keys(P.manual).map(k => chip(T.sounds[k], null, () => show({ meaning: P.manual[k], confidence: 'manual' })))]);
    }

    $('sound').hidden = !sound; $('sound').textContent = sound;
    $('head').textContent = head;
    $('text').textContent = text;
    $('choices').hidden = !groups.length;
    $('choices').replaceChildren(...groups.flatMap(g => group(...g)));

    const live = LIVE.includes(state), busy = BUSY.includes(state), fresh = state === 'idle' || busy;
    $('main-label').textContent = live ? T.stop : talk ? (state === 'said' && !phrase ? T.speakAgain : T.speak) : fresh ? T.listen : T.again;
    $('main').disabled = busy;
    $('filerow').hidden = talk;
    $('pick').disabled = busy || live;

    $('about-title').textContent = talk ? T.talkTitle : T.aboutTitle;
    $('about').textContent = talk ? T.talkAbout : T.about;
    $('safety').hidden = $('credits').hidden = !talk;
    $('past').hidden = talk; $('likes').hidden = !talk;
    const best = Object.keys({ ...S.say, ...S.lure }).map(k => [k, tally[tallyKey(k)] || [0, 0]]).filter(([, v]) => v[1])
      .sort(([, a], [, b]) => (b[0] + 1) / (b[1] + 2) - (a[0] + 1) / (a[1] + 2));
    $('likes-empty').hidden = best.length > 0;
    $('likes-list').replaceChildren(...best.map(([k, [a, b]]) => row(T.phrases[k][0], T.score.replace('{a}', a).replace('{b}', b))));
    const mineToo = Object.keys(known).filter(k => T.phrases[k]);
    $('voice').hidden = !talk;
    $('forget').hidden = !mineToo.length;
    $('voice-list').replaceChildren(...mineToo.map(k => row(T.phrases[k][0], T.examples.replace('{n}', known[k].length))));
    $('credit-list').replaceChildren(...Voice.credits(animal).map(c => {
      const li = document.createElement('li'), a = document.createElement('a');
      a.href = c.page; a.target = '_blank'; a.rel = 'noopener'; a.textContent = c.name;
      li.append(a, ` · ${c.by} · ${c.license}`);
      return li;
    }));
    const list = history.filter(mine);
    $('empty').hidden = list.length > 0;
    $('clear').hidden = !list.length;
    const rated = list.filter(h => h.r !== undefined);
    $('rated').hidden = !rated.length;
    $('rated').textContent = T.rated.replace('{a}', rated.filter(h => h.r).length).replace('{b}', rated.length);
    $('history').replaceChildren(...list.map(h => {
      const li = row(T.meanings[h.m]?.[0] || '', `${T.sounds[h.s] || ''} · ${when(h.t)}`);
      if (h.r !== undefined) li.lastChild.append(' · ', thumb(h.r), ' ' + (h.r ? T.right : T.wrong));
      return li;
    }));
    renderInstall();
  }
  function row(title, detail) {
    const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span');
    b.textContent = title; s.textContent = detail;
    li.append(b, s);
    return li;
  }

  // Written out by hand because many browsers have no Georgian month names
  function when(t) {
    const d = new Date(t), two = n => String(n).padStart(2, '0');
    const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
    return d.toDateString() === new Date().toDateString() ? time : `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${time}`;
  }

  const go = s => { state = s; render(); };

  // Switches the animal or the option; anything still running is dropped
  function choose(a, m) {
    session = null; stopSound();
    animal = a; mode = m; phrase = null; context = null; taught = null; spoken = null;
    store.set('animal', a); store.set('mode', m);
    go('idle');
    if (m === 'talk') Voice.preload(a).catch(() => {}); // so that the sounds start at once
  }

  function show(r) {
    result = r; context = null;
    entry = { a: animal, m: r.meaning, s: PETS[animal].soundOf(r.meaning), t: Date.now() };
    history = [entry, ...history.filter(mine).slice(0, 39), ...history.filter(h => !mine(h))].sort((p, q) => q.t - p.t);
    store.set('history', history);
    go('result');
  }
  function updateEntry() {
    entry.m = finalMeaning();
    delete entry.r; // the rating was for the previous meaning
    store.set('history', history);
  }

  // The owner's verdict on the shown meaning; a second tap on the same thumb takes it back
  function rate(up) {
    if (entry.r === up) delete entry.r; else entry.r = up;
    store.set('history', history);
    render();
  }

  async function translate(samples, rate, me) {
    go('thinking');
    await new Promise(r => setTimeout(r, 30)); // let the screen update first
    const r = await Engine.analyze(samples, rate, animal);
    if (session !== me) return;
    if (r.found) show(r); else { heard = r.heard; go('none'); }
  }

  // ---- Playing animal sounds ----
  let player = null, playing = null;
  function unlockSound() { // must happen inside a click, or phones stay silent
    audioFor('playback');
    player ??= new AudioContext();
    player.resume();
  }
  // iPhone: "playback" is heard even with the silent switch on; the microphone needs its own setting
  function audioFor(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* older iPhones */ } }
  let ended = null; // tells whoever is waiting that the sound is over
  function stopSound() {
    const p = playing;
    playing = null;
    if (p) { p.onended = null; try { p.stop(); } catch { /* not started */ } }
    ended?.(); ended = null;
  }

  async function play(list, name) {
    const me = session = {};
    stopSound(); unlockSound();
    spoken = null;
    if (await sound(list, name, me) && session === me) go('said');
  }
  // Plays to the end; false when it could not be loaded or something else was started
  async function sound(list, name, me) {
    notes = list; phrase = name; answered = !name;
    let samples;
    const slow = setTimeout(() => { if (session === me) go('loading'); }, 150);
    try { samples = await Voice.make(list); }
    catch (e) { console.error(e); if (session === me) go('nosound'); return false; }
    finally { clearTimeout(slow); }
    if (session !== me) return false;
    const buf = player.createBuffer(1, samples.length, Voice.RATE);
    buf.copyToChannel(samples, 0);
    const src = playing = player.createBufferSource(), meter = player.createAnalyser(), wave = new Float32Array(512);
    src.buffer = buf; src.connect(meter).connect(player.destination);
    const over = new Promise(r => { ended = r; });
    src.onended = () => { if (playing === src) stopSound(); };
    go('playing');
    src.start();
    (function move() {
      if (playing !== src) return;
      meter.getFloatTimeDomainData(wave);
      setLevel(Math.max(...wave) * 1.6);
      requestAnimationFrame(move);
    })();
    await over;
    return true;
  }
  function answer(yes) {
    const t = tally[tallyKey(phrase)] ??= [0, 0];
    t[0] += yes; t[1]++;
    store.set('tally', tally);
    answered = true;
    render();
  }
  const setLevel = v => body.style.setProperty('--v', Math.min(1, v).toFixed(2));

  // ---- Microphone ----
  const WORKLET = `registerProcessor('tap', class extends AudioWorkletProcessor {
    process(i) { if (i[0][0]) this.port.postMessage(i[0][0].slice()); return true; } });`;

  async function openMic(filters) {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
    audioFor('play-and-record');
    const ctx = new AudioContext(); // before any waiting: iPhones only allow it directly after a tap
    ctx.resume();
    // Voice filters help with a person's speech but would erase purring. Echo removal stays off: it makes iPhones play sounds quietly
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: filters, autoGainControl: filters } }); }
    catch (e) { ctx.close(); audioFor('playback'); throw e; }
    const src = ctx.createMediaStreamSource(stream), chunks = [];
    const mic = { rate: ctx.sampleRate, length: 0, peak: 0, close() { stream.getTracks().forEach(t => t.stop()); ctx.close(); audioFor('playback'); } };
    const push = c => { chunks.push(c); mic.length += c.length; for (const v of c) mic.peak = Math.max(mic.peak, Math.abs(v)); };
    mic.keep = n => { const x = mic.last(n); chunks.length = 0; mic.length = 0; if (x.length) { chunks.push(x); mic.length = x.length; } };
    mic.last = n => {
      const out = new Float32Array(Math.min(n, mic.length));
      for (let i = chunks.length - 1, end = out.length; i >= 0 && end > 0; i--) {
        const c = chunks[i], take = Math.min(end, c.length);
        out.set(c.subarray(c.length - take), end - take); end -= take;
      }
      return out;
    };
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(ctx, 'tap');
      node.port.onmessage = e => push(e.data);
      src.connect(node).connect(ctx.destination);
    } catch {
      const node = ctx.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = e => push(e.inputBuffer.getChannelData(0).slice());
      src.connect(node).connect(ctx.destination);
    }
    await ctx.resume();
    return mic;
  }

  const wait = ms => new Promise(r => setTimeout(r, ms));
  function micProblem(e) {
    console.error(e);
    go(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied'
      : e.name === 'NotFoundError' || e.name === 'NotReadableError' ? 'nomic' : 'offline');
  }

  // Listens until the animal is heard and finishes, the user presses Stop, or 20 seconds pass
  async function listen() {
    const me = session = { stop: false };
    let mic = null;
    try {
      go('loading');
      const opening = openMic(false);
      opening.catch(() => {}); // reported below
      try { await Engine.load(); }
      catch { opening.then(m => m.close(), () => {}); if (session === me) go('offline'); return; }
      mic = await opening;
      if (session !== me) return;
      go('listening');

      const begin = performance.now();
      let first = 0, latest = 0, next = begin + 900, level = 0;
      while (!me.stop) {
        await wait(60);
        if (session !== me) return;
        const now = performance.now();
        level = Math.max(Math.min(1, mic.peak * 3), level * 0.8); mic.peak = 0;
        setLevel(level);
        if (now >= next) {
          next = now + 400;
          const yes = await Engine.hears(mic.last(mic.rate), mic.rate, animal);
          if (session !== me) return;
          if (yes) {
            latest = now;
            if (!first) { first = now; go('hearing'); }
          }
        }
        if (first && (now - latest > PETS[animal].pause || now - first > 6000)) break;
        if (!first && now - begin > 20000) break;
      }
      // From just before the first sound; with none found, the last few seconds
      const seconds = first ? (performance.now() - first) / 1000 + 1.3 : 8;
      const samples = mic.last(Math.round(seconds * mic.rate)), rate = mic.rate;
      mic.close(); mic = null;
      if (!samples.length) return go('nomic');
      await translate(samples, rate, me);
    } catch (e) {
      if (session === me) micProblem(e);
    } finally {
      mic?.close();
    }
  }

  // Hands-free talking: waits for a phrase, answers it in the animal's voice, and waits for the next one until Stop is pressed.
  // A phrase said before is recognized by the owner's voice; any other becomes real animal sounds with the same rhythm.
  async function speak() {
    const me = session = { stop: false, handsfree: true, next: null };
    let mic = null, awake = null;
    stopSound(); unlockSound();
    phrase = null; taught = null; spoken = null;
    try {
      go('loading');
      const opening = openMic(true);
      navigator.wakeLock?.request('screen').then(w => { awake = w; if (me.stop || session !== me) w.release(); }, () => {});
      mic = await opening;
      if (session !== me) return;
      go('speaking');
      let quiet = performance.now(), noise = 0.008;
      while (!me.stop) {
        // Wait for a phrase
        let first = 0, latest = 0, level = 0;
        mic.keep(0); mic.peak = 0;
        while (!me.stop && !me.next) {
          await wait(50);
          if (session !== me) return;
          const now = performance.now(), peak = mic.peak; mic.peak = 0;
          level = Math.max(Math.min(1, peak * 3), level * 0.8);
          setLevel(level);
          if (peak > Math.max(0.02, noise * 3)) { latest = now; first ||= now; }
          else if (!first) { noise = noise * 0.9 + peak * 0.1; if (mic.length > mic.rate * 2) mic.keep(mic.rate); }
          if (first && (now - latest > 800 || now - first > 10000)) break;
          if (!first && now - quiet > 300000) me.stop = true; // nobody has spoken for five minutes
        }
        if (me.stop) break;
        if (me.next) {
          const n = me.next; me.next = null;
          if (!await sound(n.notes, n.name, me)) return;
        } else {
          const samples = mic.last(Math.round(((performance.now() - first) / 1000 + 0.35) * mic.rate));
          if (latest - first > 9000) noise = Math.min(0.2, noise * 2); // steady noise, not a phrase
          const parts = await Engine.speech(samples, mic.rate);
          if (session !== me) return;
          if (!parts.length || (Engine.ready && !await Engine.isSpeech(samples, mic.rate))) continue; // noise, or the pet itself
          const print = await Engine.print(samples, mic.rate);
          const examples = Object.fromEntries(Object.keys(known).filter(k => SOUNDS()[k]).map(k => [k, known[k].map(Engine.unpack)]));
          const m = print ? Engine.match(print, examples) : { sure: false };
          if (session !== me) return;
          spoken = { print, phrase: m.sure ? m.phrase : null, guess: m.phrase, saved: null }; // the best guess is offered first
          taught = animal === 'parrot' ? await Voice.repeatVoice(samples, mic.rate, parts) : null;
          if (session !== me) return;
          if (!await sound(m.sure ? SOUNDS()[m.phrase] : Voice.fromSpeech(parts, animal), spoken.phrase, me)) return;
        }
        if (session !== me) return;
        quiet = performance.now();
        if (!me.stop) go('speaking');
        await wait(250); // the end of our own sound must not be heard as a phrase
      }
      session = null;
      go(notes && spoken ? 'said' : 'idle');
    } catch (e) {
      if (session === me) { session = null; micProblem(e); }
    } finally {
      mic?.close(); awake?.release().catch(() => {});
    }
  }
  const SOUNDS = () => ({ ...Voice.SETS[animal].say, ...Voice.SETS[animal].lure });

  // The owner taps what they have just said: remembered as an example of their voice, and said again properly
  function meant(k) {
    if (spoken.print && spoken.saved !== k) {
      const text = Engine.pack(spoken.print);
      if (spoken.saved) { known[spoken.saved] = known[spoken.saved].filter(t => t !== text); if (!known[spoken.saved].length) delete known[spoken.saved]; }
      known[k] = [...(known[k] || []), text].slice(-5);
      spoken.saved = k;
      store.set('voice', known);
    }
    spoken.phrase = k;
    session.next = { notes: SOUNDS()[k], name: k };
    stopSound();
  }

  async function openFile(file) {
    const me = session = {};
    go('loading');
    let buf;
    const ctx = new OfflineAudioContext(1, 1, 44100);
    try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); }
    catch { if (session === me) go('badfile'); return; }
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels;
    }
    try {
      await Engine.load();
      if (session === me) await translate(mono, buf.sampleRate, me);
    } catch (e) { console.error(e); if (session === me) go('offline'); }
  }

  $('main').onclick = () => {
    if (session?.handsfree && LIVE.includes(state)) { session.stop = true; stopSound(); }
    else if (state === 'playing') stopSound();
    else if (LIVE.includes(state)) session.stop = true;
    else if (mode === 'talk') speak();
    else listen();
  };
  $('pick').onclick = () => $('file').click();
  $('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
  $('forget').onclick = () => { for (const k of Object.keys(known)) if (texts().phrases[k]) delete known[k]; store.set('voice', known); render(); };
  $('clear').onclick = () => { history = history.filter(h => !mine(h)); store.set('history', history); render(); };
  document.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { lang = b.dataset.lang; store.set('lang', lang); render(); });
  const tabs = [...document.querySelectorAll('[data-tab]')];
  tabs.forEach((b, i) => {
    b.onclick = () => { if (b.dataset.tab !== animal) choose(b.dataset.tab, mode); };
    b.onkeydown = e => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step) { const o = tabs[(i + step + tabs.length) % tabs.length]; o.click(); o.focus(); }
    };
  });
  document.querySelectorAll('[data-mode-to]').forEach(b => b.onclick = () => { if (b.dataset.modeTo !== mode) choose(animal, b.dataset.modeTo); });

  // Leaving the app turns the microphone and sound off. Phones often break old sound players, so a new one is made on return.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (LIVE.includes(state)) { const after = state === 'playing' ? 'said' : 'idle'; session = null; stopSound(); go(after); }
    if (!playing) { player?.close(); player = null; }
  });

  // ---- Installing on a phone ----
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const phone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'installIos'
    : /Android/.test(navigator.userAgent) ? 'installAndroid' : null;
  let installer = null; // Android offers a ready-made install window
  function renderInstall() {
    $('install').hidden = installed || !phone;
    $('install-button').hidden = !installer;
    $('install-steps').hidden = !!installer;
    $('install-steps').replaceChildren(...(TEXTS[lang][phone] || []).map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
  }
  window.addEventListener('beforeinstallprompt', e => { if (phone) { e.preventDefault(); installer = e; renderInstall(); } });
  window.addEventListener('appinstalled', () => { $('install').hidden = true; });
  $('install-button').onclick = () => { installer?.prompt(); installer = null; renderInstall(); };

  render();
  // Everything is fetched early, through the service worker, so that one visit is enough for working offline
  (async () => {
    const sw = location.protocol !== 'file:' && navigator.serviceWorker;
    if (sw) {
      const ready = new Promise(r => sw.addEventListener('controllerchange', r, { once: true }));
      sw.register('sw.js').catch(() => {});
      if (!sw.controller) await Promise.race([ready, wait(4000)]);
      if (installed) navigator.storage?.persist?.().catch(() => {});
    }
    await Engine.load().catch(() => {});
    for (const a of [animal, ...Object.keys(PETS).filter(a => a !== animal)]) await Voice.preload(a).catch(() => {});
  })();
}
