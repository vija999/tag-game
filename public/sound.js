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
    if (!ctx || !sfxOn) return;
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

  // ----- Music: a simple looping tune in A minor -----
  const bassNotes = [110, 130.8, 98, 87.3];
  const melody = [440, 0, 523, 0, 659, 0, 523, 0, 587, 0, 523, 0, 440, 0, 392, 0];

  function musicStep() {
    inMusic = true;
    const bass = bassNotes[Math.floor(step / 4) % 4];
    if (step % 2 === 0) tone(bass, 0.25, 'triangle', 0.09);
    const m = melody[step % melody.length];
    if (m) tone(m, 0.2, 'square', 0.035);
    inMusic = false;
    step++;
  }

  return {
    jump() { tone(280, 0.15, 'square', 0.12, 640); },
    land() { noise(0.06, 0.06); tone(120, 0.08, 'sine', 0.1, 70); },
    tag() { noise(0.12, 0.12); tone(700, 0.2, 'sawtooth', 0.12, 150); },
    gotTagged() { tone(200, 0.35, 'sawtooth', 0.2, 60); noise(0.2, 0.15); },
    blip() { tone(500, 0.08, 'square', 0.06, 300); },
    tick() { tone(900, 0.07, 'square', 0.1); },
    pad() { tone(260, 0.22, 'square', 0.12, 980); tone(520, 0.18, 'triangle', 0.08, 1300, 0.04); },
    portal() { tone(380, 0.22, 'sine', 0.14, 1100); tone(1100, 0.22, 'sine', 0.1, 300, 0.1); },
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
      musicTimer = setInterval(musicStep, 170);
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