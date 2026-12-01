/* 시범 비행(자동 조종) — 각 기동을 기준대로 비행하는 모범 조종 입력을 만듭니다.
 * 앱의 '시범 비행 보기'와 채점 로직 자동 검증에 함께 쓰입니다.
 */
(function (DS) {
  'use strict';
  const { U, FIELD, TOL } = DS; const P = FIELD.pts;

  class Autopilot {
    constructor(opt) {
      opt = opt || {};
      this.cruise = opt.cruise || 1.4; this.side = opt.side || -1;
      this.iv = { x: 0, z: 0 }; this.seqT = 0; this.key = null; this.called = false;
      this.fault = opt.fault || null; // 테스트용 실수 주입
    }
    // 원하는 월드 속도/고도/기수 → 스틱
    stick(d, drone, vd, yT, hT, dt, yawFF) {
      const p = drone.p, s = drone;
      const n = U.nose(s.yaw);
      const toBody = (x, z) => ({ f: x * n.x + z * n.z, r: x * n.z - z * n.x });
      let pitch, roll;
      if (s.mode === 'GPS') {
        const b = toBody(vd.x, vd.z); pitch = b.f / p.vmax; roll = b.r / p.vmax;
      } else {
        const ex = vd.x - s.vel.x, ez = vd.z - s.vel.z;
        this.iv.x = U.clamp(this.iv.x + ex * dt * 0.8, -3, 3); this.iv.z = U.clamp(this.iv.z + ez * dt * 0.8, -3, 3);
        const dg = DS.drag(p, s.vel.x, s.vel.z);
        const ax = 2.2 * ex + dg.x + this.iv.x, az = 2.2 * ez + dg.z + this.iv.z;
        const b = toBody(ax, az);
        pitch = U.deg(Math.atan(b.f / 9.81)) / p.tiltMax; roll = U.deg(Math.atan(b.r / 9.81)) / p.tiltMax;
      }
      let vy = yT == null ? 0 : U.clamp(1.6 * (yT - s.pos.y), -1.2, 1.2);
      if (d && d.vy != null) vy = d.vy;
      const thr = vy >= 0 ? vy / p.climb : vy / p.descend;
      let yr = 0;
      if (hT != null) yr = U.clamp(2.5 * U.angDiff(hT, s.yaw), -45, 45) + (yawFF || 0);
      return { thr: U.clamp(thr, -1, 1), yaw: U.clamp(yr / p.yawRate, -1, 1), pitch: U.clamp(pitch, -1, 1), roll: U.clamp(roll, -1, 1) };
    }
    hold(drone, x, z, y, h, dt) {
      const vd = { x: U.clamp(1.2 * (x - drone.pos.x), -1.5, 1.5), z: U.clamp(1.2 * (z - drone.pos.z), -1.5, 1.5) };
      return this.stick(null, drone, vd, y, h, dt);
    }
    goTo(drone, x, z, y, h, dt, speed, stopAtEnd) {
      const dx = x - drone.pos.x, dz = z - drone.pos.z, d = Math.hypot(dx, dz);
      let sp = speed || this.cruise;
      if (stopAtEnd !== false) sp = Math.min(sp, Math.sqrt(2 * 0.9 * Math.max(d - 0.05, 0)) + 0.05, 1.2 * d);
      const vd = d > 1e-3 ? { x: dx / d * sp, z: dz / d * sp } : { x: 0, z: 0 };
      return this.stick(null, drone, vd, y, h, dt);
    }

    // 세션 상태를 보고 다음 조종 입력을 정함
    control(dt, drone, ses) {
      const act = { arm: false, mode: null, call: false };
      const ctx = ses.ctx, s = drone;
      let st = ses.current; let inp = { thr: 0, yaw: 0, pitch: 0, roll: 0 };
      if (!st) return { inp, act };
      let k = st; // 현재 단계 키
      // 호버링이 충분하면 다음 단계로 넘어감
      if (st.type === 'hover' && ses.phase === 'maneuver') {
        const run = ses.run; const holdFor = st.min + 0.6 + (this.fault === 'shortHover' ? -st.min + 1.5 : 0);
        if (st.t >= holdFor) {
          let nxt = run.steps[run.i + 1];
          if (run.variants && run.side === 0 && run.variants['-1'][run.i + 1] && run.variants['-1'][run.i + 1].decides) nxt = run.variants[String((this.fault === 'wrongSide' ? -1 : 1) * (run.pref || this.side))][run.i + 1];
          if (nxt) k = nxt;
        }
        if (k === st) { const hx = st.o.zone ? st.ref0.x : st.cx, hz = st.o.zone ? st.ref0.z : st.cz; return { inp: this.hold(s, hx, hz, st.altT, st.hdg, dt), act }; }
      }
      if (k !== this.key) { this.key = k; this.seqT = 0; this.called = false; }
      this.seqT += dt;
      const o = k.o || {}; const ref = ctx.ref;

      switch (k.type) {
        case 'climb': {
          if (o.mode && s.mode !== o.mode) act.mode = o.mode;
          if (!s.armed) { act.arm = true; break; }
          const goal = o.band === 'ref' ? ref : 4.0;
          const at = o.at;
          const vy = s.pos.y < goal - 0.6 ? 1.1 : U.clamp(1.6 * (goal - s.pos.y), -0.5, 1.1);
          inp = this.stick({ vy }, s, { x: U.clamp(1.2 * (at.x - s.pos.x), -1, 1), z: U.clamp(1.2 * (at.z - s.pos.z), -1, 1) }, null, 0, dt);
          if (this.fault === 'climbStop' && s.pos.y > 1.5 && s.pos.y < 2 && this.seqT < 9) inp.thr = 0;
          break;
        }
        case 'postcheck': {
          const seq = [['pitch', 1], ['pitch', -1], ['roll', -1], ['roll', 1], ['yaw', -1], ['yaw', 1]]; // 전·후·좌·우·좌러더·우러더
          const i = Math.floor(this.seqT / 0.7);
          inp = this.hold(s, o.at.x, o.at.z, ref, 0, dt);
          if (i < seq.length && (this.seqT % 0.7) < 0.35) inp[seq[i][0]] = 0.3 * seq[i][1];
          break;
        }
        case 'move': {
          const g = k.geom(ctx, k === st ? null : null);
          const x0 = k === st ? st.x0 : g.x0, z0 = k === st ? st.z0 : g.z0;
          const dx = s.pos.x - x0, dz = s.pos.z - z0;
          const p = dx * g.ux + dz * g.uz, lat = -dx * g.uz + dz * g.ux;
          const rem = (k === st ? st.L : g.L) - p;
          let sp = this.cruise;
          if (!o.pass) sp = Math.min(sp, Math.sqrt(2 * 0.55 * Math.max(rem - 0.25, 0)) + 0.03);
          if (this.fault === 'midStop') {
            this.ms = this.ms || { n: 0, until: 0, t: 0 }; this.ms.t += dt;
            if ((this.ms.n === 0 && p > 3) || (this.ms.n === 1 && p > 9)) { this.ms.n++; this.ms.until = this.ms.t + 2.2; }
            if (this.ms.t < this.ms.until) sp = 0;
          }
          if (this.fault === 'speedup' && p > 4) sp = this.cruise * 2.2;
          const corr = -1.2 * lat;
          const vd = { x: g.ux * sp + (-g.uz) * corr, z: g.uz * sp + g.ux * corr };
          const yexp = g.y0 + g.slope * U.clamp(p + (o.pass ? 0.4 : 0.6), 0, g.L);
          const vy = g.vert ? sp * g.slope + 1.4 * (yexp - s.pos.y) : null;
          inp = this.stick(vy != null ? { vy: U.clamp(vy, -2, 2) } : null, s, vd, g.y0 + g.slope * U.clamp(p, 0, g.L), o.hdg || 0, dt);
          break;
        }
        case 'rotate': {
          const err = U.angDiff(o.to, s.yaw);
          const cum = k === st ? st.cum : 0, total = k.total || 90;
          let yr = o.dir * U.clamp(30 + 0 * cum, 0, 30);
          if (Math.abs(err) < 40 && (cum > total - 45 || k !== st)) yr = U.clamp(1.8 * err, -30, 30);
          if (k !== st) yr = o.dir * 30;
          inp = this.hold(s, o.at.x, o.at.z, ref + (o.dy || 0), null, dt);
          inp.yaw = U.clamp(yr / s.p.yawRate, -1, 1);
          break;
        }
        case 'arc': {
          const c = o.c, r = o.r, dir = o.dir;
          const phi = Math.atan2((s.pos.x - c.x) * dir, -(s.pos.z - c.z));
          const done = k === st ? st.phi : 0;
          const t = { x: Math.cos(phi) * dir, z: Math.sin(phi) };
          const rad = Math.hypot(s.pos.x - c.x, s.pos.z - c.z) - r;
          const nrm = { x: (s.pos.x - c.x) / (r + rad), z: (s.pos.z - c.z) / (r + rad) };
          let sp = this.cruise;
          if (k === st && done > 300) { const rem = U.rad(360 - done) * r; sp = Math.min(sp, Math.sqrt(2 * 0.8 * Math.max(rem - 0.05, 0)) + 0.04); }
          const vd = { x: t.x * sp - nrm.x * 1.2 * rad, z: t.z * sp - nrm.z * 1.2 * rad };
          const hT = U.headingOf(t.x, t.z) + dir * 3;
          inp = this.stick(null, s, vd, ref + (o.dy || 0), hT, dt, U.deg(sp / r) * dir);
          break;
        }
        case 'land': {
          const pad = o.pad;
          if (s.onGround) { inp = { thr: -1, yaw: 0, pitch: 0, roll: 0 }; break; }
          const vy = s.pos.y > 1.2 ? -0.9 : -0.45;
          inp = this.stick({ vy }, s, { x: U.clamp(1.2 * (pad.x - s.pos.x), -1, 1), z: U.clamp(1.2 * (pad.z - s.pos.z), -1, 1) }, null, o.hdg || 0, dt);
          break;
        }
        case 'climbBy': {
          inp = this.stick({ vy: s.pos.y < ref + o.by + 0.2 ? 0.9 : U.clamp(1.6 * (ref + o.by + 0.5 - s.pos.y), -0.3, 0.9) }, s, { x: U.clamp(1.2 * (o.at.x - s.pos.x), -1, 1), z: U.clamp(1.2 * (o.at.z - s.pos.z), -1, 1) }, null, 0, dt);
          break;
        }
        case 'call': {
          if (!this.called) { act.call = true; this.called = true; }
          // 강하 시작
          inp = this.emergency(s, dt, ses);
          break;
        }
        case 'emergency': {
          if (s.onGround) { inp = { thr: -1, yaw: 0, pitch: 0, roll: 0 }; break; }
          inp = this.emergency(s, dt, ses);
          break;
        }
        case 'mode': { act.mode = o.want; break; }
        case 'transit': {
          if (o.needGPS && s.mode !== 'GPS') { act.mode = 'GPS'; break; }
          const t = k.target ? k.target(s, ctx) : o.to;
          let tg = t;
          if (o.to === 'BD') tg = this.side < 0 ? P.B : P.D;
          if (s.onGround) { if (!s.armed) { act.arm = true; break; } inp = this.stick({ vy: 1.0 }, s, { x: 0, z: 0 }, null, 0, dt); break; }
          if (s.pos.y < ref - 0.8 && Math.hypot(tg.x - s.pos.x, tg.z - s.pos.z) > 1) { inp = this.stick({ vy: 1.0 }, s, { x: 0, z: 0 }, null, 0, dt); break; }
          inp = this.goTo(s, tg.x, tg.z, ref, o.hdg || 0, dt, 1.5);
          break;
        }
        case 'hover': inp = this.hold(s, k.cx, k.cz, k.altT, k.hdg, dt); break;
      }
      return { inp, act };
    }
    emergency(s, dt, ses) {
      const F = this.side < 0 ? P.FL : P.FR;
      const dx = F.x - s.pos.x, dz = F.z - s.pos.z, dh = Math.hypot(dx, dz);
      const c = ses.run && ses.run.callAt ? ses.run.callAt : { x: s.pos.x, z: s.pos.z, y: s.pos.y };
      // 경로 방향(구호 지점 → F) 유지
      let ux = F.x - c.x, uz = F.z - c.z; const L = Math.hypot(ux, uz) || 1; ux /= L; uz /= L;
      const lat = -(s.pos.x - c.x) * uz + (s.pos.z - c.z) * ux;
      let vh = this.fault === 'slowEmerg' ? 1.0 : 2.6;
      if (dh < 2.5) vh = Math.max(0.6, dh * 0.9);
      const tt = dh / vh;
      let vy = -Math.min(s.p.descend * 0.95, Math.max(this.fault === 'slowEmerg' ? 0.3 : 0.9, s.pos.y / Math.max(tt, 0.3)));
      if (s.pos.y < 0.8) vy = -1.0;
      const corr = -1.5 * lat;
      const vd = { x: ux * vh + (-uz) * corr, z: uz * vh + ux * corr };
      if (dh < 0.3) { vd.x = dx; vd.z = dz; }
      return this.stick({ vy }, s, vd, null, 0, dt);
    }
  }

  DS.Autopilot = Autopilot;
})(globalThis.DS = globalThis.DS || {});
