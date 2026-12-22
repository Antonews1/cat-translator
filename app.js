{
  const $ = id => document.getElementById(id), body = document.body;
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('cat-' + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('cat-' + k, JSON.stringify(v)); } catch { /* private mode */ } }
  };

  let lang = store.get('lang', /^ka/.test(navigator.language) ? 'ka' : 'en');
  let mode = store.get('mode', 'translate');
  let history = store.get('history', []).filter(h => h.a !== 'dog');
  let tally = store.get('tally', {}); // sound -> [times the cat reacted, times asked]
  let state = 'idle', session = null;
  let result = null, heard = null, context = null, entry = null; // translating
  let notes = null, phrase = null, answered = false; // talking

  const MOOD = { purr: 'happy', petted: 'happy', home: 'happy', hiss: 'angry', growl: 'angry', enough: 'angry', sad: 'worried', yowl: 'worried', urgent: 'worried' };
  // Meanings whose sound is not simply a meow
  const soundOf = m => ['purr', 'hiss', 'growl', 'yowl', 'trill'].includes(m) ? m : 'meow';
  // Meanings that depend on the situation, so the app asks about it
  const ASK = ['trill', 'hello', 'want', 'sad', 'urgent'];
  const MANUAL = { meow: 'hello', purr: 'purr', hiss: 'hiss', growl: 'growl' };
  const SOUNDS = { ...CatVoice.PHRASES, ...CatVoice.LURES };

  // The situation says more about a meow than its melody does
  const finalMeaning = () => !context ? result.meaning
    : context === 'petted' && result.meaning === 'sad' ? 'enough' : context;

  function heardLabel() {
    const kinds = { speech: /speech|narration|conversation|laugh/i, baby: /baby|crying/i, dog: /dog|bark|whimper|bow-wow/i,
      bird: /bird|chirp|crow|fowl|chicken|rooster|pigeon|owl/i, music: /music|sing|guitar|piano/i };
    const k = Object.keys(kinds).find(k => kinds[k].test(heard || ''));
    return k && TEXTS[lang].other[k];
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
    const T = TEXTS[lang], talk = mode === 'talk';
    document.documentElement.lang = lang;
    document.title = T.title;
    document.querySelectorAll('[data-t]').forEach(e => e.textContent = T[e.dataset.t]);
    document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === lang));
    document.querySelectorAll('[data-mode-to]').forEach(b => b.setAttribute('aria-pressed', b.dataset.modeTo === mode));

    Object.assign(body.dataset, { mode, state, mood: 'calm' });
    let sound = '', groups = [];
    let [head, text] = T[state] || ['', ''];

    if (talk) {
      if (state === 'idle') [head, text] = T.talk;
      if (state === 'playing' || state === 'said') {
        const words = CatVoice.words(notes);
        sound = phrase ? T.phrases[phrase][0] : T.yourWords;
        head = words.slice(0, 5).map((w, i) => i ? T.words[w].toLowerCase() : T.words[w]).join(', ') + (words.length > 5 ? '…' : '!');
        text = phrase ? T.phrases[phrase][1] : '';
      }
      if (state === 'said') groups.push(answered ? [T.noted, []] : [T.react, [chip(T.yes, null, () => answer(1)), chip(T.no, null, () => answer(0))]]);
      if (!BUSY.includes(state) && state !== 'speaking') {
        const pick = o => Object.keys(o).map(k => chip(T.phrases[k][0], k === phrase, () => play(SOUNDS[k], k)));
        if (state === 'said' && !phrase) groups.push(['', [chip(T.replay, null, () => play(notes, null))]]);
        groups.push([T.say, pick(CatVoice.PHRASES)], [T.lure, pick(CatVoice.LURES)]);
      }
    } else if (state === 'result') {
      const m = finalMeaning();
      [head, text] = T.meanings[m];
      body.dataset.mood = MOOD[m] || 'calm';
      sound = `${T.sounds[soundOf(result.meaning)]} · ${T.sure[result.confidence]}`;
      if (ASK.includes(result.meaning)) groups.push([T.ask, Object.keys(T.context).map(k =>
        chip(T.context[k], context === k, () => { context = context === k ? null : k; updateEntry(); render(); }))]);
      groups.push([entry.r === undefined ? T.rate : T.noted, [thumbChip(1), thumbChip(0)]]);
    } else if (state === 'none') {
      const x = heardLabel();
      if (heard === 'Silence') text = T.quiet + ' ' + text;
      else if (x) text = T.soundsLike.replace('{x}', x) + ' ' + text;
      groups.push(['', Object.keys(MANUAL).map(k => chip(T.sounds[k], null, () => show({ meaning: MANUAL[k], confidence: 'manual' })))]);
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
    const best = Object.entries(tally).filter(([k, v]) => T.phrases[k] && v[1]).sort(([, a], [, b]) => (b[0] + 1) / (b[1] + 2) - (a[0] + 1) / (a[1] + 2));
    $('likes-empty').hidden = best.length > 0;
    $('likes-list').replaceChildren(...best.map(([k, [a, b]]) => row(T.phrases[k][0], T.score.replace('{a}', a).replace('{b}', b))));
    $('credit-list').replaceChildren(...CatVoice.CREDITS.map(c => {
      const li = document.createElement('li'), a = document.createElement('a');
      a.href = c.page; a.target = '_blank'; a.rel = 'noopener'; a.textContent = c.name;
      li.append(a, ` · ${c.by} · ${c.license}`);
      return li;
    }));
    $('empty').hidden = history.length > 0;
    $('clear').hidden = !history.length;
    const rated = history.filter(h => h.r !== undefined);
    $('rated').hidden = !rated.length;
    $('rated').textContent = T.rated.replace('{a}', rated.filter(h => h.r).length).replace('{b}', rated.length);
    $('history').replaceChildren(...history.map(h => {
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

  // Switches between the two options; anything still running is dropped
  function choose(m) {
    session = null; stopSound();
    mode = m; phrase = null; context = null;
    store.set('mode', m);
    go('idle');
    if (m === 'talk') CatVoice.preload().catch(() => {}); // so that the sounds start at once
  }

  function show(r) {
    result = r; context = null;
    entry = { m: r.meaning, s: soundOf(r.meaning), t: Date.now() };
    history = [entry, ...history].slice(0, 40);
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
    const r = await CatEngine.analyze(samples, rate);
    if (session !== me) return;
    if (r.found) show(r); else { heard = r.heard; go('none'); }
  }

  // ---- Playing cat sounds ----
  let player = null, playing = null;
  function unlockSound() { // must happen inside a click, or phones stay silent
    audioFor('playback');
    player ??= new AudioContext();
    player.resume();
  }
  // iPhone: "playback" is heard even with the silent switch on; the microphone needs its own setting
  function audioFor(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* older iPhones */ } }
  function stopSound() { const p = playing; playing = null; if (p) { p.onended = null; try { p.stop(); } catch { /* not started */ } } }

  async function play(list, name) {
    const me = session = {};
    stopSound(); unlockSound();
    notes = list; phrase = name; answered = !name;
    let samples;
    const slow = setTimeout(() => { if (session === me) go('loading'); }, 150);
    try { samples = await CatVoice.make(list); }
    catch (e) { console.error(e); if (session === me) go('nosound'); return; }
    finally { clearTimeout(slow); }
    if (session !== me) return;
    const buf = player.createBuffer(1, samples.length, CatVoice.RATE);
    buf.copyToChannel(samples, 0);
    const src = playing = player.createBufferSource(), meter = player.createAnalyser(), wave = new Float32Array(512);
    src.buffer = buf; src.connect(meter).connect(player.destination);
    src.onended = () => { if (playing === src) { playing = null; go('said'); } };
    go('playing');
    src.start();
    (function move() {
      if (playing !== src) return;
      meter.getFloatTimeDomainData(wave);
      setLevel(Math.max(...wave) * 1.6);
      requestAnimationFrame(move);
    })();
  }
  function answer(yes) {
    const t = tally[phrase] ??= [0, 0];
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
    // Voice filters help with a person's speech but would erase purring
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: filters, noiseSuppression: filters, autoGainControl: filters } }); }
    catch (e) { ctx.close(); audioFor('playback'); throw e; }
    const src = ctx.createMediaStreamSource(stream), chunks = [];
    const mic = { rate: ctx.sampleRate, length: 0, peak: 0, close() { stream.getTracks().forEach(t => t.stop()); ctx.close(); audioFor('playback'); } };
    const push = c => { chunks.push(c); mic.length += c.length; for (const v of c) mic.peak = Math.max(mic.peak, Math.abs(v)); };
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

  // Listens until a cat is heard and finishes, the user presses Stop, or 20 seconds pass
  async function listen() {
    const me = session = { stop: false };
    let mic = null;
    try {
      go('loading');
      const opening = openMic(false);
      opening.catch(() => {}); // reported below
      try { await CatEngine.load(); }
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
          const yes = await CatEngine.hearsCat(mic.last(mic.rate), mic.rate);
          if (session !== me) return;
          if (yes) {
            latest = now;
            if (!first) { first = now; go('hearing'); }
          }
        }
        if (first && (now - latest > 1300 || now - first > 6000)) break;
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

  // Records the user until they stop speaking, then repeats it in real meows
  async function speak() {
    const me = session = { stop: false };
    let mic = null;
    stopSound(); unlockSound();
    phrase = null;
    try {
      go('loading');
      mic = await openMic(true);
      if (session !== me) return;
      go('speaking');
      const begin = performance.now();
      let first = 0, latest = 0, noise = 0.01, level = 0;
      while (!me.stop) {
        await wait(50);
        if (session !== me) return;
        const now = performance.now(), peak = mic.peak; mic.peak = 0;
        level = Math.max(Math.min(1, peak * 3), level * 0.8);
        setLevel(level);
        if (peak > Math.max(0.03, noise * 3)) { latest = now; first ||= now; }
        else if (!first) noise = noise * 0.8 + peak * 0.2;
        if (first && now - latest > 1200) break;
        if (now - begin > (first ? 12000 : 8000)) break;
      }
      const samples = mic.last(mic.length), rate = mic.rate;
      mic.close(); mic = null;
      const parts = samples.length ? await CatEngine.speech(samples, rate) : [];
      if (session !== me) return;
      if (!parts.length) return go('unheard');
      play(CatVoice.fromSpeech(parts), null);
    } catch (e) {
      if (session === me) micProblem(e);
    } finally {
      mic?.close();
    }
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
      await CatEngine.load();
      if (session === me) await translate(mono, buf.sampleRate, me);
    } catch (e) { console.error(e); if (session === me) go('offline'); }
  }

  $('main').onclick = () => {
    if (state === 'playing') { stopSound(); go('said'); }
    else if (LIVE.includes(state)) session.stop = true;
    else if (mode === 'talk') speak();
    else listen();
  };
  $('pick').onclick = () => $('file').click();
  $('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
  $('clear').onclick = () => { history = []; store.set('history', history); render(); };
  document.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { lang = b.dataset.lang; store.set('lang', lang); render(); });
  document.querySelectorAll('[data-mode-to]').forEach(b => b.onclick = () => { if (b.dataset.modeTo !== mode) choose(b.dataset.modeTo); });

  // Leaving the app turns the microphone and sound off. Phones often break old sound players, so a new one is made on return.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (LIVE.includes(state)) { session = null; stopSound(); go(state === 'playing' ? 'said' : 'idle'); }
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
    await CatEngine.load().catch(() => {});
    await CatVoice.preload().catch(() => {});
  })();
}
