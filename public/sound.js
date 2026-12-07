// Synthesized sound effects + music. No audio files needed.
const Sfx = (() => {
  let ctx = null;
  let master = null;
  let muted = false;
  let musicTimer = null;
  let step = 0;
  let musicOn = true;
  let sfxOn = true;
  let inMusic = false;

  function init() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }
  // Browsers only allow sound after the player presses a key or clicks
  window.addEventListener('keydown', init);
  window.addEventListener('pointerdown', init);

  function tone(freq, dur, type = 'square', vol = 0.2, slideTo = null, delay = 0) {
    if (!ctx) return;
    if (inMusic ? !musicOn : !sfxOn) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, vol = 0.2, delay = 0) {
    if (!ctx || (inMusic ? !musicOn : !sfxOn)) return;
    const t = ctx.currentTime + delay;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(g);
    g.connect(master);
    src.start(t);
  }

  // ----- Music: 4 bars, chords Am - F - C - G, with bass, arpeggio, melody and drums -----
  const bassRoots = [110, 87.3, 130.8, 98];
  const arps = [[440, 523.3, 659.3], [349.2, 440, 523.3], [523.3, 659.3, 784], [392, 493.9, 587.3]];
  const melody = [
    659, 0, 784, 659, 523, 0, 659, 0,
    698, 0, 880, 698, 523, 0, 440, 0,
    784, 0, 1047, 784, 659, 0, 523, 0,
    587, 0, 784, 587, 494, 587, 659, 0,
  ];

  function musicStep() {
    inMusic = true;
    const s = step % 64;
    const bar = Math.floor(s / 16);
    const b = s % 16;
    if (b % 4 === 0) tone(bassRoots[bar], 0.22, 'triangle', 0.11);
    if (b === 6 || b === 14) tone(bassRoots[bar] * 2, 0.12, 'triangle', 0.07);
    if (b % 2 === 1) tone(arps[bar][Math.floor(b / 2) % 3], 0.1, 'triangle', 0.03);
    if (b % 2 === 0) {
      const m = melody[bar * 8 + b / 2];
      if (m) tone(m, 0.18, 'square', 0.035);
    }
    if (b % 8 === 0) tone(150, 0.12, 'sine', 0.18, 45);   // kick
    if (b % 8 === 4) noise(0.1, 0.07);                    // snare
    if (b % 4 === 2) noise(0.03, 0.04);                   // hi-hat
    inMusic = false;
    step++;
  }

  return {
    jump() { tone(280, 0.15, 'square', 0.12, 640); },
    land() { noise(0.06, 0.06); tone(120, 0.08, 'sine', 0.1, 70); },
    tag() {   // you tagged someone: punch + happy ding
      noise(0.08, 0.14);
      tone(180, 0.12, 'sine', 0.25, 50);
      tone(660, 0.08, 'square', 0.1, null, 0.06);
      tone(990, 0.16, 'square', 0.1, null, 0.12);
    },
    gotTagged() {   // you got tagged: heavy bonk + falling wobble
      noise(0.15, 0.15);
      tone(110, 0.25, 'sine', 0.25, 40);
      tone(400, 0.3, 'sawtooth', 0.16, 80);
      tone(300, 0.3, 'square', 0.08, 60, 0.05);
    },
    blip() { tone(500, 0.08, 'square', 0.06, 300); },
    emote() { tone(700, 0.07, 'square', 0.08, 1000); tone(1000, 0.09, 'square', 0.06, null, 0.06); },
    tick() { tone(900, 0.07, 'square', 0.1); },
    pad() { tone(260, 0.22, 'square', 0.12, 980); tone(520, 0.18, 'triangle', 0.08, 1300, 0.04); },
    portal() {
      tone(300, 0.35, 'sine', 0.14, 1400);
      tone(310, 0.35, 'triangle', 0.06, 1450);
      tone(1700, 0.3, 'sine', 0.1, 350, 0.12);
      tone(1800, 0.06, 'sine', 0.06, null, 0.24);
      tone(2400, 0.06, 'sine', 0.06, null, 0.3);
      noise(0.25, 0.04, 0.05);
    },
    roundStart() {
      [262, 330, 392, 523].forEach((f, i) => tone(f, 0.18, 'square', 0.12, null, i * 0.1));
    },
    win() {
      [392, 494, 587, 784].forEach((f, i) => tone(f, 0.25, 'square', 0.12, null, i * 0.12));
    },
    lose() {
      [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, null, i * 0.15));
    },
    startMusic() {
      if (musicTimer) return;
      step = 0;
      musicTimer = setInterval(musicStep, 130);
    },
    stopMusic() {
      clearInterval(musicTimer);
      musicTimer = null;
    },
    setMusic(on) { musicOn = on; },
    setSfx(on) { sfxOn = on; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
  };
})();