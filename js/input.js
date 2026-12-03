/* 조종기 입력: USB 조종기(RC 송신기 조이스틱 모드)·게임패드·키보드·터치
 * 출력 스틱 값: thr(상승+), yaw(오른쪽 회전+), pitch(전진+), roll(오른쪽+) — 각 -1..1
 */
(function (DS) {
  'use strict';
  const { U } = DS;
  const KEY = 'dps.input.v1';

  const DEFAULT = {
    stickMode: 2, deadzone: 0.04, expo: 0.2,
    map: null,           // 조종기별 축 매핑 { id, axes:{thr:{i,inv,min,max,ctr}, ...}, sw:{mode:{kind,i,atti}, arm:{kind,i}, call:{kind,i}} }
    maps: {},            // 조종기 id 별 저장
    throttleSpring: true // 스로틀 스틱이 가운데로 돌아오는지(게임패드) — 키보드에도 적용
  };

  class Input {
    constructor() {
      this.cfg = Object.assign({}, DEFAULT);
      try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) Object.assign(this.cfg, s); } catch (e) { /* 저장소 없음 */ }
      // 이전 버전이 자동으로 저장한 RC 매핑의 임의 스위치 지정 제거 (자동 설정으로 만든 것은 유지)
      for (const id in this.cfg.maps || {}) { const m = this.cfg.maps[id]; if (m && m.kind === 'rc' && !m.wizard && m.sw) m.sw = { mode: null, arm: null, call: null }; }
      if (this.cfg.map && this.cfg.map.kind === 'rc' && !this.cfg.map.wizard) this.cfg.map.sw = { mode: null, arm: null, call: null };
      this.keys = {}; this.kb = { thr: 0, yaw: 0, pitch: 0, roll: 0 };
      this.touch = { L: { x: 0, y: 0 }, R: { x: 0, y: 0 }, active: false };
      this.prevBtn = {}; this.prevSw = {}; this.events = [];
      this.pad = null; this.lastPadId = '';
      this.listeners();
    }
    save() { try { localStorage.setItem(KEY, JSON.stringify(this.cfg)); } catch (e) { /* 무시 */ } }
    listeners() {
      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
        const k = e.code; if (!this.keys[k]) this.onKeyPress(k, e);
        this.keys[k] = true;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
      });
      window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
      window.addEventListener('blur', () => { this.keys = {}; });
      window.addEventListener('gamepadconnected', (e) => { this.events.push({ type: 'padConnected', id: e.gamepad.id }); });
      window.addEventListener('gamepaddisconnected', (e) => { this.events.push({ type: 'padDisconnected', id: e.gamepad.id }); });
    }
    onKeyPress(k, e) {
      const map = { Space: 'armToggle', KeyG: 'modeToggle', KeyE: 'call', KeyC: 'cam', KeyR: 'reset', Escape: 'pause', KeyP: 'pause', KeyH: 'help', KeyV: 'aids', KeyB: 'pip', KeyT: 'test', Equal: 'zoomIn', NumpadAdd: 'zoomIn', Minus: 'zoomOut', NumpadSubtract: 'zoomOut' };
      if (map[k]) this.events.push({ type: map[k], src: 'key' });
    }
    getPad() {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let best = null;
      for (const p of pads) { if (p && p.connected) { if (!best || p.axes.length > best.axes.length) best = p; } }
      this.pad = best;
      if (best && best.id !== this.lastPadId) {
        this.lastPadId = best.id;
        this.cfg.map = this.cfg.maps[best.id] || this.defaultMap(best);
      }
      return best;
    }
    // 장치 종류에 맞는 기본 매핑
    defaultMap(p) {
      const std = p.mapping === 'standard';
      if (std) {
        // 게임패드: 모드2 = 왼쪽 스틱 스로틀/러더, 오른쪽 스틱 엘리베이터/에일러론
        const m2 = this.cfg.stickMode === 2;
        return {
          id: p.id, kind: 'gamepad', spring: true,
          axes: m2 ? { thr: { i: 1, inv: true }, yaw: { i: 0 }, pitch: { i: 3, inv: true }, roll: { i: 2 } }
                   : { thr: { i: 3, inv: true }, yaw: { i: 0 }, pitch: { i: 1, inv: true }, roll: { i: 2 } },
          sw: { arm: { kind: 'btn', i: 0 }, mode: { kind: 'btn', i: 2 }, call: { kind: 'btn', i: 3 }, cam: { kind: 'btn', i: 1 }, pause: { kind: 'btn', i: 9 }, reset: { kind: 'btn', i: 8 } },
        };
      }
      // RC 송신기 조이스틱 모드 (EdgeTX/OpenTX 기본: AETR 순서, 스틱 모드는 송신기에서 처리)
      return {
        id: p.id, kind: 'rc', spring: false,
        axes: { roll: { i: 0 }, pitch: { i: 1 }, thr: { i: 2 }, yaw: { i: 3 } }, auto: true,
        sw: { mode: null, arm: null, call: null }, // 스위치는 ‘조종기 설정 → 자동 설정’에서 지정 (임의 지정 시 자세 모드로 고정되는 문제)
      };
    }
    setStickMode(m) {
      this.cfg.stickMode = m;
      if (this.pad && this.cfg.map && this.cfg.map.kind === 'gamepad' && !this.cfg.maps[this.pad.id]) this.cfg.map = this.defaultMap(this.pad);
      this.save();
    }
    readAxis(p, a) {
      if (!a || a.i == null || a.i >= p.axes.length) return 0;
      let v = p.axes[a.i];
      if (a.min != null && a.max != null) {
        const ctr = a.ctr != null ? a.ctr : (a.min + a.max) / 2;
        v = v >= ctr ? (v - ctr) / Math.max(1e-3, a.max - ctr) : (v - ctr) / Math.max(1e-3, ctr - a.min);
      }
      if (a.inv) v = -v;
      return U.clamp(v, -1, 1);
    }
    shape(v, isThr) {
      const dz = this.cfg.deadzone; const a = Math.abs(v);
      if (a < dz) return 0;
      let x = (a - dz) / (1 - dz); const e = isThr ? 0 : this.cfg.expo;
      x = (1 - e) * x + e * x * x * x;
      return Math.sign(v) * x;
    }
    swState(p, sw) {
      if (!sw) return null;
      if (sw.kind === 'btn') return p.buttons[sw.i] ? p.buttons[sw.i].pressed : false;
      if (sw.kind === 'axis') { const v = p.axes[sw.i] || 0; return sw.atti > 0 ? v > 0.3 : v < -0.3; }
      return null;
    }
    // 매 프레임 호출
    poll(dt) {
      const out = { thr: 0, yaw: 0, pitch: 0, roll: 0, src: 'keyboard', modeSwitch: null };
      const p = this.getPad();
      // 키보드 (모드1/2)
      const K = this.keys, m2 = this.cfg.stickMode === 2;
      const full = K.ShiftLeft || K.ShiftRight ? 1 : 0.55;
      const want = {
        thr: m2 ? (K.KeyW ? 1 : K.KeyS ? -1 : 0) : (K.ArrowUp ? 1 : K.ArrowDown ? -1 : 0),
        yaw: (K.KeyD ? 1 : K.KeyA ? -1 : 0),
        pitch: m2 ? (K.ArrowUp ? 1 : K.ArrowDown ? -1 : 0) : (K.KeyW ? 1 : K.KeyS ? -1 : 0),
        roll: (K.ArrowRight ? 1 : K.ArrowLeft ? -1 : 0),
      };
      for (const k in want) {
        const tgt = want[k] * (k === 'thr' ? Math.max(full, 0.7) : full);
        const rate = tgt === 0 ? 5 : 2.4;
        this.kb[k] += U.clamp(tgt - this.kb[k], -rate * dt, rate * dt);
      }
      let used = Object.values(this.kb).some((v) => Math.abs(v) > 0.01);
      if (used) Object.assign(out, this.kb);
      // 터치
      if (this.touch.active) {
        const L = this.touch.L, R = this.touch.R;
        const t = m2 ? { thr: -L.y, yaw: L.x, pitch: -R.y, roll: R.x } : { thr: -R.y, yaw: L.x, pitch: -L.y, roll: R.x };
        if (Object.values(t).some((v) => Math.abs(v) > 0.02)) { Object.assign(out, t); out.src = 'touch'; used = true; }
      }
      // 조종기
      if (p && this.cfg.map) {
        if (this.cfg.map.auto) this.autoDetect(p, this.cfg.map);
        const m = this.cfg.map, ax = m.axes;
        const g = { thr: this.shape(this.readAxis(p, ax.thr), true), yaw: this.shape(this.readAxis(p, ax.yaw)), pitch: this.shape(this.readAxis(p, ax.pitch)), roll: this.shape(this.readAxis(p, ax.roll)) };
        const active = Object.values(g).some((v) => Math.abs(v) > 0.05) || m.kind === 'rc';
        if (active && !used) { Object.assign(out, g); out.src = m.kind === 'rc' ? 'rc' : 'gamepad'; }
        // 스위치·버튼
        const sw = m.sw || {};
        for (const name of ['arm', 'call', 'cam', 'pause', 'reset']) {
          const s = this.swState(p, sw[name]); if (s == null) continue;
          if (s && !this.prevSw[name]) this.events.push({ type: name === 'arm' ? 'armToggle' : name, src: 'pad' });
          this.prevSw[name] = s;
        }
        if (sw.mode) {
          const s = this.swState(p, sw.mode);
          if (sw.mode.kind === 'axis') { out.modeSwitch = s ? 'ATTI' : 'GPS'; }
          else { if (s && !this.prevSw.mode) this.events.push({ type: 'modeToggle', src: 'pad' }); this.prevSw.mode = s; }
        }
      }
      this.state = out;
      return out;
    }
    drain() { const e = this.events; this.events = []; return e; }

    // RC 송신기 자동 인식: 스틱 4개 중 끝에 머물러 있는 축 = 스로틀(스프링 없음, 보통 최저 위치)
    // 송신기마다 채널 순서(AETR·TAER)와 방향이 달라서, 처음 연결될 때 한 번 판단합니다.
    autoDetect(p, m) {
      const n = Math.min(4, p.axes.length); if (n < 4) return;
      const v = Array.from(p.axes).slice(0, 4);
      const ends = v.map((x, i) => [i, x]).filter(([, x]) => Math.abs(x) > 0.85);
      const mids = v.filter((x) => Math.abs(x) < 0.4).length;
      if (ends.length !== 1 || mids < 3) return;           // 스로틀만 끝에 있고 나머지는 가운데일 때만
      const [ti, tv] = ends[0];
      const rest = [0, 1, 2, 3].filter((i) => i !== ti);    // 남은 축은 순서대로 에일러론·엘리베이터·러더
      m.axes = { thr: { i: ti, inv: tv > 0 }, roll: { i: rest[0] }, pitch: { i: rest[1] }, yaw: { i: rest[2] } };
      m.auto = false;
      this.events.push({ type: 'rcAuto', thr: ti, inv: tv > 0 });
      this.cfg.maps[m.id] = m; this.save();
    }

    // ── 조종기 설정 마법사: 축 감지 ──
    snapshotAxes() { const p = this.getPad(); return p ? Array.from(p.axes) : []; }
    snapshotButtons() { const p = this.getPad(); return p ? p.buttons.map((b) => b.pressed) : []; }
  }

  DS.Input = Input;
})(globalThis.DS = globalThis.DS || {});
