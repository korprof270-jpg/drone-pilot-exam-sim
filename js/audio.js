/* 소리: 모터음(WebAudio), 판정 효과음, 시험관 음성 안내(브라우저 음성 합성) */
(function (DS) {
  'use strict';
  class Sound {
    constructor() { this.ctx = null; this.on = true; this.voice = true; this.vol = 0.7; this.voiceObj = null; }
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = this.vol; this.master.connect(c.destination);
      // 모터: 톱니파 두 개 + 필터 잡음
      this.mGain = c.createGain(); this.mGain.gain.value = 0; this.mGain.connect(this.master);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(this.mGain); this.lp = lp;
      this.osc = [0, 1, 2].map((i) => { const o = c.createOscillator(); o.type = i === 2 ? 'triangle' : 'sawtooth'; o.frequency.value = 90; const g = c.createGain(); g.gain.value = i === 2 ? 0.5 : 0.22; o.connect(g); g.connect(lp); o.start(); return o; });
      const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const n = c.createBufferSource(); n.buffer = buf; n.loop = true;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.7; this.bp = bp;
      const ng = c.createGain(); ng.gain.value = 0.35; n.connect(bp); bp.connect(ng); ng.connect(this.mGain); n.start();
      this.pickVoice();
      this.loadSamples();
      if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = () => this.pickVoice();
    }
    pickVoice() {
      if (!window.speechSynthesis) return;
      const vs = window.speechSynthesis.getVoices();
      this.voiceObj = vs.find((v) => /ko(-|_)KR/i.test(v.lang) && /Google|Natural|Online/i.test(v.name)) || vs.find((v) => /^ko/i.test(v.lang)) || null;
    }
    // ElevenLabs 로 만든 실제 드론 소리 (js/sfx-data.js) — 없으면 합성음만 사용
    loadSamples() {
      const src = DS.SFX; if (!src || !this.ctx) return;
      this.smp = {};
      const dec = (uri) => { const b = atob(uri.split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
      for (const k of Object.keys(src)) {
        try { this.ctx.decodeAudioData(dec(src[k]), (buf) => { this.smp[k] = buf; if (k === 'hover') this.startHover(); }, () => {}); } catch (e) { /* 디코딩 실패 → 합성음 */ }
      }
    }
    startHover() {
      const c = this.ctx; if (!c || !this.smp.hover || this.hoverSrc) return;
      const s = c.createBufferSource(); s.buffer = this.smp.hover; s.loop = true;
      // MP3 앞뒤 무음(인코더 패딩)을 건너뛰어 이음매 없이 반복
      s.loopStart = 0.06; s.loopEnd = Math.max(0.5, this.smp.hover.duration - 0.06);
      const g = c.createGain(); g.gain.value = 0; s.connect(g); g.connect(this.master); s.start();
      this.hoverSrc = s; this.hoverGain = g;
    }
    oneShot(name, gain) {
      const c = this.ctx; if (!c || !this.on || !this.smp || !this.smp[name]) return false;
      const s = c.createBufferSource(); s.buffer = this.smp[name]; const g = c.createGain(); g.gain.value = (gain || 0.8) * this.distGain;
      s.connect(g); g.connect(this.master); s.start(); return true;
    }
    motor(thrust, dist, cls, armed) {
      if (!this.ctx || !isFinite(thrust) || !isFinite(dist)) return;
      const t = this.ctx.currentTime;
      this.distGain = 1 / (1 + Math.max(0, dist - 3) / 9);
      // 시동 켜짐/꺼짐 순간 소리
      if (armed && !this.wasArmed) this.oneShot('spinup', 0.75);
      if (!armed && this.wasArmed) this.oneShot('spindown', 0.5);
      this.wasArmed = armed;
      if (this.hoverSrc) {
        // 출력에 따라 회전음 높낮이·크기 변화, 대형기(1종)는 낮게
        const rate = (cls === 1 ? 0.82 : 1.0) * (0.78 + thrust * 0.5);
        this.hoverSrc.playbackRate.setTargetAtTime(rate, t, 0.08);
        const hg = this.on && armed ? Math.min(1.2, (0.35 + thrust * 0.9) * this.distGain) : 0;
        this.hoverGain.gain.setTargetAtTime(hg, t, armed ? 0.12 : 0.35);
      }
      const base = cls === 1 ? 62 : 88;
      const f = base + thrust * (cls === 1 ? 70 : 110);
      this.osc[0].frequency.setTargetAtTime(f, t, 0.05); this.osc[1].frequency.setTargetAtTime(f * 1.503, t, 0.05); this.osc[2].frequency.setTargetAtTime(f * 0.5, t, 0.05);
      this.bp.frequency.setTargetAtTime(300 + thrust * 900, t, 0.05); this.lp.frequency.setTargetAtTime(500 + thrust * 1400, t, 0.05);
      const g = (this.hoverSrc ? 0.25 : 1) * (this.on && armed ? Math.min(0.9, (0.25 + thrust * 0.7) * this.distGain) : 0);
      this.mGain.gain.setTargetAtTime(g, t, 0.08);
    }
    beep(kind) {
      if (!this.ctx || !this.on) return;
      const c = this.ctx, t = c.currentTime;
      const seq = kind === 'S' ? [[660, 0, 0.12], [880, 0.13, 0.12], [1175, 0.26, 0.22]] : kind === 'U' ? [[220, 0, 0.35], [185, 0.36, 0.45]] : kind === 'step' ? [[1046, 0, 0.07]] : kind === 'arm' ? [[523, 0, 0.08], [784, 0.1, 0.1]] : [[880, 0, 0.08]];
      for (const [f, d, l] of seq) {
        const o = c.createOscillator(), g = c.createGain(); o.type = kind === 'U' ? 'square' : 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(kind === 'U' ? 0.12 : 0.25, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + l);
        o.connect(g); g.connect(this.master); o.start(t + d); o.stop(t + d + l + 0.05);
      }
    }
    say(text, urgent) {
      if (!this.voice || !window.speechSynthesis) return;
      try {
        if (urgent) window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; u.rate = 1.08; u.pitch = 1; if (this.voiceObj) u.voice = this.voiceObj;
        window.speechSynthesis.speak(u);
      } catch (e) { /* 음성 미지원 */ }
    }
  }
  DS.Sound = Sound;
})(globalThis.DS = globalThis.DS || {});
