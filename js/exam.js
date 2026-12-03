/* 드론 조종자 실기 시뮬레이터 — 기동 정의와 실시간 채점
 * 세부평가기준(무인멀티콥터 1종·2종)의 공동사항과 평가 기동을 그대로 옮겼습니다.
 */
(function (DS) {
  'use strict';
  const { FIELD, TOL, U } = DS;
  const P = FIELD.pts;
  const f1 = (v) => U.fmt(v, 1);
  const NAME = { H: '이착륙장(H)', A: 'A', B: 'B', C: 'C', D: 'D', E: 'E', FL: '비상착륙장(F)', FR: '비상착륙장(F)' };
  const ptName = (p) => { for (const k in P) if (P[k] === p || (p && Math.abs(P[k].x - p.x) < 0.01 && Math.abs(P[k].z - p.z) < 0.01)) return NAME[k] || k; return '지점'; };
  const hdgName = (h) => (h === 0 ? '기수 전방' : h === -90 ? '기수 좌측(90°)' : h === 90 ? '기수 우측(90°)' : `기수 ${h}°`);

  // ── 멈춤 판정 (공동사항: 기동흐름) ─────────────────────────────────────
  class StopTracker {
    constructor() { this.count = 0; this.t = 0; this.reg = false; this.on = false; }
    // stopped: 이번 프레임 멈춤 여부 (히스테리시스는 호출 측 속도 기준으로)
    update(dt, speed, lo = 0.25, hi = 0.4) {
      if (!this.on && speed < lo) this.on = true;
      else if (this.on && speed > hi) this.on = false;
      if (this.on) {
        this.t += dt;
        if (!this.reg && this.t >= 0.35) { this.reg = true; this.count++; if (this.count >= TOL.stopCount) return `기동 중 멈춤 ${this.count}회 (3초 미만 멈춤 2회 이상)`; }
        if (this.t >= TOL.stopLong) return `기동 중 ${f1(this.t)}초 멈춤 (3초 이상 멈춤)`;
      } else { this.t = 0; this.reg = false; }
      return null;
    }
    reset() { this.on = false; this.t = 0; this.reg = false; }
  }

  // ── 공통 허용범위 검사 ───────────────────────────────────────────────
  function trackMax(run, k, v) { const a = Math.abs(v); if (a > (run.max[k] || 0)) { run.max[k] = a; run.maxAt[k] = run.step ? run.step.text : ''; } }
  const note = (ctx, t) => { if (ctx.run && !ctx.run.notes.includes(t)) ctx.run.notes.push(t); };
  // 이탈 판정은 기체 중심이 아니라 본체(스키드) 바깥 끝 기준: 스키드가 조금이라도 허용범위 안에 걸쳐 있으면 이탈 아님
  // dir 방향(월드, 단위벡터)으로 스키드가 중심에서 뻗어 있는 길이
  function skidExt(s, ux, uz) {
    const sk = s.skid || { x: 0, z: 0 }; const n = U.nose(s.yaw || 0);
    return Math.abs(ux * n.x + uz * n.z) * sk.z + Math.abs(ux * n.z - uz * n.x) * sk.x;
  }
  const beyond = (off, ext) => Math.max(0, Math.abs(off) - ext);
  function boxCheck(ctx, s, cx, cz, hx, hz, altT, hdgT, hdgTol) {
    const L = ctx.live, dx0 = s.x - cx, dz0 = s.z - cz;
    const dx = beyond(dx0, skidExt(s, 1, 0)), dz = beyond(dz0, skidExt(s, 0, 1));
    L.posErr = Math.max(Math.abs(dx) / hx, Math.abs(dz) / hz) * TOL.pos;
    L.posLim = TOL.pos;
    trackMax(ctx.run, 'pos', L.posErr);
    if (altT != null) { L.altErr = s.y - altT; L.altLim = TOL.alt; trackMax(ctx.run, 'alt', L.altErr); } else { L.altErr = null; }
    if (hdgT != null) { L.hdgErr = U.angDiff(s.yaw, hdgT); L.hdgLim = hdgTol || TOL.hdg; trackMax(ctx.run, 'hdg', L.hdgErr); } else { L.hdgErr = null; }
    if (Math.abs(dx) > hx || Math.abs(dz) > hz) return `위치 이탈: 스키드 기준 ${f1(Math.max(Math.abs(dx), Math.abs(dz)))}m (허용 ±${f1(Math.max(hx, hz))}m)`;
    if (altT != null && Math.abs(s.y - altT) > TOL.alt) return `고도 ${s.y > altT ? '상승' : '하강'} ${f1(Math.abs(s.y - altT))}m (허용 ±0.5m)`;
    if (hdgT != null && Math.abs(L.hdgErr) > (hdgTol || TOL.hdg)) return `기수방향 편향 ${Math.round(Math.abs(L.hdgErr))}° (허용 ±${hdgTol || TOL.hdg}°)`;
    return null;
  }
  const altOf = (ctx, dy) => ctx.ref + (dy || 0);

  // ── 기동 단계(스텝) ─────────────────────────────────────────────────
  // update() 반환: null = 진행 중, true = 완료, 문자열 = 불만족(U) 사유
  function hover(o) {
    return {
      type: 'hover', o, decides: false,
      text: o.text || `${ptName(o.at)} 정지 호버링 (${o.min || TOL.hover}초 이상)`,
      begin(s, ctx) {
        this.cx = o.at === 'arrival' ? s.x : o.at.x; this.cz = o.at === 'arrival' ? s.z : o.at.z;
        if (o.zone) { this.cx = o.zone.x; this.cz = o.zone.z; }
        this.hx = o.zone ? o.zone.hx : TOL.pos; this.hz = o.zone ? o.zone.hz : TOL.pos;
        this.altT = o.dy === 'arrival' ? s.y : altOf(ctx, o.dy);
        this.hdg = o.hdg || 0; this.min = o.min || TOL.hover;
        if (ctx.quickHold) { this.min = TOL.quickHold; this.text = this.text.replace(/\s*\(\d+초 이상\)/, ''); }   // 비행 테스트: 정지 동작만 확인하면 다음 기동
        this.t = (o.inherit && ctx.carryHover != null) ? ctx.carryHover : 0;
        if (this.lead) this.t = this.min;   // 준비 단계: 정지 시간을 요구하지 않고, 조작을 시작하면 바로 다음 단계
        this.ref0 = o.zone ? { x: s.x, y: this.altT, z: s.z } : { x: this.cx, y: this.altT, z: this.cz };
        ctx.carryHover = null;
      },
      update(dt, s, ctx) {
        const still = s.sh < 0.3 && Math.abs(s.vy) < 0.25 && Math.abs(s.yawRate) < 8;
        this.t += (ctx.quickHold && !still) ? 0 : dt; ctx.live.hoverT = this.t; ctx.live.hoverReq = this.min;
        if (this.lead) return null;        // 조작 시작 전에는 평가하지 않음
        return boxCheck(ctx, s, this.cx, this.cz, this.hx, this.hz, this.altT, this.hdg);
      },
      startCheck() { return false; },
    };
  }

  function move(o) {
    const st = {
      type: 'move', o, decides: !!o.decides,
      text: o.text || `${ptName(o.from)} → ${ptName(o.to)} ${o.pass ? '통과' : '이동'} (${hdgName(o.hdg || 0)})`,
      geom(ctx, s) {
        let x0 = o.from.x, z0 = o.from.z;
        const x1 = o.to.x, z1 = o.to.z;
        let ux = x1 - x0, uz = z1 - z0; const Ln = Math.hypot(ux, uz); ux /= Ln; uz /= Ln;
        if (o.fromArrival && s) { const p = (s.x - x0) * ux + (s.z - z0) * uz; x0 += ux * p; z0 += uz * p; }
        const L = (x1 - x0) * ux + (z1 - z0) * uz;
        const y0 = altOf(ctx, o.from.dy), y1 = altOf(ctx, o.to.dy);
        const slope = (y1 - y0) / Ln;
        return { x0, z0, ux, uz, L, y0, y1, slope, vert: Math.abs(y1 - y0) > 0.01, cosA: 1 / Math.sqrt(1 + slope * slope) };
      },
      begin(s, ctx) { Object.assign(this, this.geom(ctx, s)); this.hdg = o.hdg || 0; this.along = o.alongTol || TOL.pos; },
      along3(s, g) { return (s.vx * g.ux + s.vz * g.uz + s.vy * g.slope) * g.cosA; },
      // 호버링 기준점에서 다음 경로 쪽으로 0.3m 이상 + 0.35m/s 이상 움직이면 기동 시작으로 봄
      startCheck(s, ev, ctx, h) {
        const g = this.geom(ctx, null); if (this.along3(s, g) <= 0.25) return false;
        const c = h ? h.ref0 : { x: g.x0, z: g.z0, y: g.y0 };
        return ((s.x - c.x) * g.ux + (s.z - c.z) * g.uz + (s.y - c.y) * g.slope) * g.cosA > 0.3;
      },
      update(dt, s, ctx) {
        const L = ctx.live;
        const dx = s.x - this.x0, dz = s.z - this.z0;
        const p = dx * this.ux + dz * this.uz;
        const lat = beyond(-dx * this.uz + dz * this.ux, skidExt(s, -this.uz, this.ux));
        const yexp = this.y0 + this.slope * U.clamp(p, 0, this.L);
        const vErr = (s.y - yexp) * (this.vert ? this.cosA : 1);
        const vTol = this.vert ? TOL.diag : TOL.alt;
        L.posErr = Math.abs(lat); L.posLim = TOL.pos; trackMax(ctx.run, 'pos', lat);
        L.altErr = vErr; L.altLim = vTol; trackMax(ctx.run, 'alt', vErr);
        L.hdgErr = U.angDiff(s.yaw, this.hdg); L.hdgLim = TOL.hdg; trackMax(ctx.run, 'hdg', L.hdgErr);
        L.progress = U.clamp(p / this.L, 0, 1.2); L.hoverT = null;
        if (Math.abs(lat) > TOL.pos) return `경로 이탈: 스키드 기준 ${f1(Math.abs(lat))}m (허용 ±${f1(TOL.pos)}m)`;
        if (Math.abs(vErr) > vTol) return this.vert ? `대각선 경로 이탈 ${f1(Math.abs(vErr))}m (허용 1.0m)` : `고도 ${vErr > 0 ? '상승' : '하강'} ${f1(Math.abs(vErr))}m (허용 ±0.5m)`;
        if (Math.abs(L.hdgErr) > TOL.hdg) return `기수방향 편향 ${Math.round(Math.abs(L.hdgErr))}° (허용 ±15°)`;
        if (p < -TOL.pos) return '진행 방향 반대로 이동 (경로 이탈)';
        if (p > this.L + this.along) return `${ptName(o.to)} 지점 초과 ${f1(p - this.L)}m (허용 ${f1(this.along)}m)`;
        const sp = this.vert ? s.s3 : s.sh;
        if (!this.vert && sp > 0.3) { ctx.norm.d += sp * dt; ctx.norm.t += dt; }
        const inZone = p >= this.L - this.along;
        if (p > 1.5 && p < this.L - 2) { this.sN = (this.sN || 0) + 1; this.sS = (this.sS || 0) + sp; this.sQ = (this.sQ || 0) + sp * sp; }
        const fin = () => { if (this.sN > 90) { const m = this.sS / this.sN, sd = Math.sqrt(Math.max(0, this.sQ / this.sN - m * m)); if (m > 0 && sd / m > 0.3) note(ctx, `‘${this.text}’ 구간 속도 변화 큼 (변동 ${Math.round(sd / m * 100)}%) — 일정한 속도로 이동`); } if (!o.pass && p > this.L + this.along * 0.6) note(ctx, `${ptName(o.to)} 지점을 ${f1(p - this.L)}m 지나쳐 정지 — 허용 ${f1(this.along)}m에 근접`); return true; };
        if (o.pass) { if (p >= this.L - TOL.pos) return fin(); }
        else if (inZone && s.s3 < 0.3) return fin();
        if (!inZone || o.pass) { const r = ctx.stops.update(dt, sp); L.stops = ctx.stops.count; if (r) return r; }
        return null;
      },
    };
    return st;
  }

  function rotate(o) {
    const total = (((o.to - o.from) * o.dir) % 360 + 360) % 360 || 360;
    return {
      type: 'rotate', o, decides: !!o.decides,
      text: o.text || `${o.dir < 0 ? '좌' : '우'}로 ${total}° 회전`,
      begin(s, ctx) { this.cum = 0; this.cx = o.at.x; this.cz = o.at.z; this.altT = altOf(ctx, o.dy); this.total = total; },
      startCheck(s, ev, ctx, h) { return s.yawRate * o.dir > 6 && U.angDiff(s.yaw, h ? h.hdg : o.from) * o.dir > 4; },
      update(dt, s, ctx) {
        this.cum += s.yawRate * dt * o.dir;
        const r = boxCheck(ctx, s, this.cx, this.cz, TOL.pos, TOL.pos, this.altT, null);
        if (r) return r;
        const err = U.angDiff(s.yaw, o.to); const L = ctx.live;
        L.hdgErr = err; L.hdgLim = TOL.hdg; L.progress = U.clamp(this.cum / this.total, 0, 1.2); L.hoverT = null;
        if (this.cum < -12) return '회전 방향 오류';
        if (o.forbidFace !== false && Math.abs(s.yaw) > 105) return '대면비행: 기수가 조종자 쪽을 향함';
        if (this.cum > this.total + TOL.hdg) return `회전 과다 ${Math.round(this.cum - this.total)}° (허용 ±15°)`;
        if (Math.abs(err) <= TOL.hdg && Math.abs(s.yawRate) < 8 && this.cum > this.total - TOL.hdg) return true;
        const st = ctx.stops.update(dt, Math.abs(s.yawRate), 5, 9); L.stops = ctx.stops.count; if (st) return st.replace('기동 중', '회전 중');
        return null;
      },
    };
  }

  function arc(o) {
    const c = o.c, r = o.r, dir = o.dir, endTol = U.deg(TOL.pos / r);
    const ang = (s) => U.deg(Math.atan2((s.x - c.x) * dir, -(s.z - c.z)));
    const tan = (phiDeg) => { const ph = U.rad(phiDeg); return { x: Math.cos(ph) * dir, z: Math.sin(ph) }; };
    const wpts = dir < 0 ? [[90, 'B'], [180, 'C'], [270, 'D']] : [[90, 'D'], [180, 'C'], [270, 'B']];
    return {
      type: 'arc', o, decides: !!o.decides,
      text: o.text || `A 중심 반경 7.5m 원주비행 (H→${wpts[0][1]}→C→${wpts[2][1]}→H, 기수는 진행 방향)`,
      begin(s, ctx) { this.phi = ang(s); this.prev = this.phi; this.altT = altOf(ctx, o.dy); this.wp = 0; },
      startCheck(s, ev, ctx, h) { const t = tan(ang(s)); return s.vx * t.x + s.vz * t.z > 0.35 && (s.x - (h ? h.cx : c.x)) * dir > 0.3; },
      update(dt, s, ctx) {
        const a = ang(s); this.phi += U.angDiff(a, this.prev); this.prev = a;
        const L = ctx.live;
        const rr = Math.hypot(s.x - c.x, s.z - c.z) || 1e-6; const rad = beyond(rr - r, skidExt(s, (s.x - c.x) / rr, (s.z - c.z) / rr)) * Math.sign(rr - r);
        const t = tan(this.phi); const hT = U.headingOf(t.x, t.z);
        L.posErr = Math.abs(rad); L.posLim = TOL.pos; trackMax(ctx.run, 'pos', rad);
        L.altErr = s.y - this.altT; L.altLim = TOL.alt; trackMax(ctx.run, 'alt', L.altErr);
        L.hdgErr = U.angDiff(s.yaw, hT); L.hdgLim = TOL.hdg; trackMax(ctx.run, 'hdg', L.hdgErr);
        L.progress = U.clamp(this.phi / 360, 0, 1.2); L.hoverT = null;
        L.target = hT;
        if (Math.abs(rad) > TOL.pos) return `원주 경로 이탈: 스키드 기준 ${f1(Math.abs(rad))}m (허용 ±${f1(TOL.pos)}m)`;
        if (Math.abs(L.altErr) > TOL.alt) return `고도 ${L.altErr > 0 ? '상승' : '하강'} ${f1(Math.abs(L.altErr))}m (허용 ±0.5m)`;
        if (Math.abs(L.hdgErr) > TOL.hdg) return `기수가 진행 방향과 불일치 ${Math.round(Math.abs(L.hdgErr))}° (허용 ±15°)`;
        if (this.phi < -10) return '원주 진행 방향 오류';
        while (this.wp < 3 && this.phi >= wpts[this.wp][0]) { ctx.live.passed = wpts[this.wp][1]; this.wp++; }
        if (this.phi > 360 + endTol) return `이착륙장(H) 지점 초과 (원주 ${Math.round(this.phi - 360)}° 더 진행)`;
        const atEnd = this.phi >= 360 - endTol;
        if (s.sh > 0.3) { ctx.norm.d += s.sh * dt; ctx.norm.t += dt; }
        if (atEnd && s.sh < 0.3) return true;
        if (!atEnd) { const st = ctx.stops.update(dt, s.sh); L.stops = ctx.stops.count; if (st) return st; }
        return null;
      },
    };
  }

  function climb(o) {
    return {
      type: 'climb', o, decides: false,
      text: o.text || `${ptName(o.at)}에서 수직 상승 → 기준 고도(${o.band === 'ref' ? '기준고도 ±0.5m' : '3~5m'})`,
      begin(s, ctx) { this.started = false; this.t = 0; this.cx = o.at.x; this.cz = o.at.z; },
      startCheck() { return false; },
      waiting(s) { return !this.started; },
      update(dt, s, ctx) {
        const L = ctx.live;
        const lo = o.band === 'ref' ? ctx.ref - TOL.alt : TOL.bandMin;
        const hi = o.band === 'ref' ? ctx.ref + TOL.alt : TOL.bandMax;
        L.band = [lo, hi]; L.hoverT = null;
        if (!this.started) {
          L.altErr = null; L.hdgErr = null; L.posErr = null;
          if (ctx.timeLimit && ctx.preT > TOL.takeoffLimit) return '시동 및 이륙 5분 초과';
          if (s.y > 0.15 && !s.onGround) {
            if (o.mode && s.mode !== o.mode) return o.mode === 'ATTI' ? '자세제어(ATTI) 모드 전환 없이 이륙' : 'GPS 모드로 이륙하지 않음';
            this.started = true; ctx.tookOff = true;
          } else return null;
        }
        this.t += dt;
        const r = boxCheck(ctx, s, this.cx, this.cz, TOL.pos, TOL.pos, null, o.hdg || 0);
        L.altErr = null; L.progress = U.clamp(s.y / lo, 0, 1);
        if (r) return r.startsWith('위치') ? '수직 상승하지 않음: ' + r : r;
        if (s.y > hi) return `상승 고도 초과 ${f1(s.y)}m (허용 최대 ${f1(hi)}m)`;
        if (s.y >= lo && Math.abs(s.vy) < 0.15) {
          const avg = s.y / this.t;
          if (avg < 0.3) return `상승 속도 너무 느림 (평균 ${U.fmt(avg, 2)} m/s)`;
          if (avg > 2.0) return `상승 속도 너무 빠름 (평균 ${U.fmt(avg, 2)} m/s)`;
          if (o.setRef) ctx.ref = U.clamp(s.y, TOL.refMin, TOL.refMax);
          if (avg < 0.45) note(ctx, `상승 속도가 다소 느림 (평균 ${U.fmt(avg, 2)} m/s)`); else if (avg > 1.7) note(ctx, `상승 속도가 다소 빠름 (평균 ${U.fmt(avg, 2)} m/s)`);
          if (o.setRef && (s.y < TOL.refMin || s.y > TOL.refMax)) note(ctx, `정지 고도 ${f1(s.y)}m — 기준 고도 선택 범위(3~5m) 밖, 허용범위 끝`);
          return true;
        }
        if (s.y < lo) { const st = ctx.stops.update(dt, Math.max(0, s.vy), 0.12, 0.25); L.stops = ctx.stops.count; if (st) return st.replace('기동 중', '상승 중'); }
        return null;
      },
    };
  }

  // 이륙 후 점검: 전진·후진·좌·우·좌러더·우러더 (ctx.postOrder 이면 이 순서대로만 인정)
  const PC_KEYS = ['p+', 'p-', 'r-', 'r+', 'y-', 'y+'];
  const PC_LABELS = ['전진', '후진', '좌', '우', '좌 러더', '우 러더'];
  function postcheck(o) {
    const keys = PC_KEYS;
    return {
      type: 'postcheck', o, decides: false,
      text: o.text || '이륙 후 점검: 전진 → 후진 → 좌 → 우 → 좌 러더 → 우 러더',
      begin(s, ctx) { this.done = {}; this.k = 0; this.centerT = 0; this.cx = o.at.x; this.cz = o.at.z; this.altT = ctx.ref; this.ordered = !!ctx.postOrder; },
      startCheck(s) { const i = s.inp; return Math.max(Math.abs(i.roll), Math.abs(i.pitch), Math.abs(i.yaw)) > 0.2; },
      liveText() { const n = keys.findIndex((k) => !this.done[k]); return n < 0 ? '이륙 후 점검 완료 — 스틱 중립' : `이륙 후 점검 — 다음: ${PC_LABELS[n]} (${n + 1}/6)`; },
      update(dt, s, ctx) {
        const i = s.inp, th = 0.2;
        const on = { 'p+': i.pitch > th, 'p-': i.pitch < -th, 'r-': i.roll < -th, 'r+': i.roll > th, 'y-': i.yaw < -th, 'y+': i.yaw > th };
        if (this.ordered) { const k = keys[this.k]; if (k && on[k]) { this.done[k] = 1; this.k++; } }
        else for (const k of keys) if (on[k]) this.done[k] = 1;
        ctx.live.checks = keys.map((k) => !!this.done[k]);
        ctx.live.hoverT = null;
        const r = boxCheck(ctx, s, this.cx, this.cz, TOL.pos, TOL.pos, this.altT, 0); if (r) return r;
        const all = keys.every((k) => this.done[k]);
        const centered = Math.max(Math.abs(i.roll), Math.abs(i.pitch), Math.abs(i.yaw)) < 0.1;
        if (all && centered) { this.centerT += dt; if (this.centerT > 0.4) return true; } else this.centerT = 0;
        return null;
      },
    };
  }

  function land(o) {
    return {
      type: 'land', o, decides: false,
      text: o.text || `${ptName(o.pad)} 착륙장 내 착륙지점을 향해 강하 → 착륙 및 시동 종료`,
      begin(s, ctx) { this.touched = false; this.cx = o.pad.x; this.cz = o.pad.z; this.hdg = o.hdg || 0; },
      startCheck(s, ev, ctx, h) { return s.vy < -0.3 && (!h || s.y < h.altT - 0.25); },
      update(dt, s, ctx) {
        const L = ctx.live; L.hoverT = null;
        if (!s.onGround) {
          this.touched = false;
          const r = boxCheck(ctx, s, this.cx, this.cz, FIELD.padHalf, FIELD.padHalf, null, this.hdg);
          L.altErr = null; L.progress = U.clamp(1 - s.y / Math.max(ctx.ref, 1), 0, 1);
          if (r) return r.startsWith('위치') ? '착륙 강하 중 ' + r : r;
          if (s.y > 0.15) { const st = ctx.stops.update(dt, Math.max(0, -s.vy), 0.1, 0.2); L.stops = ctx.stops.count; if (st) return st.replace('기동 중', '강하 중'); }
          return null;
        }
        const dx = s.x - this.cx, dz = s.z - this.cz;
        if (!this.touched) {
          this.touched = true;
          ctx.run.landing = { dx, dz };
          if (Math.abs(dx) > FIELD.padHalf || Math.abs(dz) > FIELD.padHalf) return `착지 지점이 착륙장 밖 (중심 기준 ${f1(Math.max(Math.abs(dx), Math.abs(dz)) - FIELD.padHalf)}m 벗어남)`;
          if (Math.max(Math.abs(dx), Math.abs(dz)) > 0.6) note(ctx, `착지 지점이 착륙장 중앙에서 ${f1(Math.max(Math.abs(dx), Math.abs(dz)))}m 벗어남 — 가장자리에 근접`);
        }
        L.progress = 1;
        if (!s.armed) return true;
        return null;
      },
    };
  }

  function climbBy(o) {
    return {
      type: 'climbBy', o, decides: false,
      text: o.text || `기준 고도에서 ${o.by}m 이상 상승`,
      begin(s, ctx) { this.cx = o.at.x; this.cz = o.at.z; this.goal = ctx.ref + o.by; },
      startCheck(s, ev, ctx, h) { return s.vy > 0.3 && (!h || s.y > h.altT + 0.25); },
      update(dt, s, ctx) {
        const L = ctx.live; L.hoverT = null;
        const r = boxCheck(ctx, s, this.cx, this.cz, TOL.pos, TOL.pos, null, 0); if (r) return r;
        L.altErr = null; L.progress = U.clamp((s.y - ctx.ref) / o.by, 0, 1.2);
        if (s.y >= this.goal && Math.abs(s.vy) < 0.15) return true;
        if (s.y < this.goal) { const st = ctx.stops.update(dt, Math.max(0, s.vy), 0.12, 0.25); L.stops = ctx.stops.count; if (st) return st.replace('기동 중', '상승 중'); }
        return null;
      },
    };
  }

  function call(o) {
    return {
      type: 'call', o, decides: false,
      text: '“비상” 구호 후 즉시 강하',
      begin(s, ctx) { this.t = 0; this.cx = s.x; this.cz = s.z; this.y0 = s.y; ctx.run.callAt = { x: s.x, y: s.y, z: s.z }; },
      startCheck(s, ev) { return !!(ev && ev.call); },
      update(dt, s, ctx) {
        this.t += dt; ctx.live.hoverT = null;
        if (s.s3 > 0.5 && s.vy < -0.2) return true;
        if (this.t > 3) return '“비상” 구호 후 즉시 강하하지 않음';
        return boxCheck(ctx, s, this.cx, this.cz, TOL.pos, TOL.pos, this.y0, 0);
      },
    };
  }

  function emergency(o) {
    return {
      type: 'emergency', o, decides: false,
      text: '비상착륙장(F)까지 빠르게 비상 강하 → 착지 → 시동 종료',
      begin(s, ctx) {
        const c = ctx.run.callAt || s; this.x0 = c.x; this.z0 = c.z; this.y0 = c.y;
        this.target = null; this.mt = 0; this.dist = 0; this.pauseT = 0; this.paused = false; this.touched = false; this.lastPos = { x: s.x, y: s.y, z: s.z };
        this.req = TOL.emergSpeedRatio * ctx.normalSpeed();
      },
      startCheck() { return false; },
      pick(pad) {
        this.target = pad; let ux = pad.x - this.x0, uz = pad.z - this.z0; const L = Math.hypot(ux, uz);
        this.ux = ux / L; this.uz = uz / L; this.L = L;
      },
      update(dt, s, ctx) {
        const L = ctx.live; L.hoverT = null; L.emergReq = this.req;
        if (!this.target && (Math.abs(s.x - this.x0) > 0.4 || Math.abs(s.vx) > 0.5)) this.pick((s.x - this.x0 + s.vx) < 0 ? P.FL : P.FR);
        L.hdgErr = U.angDiff(s.yaw, 0); L.hdgLim = TOL.hdgEmerg; trackMax(ctx.run, 'hdg', L.hdgErr);
        if (Math.abs(L.hdgErr) > TOL.hdgEmerg) return `기수방향 편향 ${Math.round(Math.abs(L.hdgErr))}° (비상조작 허용 ±45°)`;
        if (!s.onGround && s.vy > 0.3) return '비상 강하 중 고도 상승 (스로틀로 상승)';
        if (this.target) {
          const dx = s.x - this.x0, dz = s.z - this.z0;
          const lat = beyond(-dx * this.uz + dz * this.ux, skidExt(s, -this.uz, this.ux)), p = dx * this.ux + dz * this.uz;
          L.posErr = Math.abs(lat); L.posLim = TOL.pos; trackMax(ctx.run, 'pos', lat);
          L.progress = U.clamp(p / this.L, 0, 1.2);
          if (!this.touched && Math.abs(lat) > TOL.pos) return `비상 강하 경로 이탈: 스키드 기준 ${f1(Math.abs(lat))}m (허용 ±${f1(TOL.pos)}m)`;
          if (p > this.L + FIELD.padHalf + 1.5) return '비상착륙장(F)을 지나침';
        }
        L.altErr = null;
        if (!s.onGround) {
          const d = Math.hypot(s.x - this.lastPos.x, s.y - this.lastPos.y, s.z - this.lastPos.z);
          if (s.s3 < 0.25) { this.pauseT += dt; } else if (s.s3 > 0.4) this.pauseT = 0;
          if (this.pauseT >= 0.35 && !this.paused) {
            this.paused = true; ctx.run.emergPauseAlt = s.y;
            if (s.y > TOL.emergPauseAlt + 0.05) return `지표면 ${f1(s.y)}m 고도에서 일시정지 (1m 이내만 인정)`;
          }
          if (this.pauseT < 0.35) { this.mt += dt; this.dist += d; }
          if (this.pauseT >= TOL.emergPause) return `비상 강하 중 ${f1(this.pauseT)}초 일시정지 (3초 미만만 인정)`;
          if (this.pauseT < 0.05) this.paused = false;
          L.emergSpeed = this.mt > 0.3 ? this.dist / this.mt : 0;
        }
        this.lastPos = { x: s.x, y: s.y, z: s.z };
        if (s.onGround && !this.touched) {
          this.touched = true;
          if (!this.target) this.pick(Math.abs(s.x - P.FL.x) < Math.abs(s.x - P.FR.x) ? P.FL : P.FR);
          const dx = s.x - this.target.x, dz = s.z - this.target.z;
          ctx.run.landing = { dx, dz };
          const avg = this.mt > 0 ? this.dist / this.mt : 0;
          ctx.run.emerg = { avg, req: this.req };
          if (Math.abs(dx) > FIELD.padHalf + s.skid.x || Math.abs(dz) > FIELD.padHalf + s.skid.z) return '스키드가 비상착륙장(F)에 닿지 않음';
          if (avg < this.req) return `비상 강하 속도 부족 (평균 ${U.fmt(avg, 2)} m/s < 기준 ${U.fmt(this.req, 2)} m/s)`;
          if (avg < this.req * 1.12) note(ctx, `비상 강하 속도 ${U.fmt(avg, 2)} m/s — 기준 ${U.fmt(this.req, 2)} m/s에 근접, 더 빠르게`);
          if (Math.max(Math.abs(dx), Math.abs(dz)) > FIELD.padHalf) note(ctx, '스키드만 비상착륙장에 걸침 — 착륙장 중앙으로 착지');
        }
        if (this.touched && !s.armed) return true;
        return null;
      },
    };
  }

  function modeReq(o) {
    return {
      type: 'mode', o, decides: false,
      text: '비행모드를 자세제어(ATTI) 모드로 전환',
      begin() {},
      startCheck() { return false; },
      update(dt, s, ctx) {
        ctx.live.hoverT = null;
        if (!s.onGround && s.y > 0.15 && s.mode !== o.want) return '자세제어(ATTI) 모드 전환 없이 이륙';
        if (s.mode === o.want && s.onGround) { ctx.requireMode = o.want; return true; }
        return null;
      },
    };
  }

  // 평가하지 않는 이동(※ 항목)
  function transit(o) {
    return {
      type: 'transit', o, decides: false, text: o.text,
      begin() {},
      startCheck() { return false; },
      target(s, ctx) {
        if (o.to === 'BD') return Math.abs(s.x - P.B.x) < Math.abs(s.x - P.D.x) ? P.B : P.D;
        return o.to;
      },
      update(dt, s, ctx) {
        ctx.live.hoverT = null; ctx.live.posErr = null; ctx.live.altErr = null; ctx.live.hdgErr = null;
        if (o.needGPS && s.mode !== 'GPS') return null;
        const t = this.target(s, ctx);
        ctx.live.transit = { name: ptName(t), dx: t.x - s.x, dz: t.z - s.z, dist: Math.hypot(t.x - s.x, t.z - s.z), dAlt: s.y - ctx.ref, ref: ctx.ref, hdg: U.angDiff(s.yaw, o.hdg || 0), ground: s.onGround, gps: s.mode === 'GPS' };
        const ok = !s.onGround && Math.abs(s.x - t.x) <= 1.5 && Math.abs(s.z - t.z) <= 1.5 && Math.abs(s.y - ctx.ref) <= 0.45 && s.sh < 0.4 && Math.abs(s.yawRate) < 12 && Math.abs(U.angDiff(s.yaw, o.hdg || 0)) < 15;
        if (ok) { this.okT = (this.okT || 0) + dt; if (this.okT > 0.6) return true; } else this.okT = 0;
        return null;
      },
    };
  }

  // ── 기동 목록 ───────────────────────────────────────────────────────
  const BD = (s) => (s < 0 ? P.B : P.D), DB = (s) => (s < 0 ? P.D : P.B), FF = (s) => (s < 0 ? P.FL : P.FR);
  const up = (p, dy) => ({ x: p.x, z: p.z, dy });

  const takeoffSteps = () => [
    climb({ at: P.H, band: 'std', setRef: true, text: '이착륙장(H)에서 시동 후 수직 이륙 상승 (기준 고도 3~5m)' }),
    hover({ at: P.H, text: '정지 호버링 — 기준 고도 설정 (5초 이상)' }),
    postcheck({ at: P.H }),
    hover({ at: P.H, text: '정지 호버링 (5초 이상)' }),
  ];

  const MANEUVERS = {
    takeoff1: {
      id: 'takeoff1', name: '이륙비행', area: '이륙 및 공중조작',
      build: takeoffSteps,
      after: () => [transit({ to: P.A, text: '※ 호버링 위치(A)로 전진 이동 (평가 제외)' })],
      start: { at: P.H, ground: true },
    },
    takeoff2: {
      id: 'takeoff2', name: '이륙비행', area: '이륙 및 공중조작',
      build: takeoffSteps, start: { at: P.H, ground: true },
    },
    hover1: {
      id: 'hover1', name: '공중 정지비행(호버링)', area: '이륙 및 공중조작', side: 'motion',
      build: (s, ctx) => [
        hover({ at: P.A, inherit: true, text: 'A 지점 기준 고도, 기수 전방 정지 호버링' }),
        rotate({ at: P.A, from: 0, to: 90 * s, dir: s, decides: true, text: ctx && ctx.pref && ctx.pref.hover1 ? `${s < 0 ? '좌' : '우'}로 90° 회전` : '좌(우)로 90° 회전' }),
        hover({ at: P.A, hdg: 90 * s }),
        rotate({ at: P.A, from: 90 * s, to: -90 * s, dir: -s, text: `${s < 0 ? '우' : '좌'}로 180° 회전 (기수 전방을 거쳐 회전, 대면비행 금지)` }),
        hover({ at: P.A, hdg: -90 * s }),
        rotate({ at: P.A, from: -90 * s, to: 0, dir: s, text: `${s < 0 ? '좌' : '우'}로 90° 회전하여 기수 전방 정렬` }),
        hover({ at: P.A, hdg: 0 }),
      ],
      start: { at: P.A },
    },
    straight1: {
      id: 'straight1', name: '직진 및 후진 수평비행', area: '이륙 및 공중조작',
      build: () => [
        hover({ at: P.A, inherit: true, text: 'A 지점 정지 호버링' }),
        move({ from: P.A, to: P.E, alongTol: 5, text: 'A → E 지점까지 40m 수평 전진 (E 지점 전후 5m 인정)' }),
        hover({ at: P.E, zone: { x: P.E.x, z: P.E.z, hx: TOL.pos, hz: 5 }, min: 3, text: 'E 지점 정지 호버링 (3초 이상)' }),
        move({ from: P.E, to: P.A, fromArrival: true, text: 'E → A 지점까지 40m 수평 후진' }),
        hover({ at: P.A, text: 'A 지점 정지 호버링' }),
      ],
      start: { at: P.A },
    },
    straight2: {
      id: 'straight2', name: '직진 및 후진 수평비행', area: '이륙 및 공중조작',
      build: () => [
        hover({ at: P.H, inherit: true, text: '이착륙장(H) 상공 정지 호버링' }),
        move({ from: P.H, to: P.C, text: 'H → C 지점까지 15m 수평 전진' }),
        hover({ at: P.C, min: 3, text: 'C 지점 정지 호버링 (3초 이상)' }),
        move({ from: P.C, to: P.A, text: 'C → A 지점까지 7.5m 수평 후진' }),
        hover({ at: P.A, text: 'A 지점 정지 호버링' }),
      ],
      start: { at: P.H },
    },
    triangle: {
      id: 'triangle', name: '삼각비행', area: '이륙 및 공중조작', side: 'motion',
      build: (s, ctx) => [
        hover({ at: P.A, inherit: true, text: 'A 지점 기준 고도 정지 호버링' }),
        move({ from: up(P.A, 0), to: up(BD(s), 0), decides: true, text: ctx && ctx.pref && ctx.pref.triangle ? `A → ${ptName(BD(s))} 지점까지 수평 직선 이동` : 'A → B(D) 지점까지 수평 직선 이동' }),
        hover({ at: BD(s) }),
        move({ from: up(BD(s), 0), to: up(P.A, 7.5), text: `${ptName(BD(s))} → A 상공 최고점(기준고도 +7.5m) 45° 대각선 상승` }),
        hover({ at: P.A, dy: 7.5, text: 'A 상공 최고점 정지 호버링' }),
        move({ from: up(P.A, 7.5), to: up(DB(s), 0), text: `A 최고점 → ${ptName(DB(s))} 45° 대각선 하강` }),
        hover({ at: DB(s) }),
        move({ from: up(DB(s), 0), to: up(P.A, 0), text: `${ptName(DB(s))} → A 지점 수평 직선 이동` }),
        hover({ at: P.A }),
      ],
      after: () => [transit({ to: P.H, text: '※ 이착륙장(H) 상공으로 후진 이동 (평가 제외)' })],
      start: { at: P.A },
    },
    circle1: {
      id: 'circle1', name: '원주비행(러더턴)', area: '이륙 및 공중조작', side: 'motion',
      build: (s, ctx) => [
        hover({ at: P.H, inherit: true, text: '이착륙장(H) 상공 기수 전방 정지 호버링' }),
        rotate({ at: P.H, from: 0, to: 90 * s, dir: s, decides: true, forbidFace: false, text: ctx && ctx.pref && ctx.pref.circle1 ? `기수를 ${s < 0 ? '좌' : '우'}로 90° 회전` : '기수를 좌(우)로 90° 회전' }),
        hover({ at: P.H, hdg: 90 * s }),
        arc({ c: P.A, r: FIELD.radius, dir: s }),
        hover({ at: P.H, hdg: 90 * s, text: '이착륙장(H) 상공 복귀 후 정지 호버링' }),
        rotate({ at: P.H, from: 90 * s, to: 0, dir: -s, forbidFace: false, text: `${s < 0 ? '우' : '좌'}로 90° 회전하여 기수 전방 정렬` }),
        hover({ at: P.H, hdg: 0 }),
      ],
      start: { at: P.H },
    },
    emergency1: {
      id: 'emergency1', name: '비상조작', area: '이륙 및 공중조작',
      build: () => [
        hover({ at: P.H, inherit: true, text: '이착륙장(H) 상공 기준 고도 정지 호버링' }),
        climbBy({ at: P.H, by: 2 }),
        hover({ at: P.H, dy: 'arrival', text: '정지 호버링 후 “비상” 구호 (비상 버튼)' }),
        call({}),
        emergency({}),
      ],
      start: { at: P.H },
    },
    atti1: {
      id: 'atti1', name: '정상접근 및 착륙(자세모드)', area: '착륙조작', side: 'pos',
      build: (s) => [
        modeReq({ want: 'ATTI' }),
        climb({ at: FF(s), band: 'ref', mode: 'ATTI', text: '비상착륙장(F)에서 시동·이륙, 기수 전방으로 기준 고도까지 상승' }),
        hover({ at: FF(s), text: '비상착륙장(F) 상공 정지 호버링' }),
        move({ from: FF(s), to: P.H, text: '이착륙장(H) 상공까지 수평 횡이동' }),
        hover({ at: P.H, text: '이착륙장(H) 상공 정지 호버링' }),
        land({ pad: P.H }),
      ],
      after: () => [transit({ to: 'BD', needGPS: true, text: '※ GPS 모드 전환 → 시동·이륙 → 기수 전방으로 B(D) 지점 이동 (평가 제외)' })],
      start: { at: P.FL, ground: true },
    },
    crosswind: {
      id: 'crosswind', name: '측풍접근 및 착륙', area: '착륙조작', side: 'pos',
      build: (s) => [
        hover({ at: BD(s), inherit: true, text: `${ptName(BD(s))} 지점 기준 고도, 기수 전방 정지 호버링` }),
        rotate({ at: BD(s), from: 0, to: 90 * s, dir: s, text: `기수를 바람 방향(${s < 0 ? '좌측' : '우측'})으로 90° ${s < 0 ? '좌' : '우'}회전` }),
        hover({ at: BD(s), hdg: 90 * s }),
        move({ from: BD(s), to: P.H, hdg: 90 * s, text: '측면 상태로 이착륙장(H) 상공까지 직선(최단) 경로 수평 이동' }),
        hover({ at: P.H, hdg: 90 * s }),
        land({ pad: P.H, hdg: 90 * s }),
      ],
      start: { at: P.B },
    },
    diamond2: {
      id: 'diamond2', name: '마름모비행', area: '이륙 및 공중조작', side: 'motion',
      build: (s) => [
        hover({ at: P.H, inherit: true, text: '이착륙장(H) 상공 기수 전방 정지 호버링' }),
        move({ from: P.H, to: BD(s), pass: true, decides: true, text: 'H → B(D) 지점 통과 (기수 전방 유지)' }),
        move({ from: BD(s), to: P.C, pass: true }),
        move({ from: P.C, to: DB(s), pass: true }),
        move({ from: DB(s), to: P.H }),
        hover({ at: P.H }),
      ],
      after: () => [transit({ to: 'BD', text: '※ 기수 전방 상태로 B(D) 지점으로 이동 (평가 제외)' })],
      start: { at: P.H },
    },
  };

  const SEQ = {
    1: ['takeoff1', 'hover1', 'straight1', 'triangle', 'circle1', 'emergency1', 'atti1', 'crosswind'],
    2: ['takeoff2', 'straight2', 'triangle', 'diamond2', 'crosswind'],
  };

  // 교육원 기준 시작 방향을 어겼을 때
  const PREF_MSG = { hover1: '교육원 기준: 공중 정지비행은 왼쪽(좌회전)부터 시작', triangle: '교육원 기준: 삼각비행은 오른쪽(D 지점)부터 시작', circle1: '교육원 기준: 원주비행은 왼쪽(좌회전, B 방향)부터 시작' };

  // ── 기동 1회 실행 ───────────────────────────────────────────────────
  class Run {
    constructor(def, ctx, s) {
      this.def = def; this.ctx = ctx; this.max = {}; this.maxAt = {}; this.notes = []; this.t = 0; this.status = 'run'; this.reason = '';
      ctx.run = this; ctx.requireMode = null; ctx.stops = new StopTracker(); ctx.live = {};
      if (def.side === 'motion') { this.side = 0; this.variants = { '-1': def.build(-1, ctx), '1': def.build(1, ctx) }; this.pref = ctx.pref && ctx.pref[def.id]; this.steps = this.variants[String(this.pref || 1)]; }
      else { this.side = def.side === 'pos' ? (s.x < 0 ? -1 : 1) : 1; this.steps = def.build(this.side, ctx); }
      // 연습: 첫 정지 단계는 평가하지 않는 준비 단계로 — 조작이 시작될 때부터 평가
      if (ctx.skipLead) for (const list of (this.variants ? Object.values(this.variants) : [this.steps])) if (list.length > 1 && list[0].type === 'hover' && list[0].o.inherit) list[0].lead = true;
      this.i = 0; this.steps[0].begin(s, ctx);
      this.events = [];
    }
    get step() { return this.steps[this.i]; }
    candidates() {
      const i = this.i + 1;
      if (this.variants && this.side === 0) { const a = this.variants['-1'][i], b = this.variants['1'][i]; if (a && a.decides) return [[a, -1], [b, 1]]; }
      return this.steps[i] ? [[this.steps[i], null]] : [];
    }
    advance(side, s) {
      if (side != null && this.side === 0) { this.side = side; this.steps = this.variants[String(side)]; }
      if (this.steps[this.i].lead) { this.t = 0; this.max = {}; this.maxAt = {}; }
      this.i++; this.ctx.live = {}; this.ctx.stops.reset(); this.steps[this.i].begin(s, this.ctx);
      this.events.push({ type: 'step', i: this.i, text: this.steps[this.i].text });
    }
    fail(r) { this.status = 'U'; this.reason = r; this.events.push({ type: 'result', result: 'U', reason: r }); }
    pass() { this.status = 'S'; this.events.push({ type: 'result', result: 'S' }); }
    update(dt, s, ev) {
      if (this.status !== 'run') return;
      const ctx = this.ctx; this.t += dt;
      const g = globalCheck(s, ctx, this.step); if (g) return this.fail(g);
      let cur = this.step;
      if (cur.type === 'hover') {
        for (const [n, side] of this.candidates()) {
          if (n.startCheck(s, ev, ctx, cur)) {
            if (side != null && this.pref && side !== this.pref) return this.fail(PREF_MSG[this.def.id] || '교육원 기준과 반대 방향으로 시작');
            if (cur.t + 1e-6 < cur.min) return this.fail(`정지 호버링 시간 미달 (${f1(cur.t)}초 / 기준 ${cur.min}초)`);
            if (!ctx.quickHold && cur.t < cur.min + 0.7) note(ctx, `‘${cur.text}’ ${f1(cur.t)}초 만에 다음 동작 — 기준 ${cur.min}초에 너무 가까움, 여유 있게 정지`);
            this.advance(side, s); cur = this.step; break;
          }
        }
        if (cur.type === 'hover') {
          const r = cur.update(dt, s, ctx); if (r) return this.fail(r);
          if (this.i === this.steps.length - 1 && cur.t >= cur.min) { ctx.carryHover = cur.t; return this.pass(); }
          return;
        }
      }
      const r = cur.update(dt, s, ctx, ev);
      if (typeof r === 'string') return this.fail(r);
      if (r === true) { if (this.i === this.steps.length - 1) return this.pass(); this.advance(null, s); }
    }
  }

  function globalCheck(s, ctx, step) {
    if (s.crashed) return '추락·충돌: ' + (s.crashReason || '');
    const airborne = !s.onGround;
    if (airborne) {
      if (Math.abs(s.x) - skidExt(s, 1, 0) > FIELD.width / 2 || s.z + skidExt(s, 0, 1) < 0 || s.z - skidExt(s, 0, 1) > FIELD.length) return '시험장 경계 이탈 (본체가 경계 밖으로 완전히 나감)';
      if (s.y > FIELD.ceiling) return '제한 고도(20m) 초과';
      const dP = Math.hypot(s.x, s.z) || 1e-6;
      if (dP + skidExt(s, s.x / dP, s.z / dP) < FIELD.safety) { ctx.safetyViolated = true; return '안전거리 위반 (조종자 중심 반경 14m 이내 진입)'; }
    }
    if (ctx.requireMode && s.mode !== ctx.requireMode) return '자세제어(ATTI) 모드 유지 실패 — GPS 모드로 전환됨';
    return null;
  }

  // 통과했어도 고칠 점: 허용범위의 70% 이상 쓴 오차, 멈춤 1회 등
  function adviseRun(r, ctx) {
    const n = r.notes.slice(); const m = r.max, at = r.maxAt;
    const emerg = r.def.id === 'emergency1';
    if ((m.pos || 0) >= 0.7 * TOL.pos && m.pos <= TOL.pos) n.push(`위치 오차 최대 ${U.fmt(m.pos, 2)}m (허용 ${f1(TOL.pos)}m의 ${Math.round(m.pos / TOL.pos * 100)}%) — ‘${at.pos}’`);
    if ((m.alt || 0) >= 0.35 && m.alt <= 0.5) n.push(`고도 오차 최대 ${U.fmt(m.alt, 2)}m (허용 ±0.5m 기준 ${Math.round(m.alt / 0.5 * 100)}%) — ‘${at.alt}’`);
    const hl = emerg ? TOL.hdgEmerg : TOL.hdg;
    if ((m.hdg || 0) >= hl * 0.7 && m.hdg <= hl) n.push(`기수 편향 최대 ${Math.round(m.hdg)}° (허용 ±${hl}°) — ‘${at.hdg}’`);
    if (ctx.stops && ctx.stops.count === 1) n.push('기동 중 멈춤 1회 — 1회 더 멈추면 U');
    return n;
  }

  // ── 시험(세션) ─────────────────────────────────────────────────────
  // mode: 'exam' 시험 / 'practice' 기동별 연습
  class Session {
    constructor(opt) {
      this.cls = opt.cls; this.mode = opt.mode || 'exam';
      this.ids = opt.ids || SEQ[this.cls].slice();
      this.ctx = {
        cls: this.cls, ref: opt.ref || 4, norm: { d: 0, t: 0 }, defaultNormal: opt.normalSpeed || 1.0,
        carryHover: null, requireMode: null, live: {}, preT: 0, timeLimit: this.mode === 'exam', tookOff: false,
        pref: opt.pref || null, postOrder: !!opt.postOrder, skipLead: !!opt.skipLead, quickHold: !!opt.quickHold,
        normalSpeed() { return this.norm.t >= 6 ? Math.max(0.6, this.norm.d / this.norm.t) : this.defaultNormal; },
      };
      this.idx = 0; this.results = []; this.phase = 'idle'; this.run = null; this.after = null; this.time = 0; this.events = [];
      this.safetyOK = true;
    }
    def(i) { return MANEUVERS[this.ids[i == null ? this.idx : i]]; }
    start(s) { this.idx = 0; this.results = []; this.begin(s); }
    begin(s) {
      this.phase = 'maneuver'; this.run = new Run(this.def(), this.ctx, s);
      this.events.push({ type: 'maneuver', idx: this.idx, name: this.def().name, text: (this.run.step.lead ? this.run.steps[1] : this.run.step).text });
    }
    // 기동 시작 상태 (재배치·연습용)
    startState(i) {
      const d = this.def(i), st = d.start;
      if (st.ground) return { x: st.at.x, z: st.at.z, y: 0, yaw: 0, armed: false, mode: 'GPS' };
      return { x: st.at.x, z: st.at.z, y: this.ctx.ref, yaw: 0, armed: true, mode: 'GPS' };
    }
    update(dt, s, ev) {
      this.time += dt;
      if (!this.ctx.tookOff) this.ctx.preT += dt;
      if (this.phase === 'maneuver') {
        this.run.update(dt, s, ev);
        for (const e of this.run.events) this.events.push(Object.assign({ idx: this.idx, name: this.def().name }, e));
        this.run.events = [];
        if (this.run.status !== 'run') {
          const r = this.run;
          if (this.ctx.safetyViolated) this.safetyOK = false;
          this.results[this.idx] = {
            id: this.def().id, name: this.def().name, area: this.def().area, result: r.status, reason: r.reason,
            max: Object.assign({}, r.max), stops: this.ctx.stops.count, time: r.t, side: r.side,
            emerg: r.emerg, landing: r.landing, failStep: r.status === 'U' ? r.step.text : null,
            notes: adviseRun(r, this.ctx),
          };
          if (r.status === 'S') this.toAfter(s);
          else this.phase = 'failed';
        }
      } else if (this.phase === 'after') {
        const st = this.after[this.afterI];
        const g = s.crashed ? '추락' : null;
        if (!s.onGround && Math.hypot(s.x, s.z) < FIELD.safety) this.safetyOK = false;
        if (g) { this.phase = 'failed'; return; }
        const r = st.update(dt, s, this.ctx);
        if (r === true) { this.afterI++; if (this.afterI >= this.after.length) this.next(s); }
      }
    }
    toAfter(s) {
      const d = this.def();
      if (d.after && (this.mode === 'exam' || this.ids.length > 1)) {
        this.after = d.after(this.run.side, this.ctx); this.afterI = 0; this.phase = 'after';
        this.after.forEach((a) => a.begin(s, this.ctx));
        this.events.push({ type: 'after', text: this.after[0].text });
      } else this.next(s);
    }
    next(s) {
      this.idx++;
      if (this.idx >= this.ids.length) { this.phase = 'done'; this.events.push({ type: 'done' }); return; }
      this.begin(s);
    }
    retry(s) { this.ctx.carryHover = null; this.begin(s); }
    skipTo(i, s) { this.idx = i; this.ctx.carryHover = null; this.begin(s); }
    get current() { return this.phase === 'maneuver' ? this.run.step : this.phase === 'after' ? this.after[this.afterI] : null; }
    get passed() { return this.results.length === this.ids.length && this.results.every((r) => r && r.result === 'S') && this.safetyOK; }
    drain() { const e = this.events; this.events = []; return e; }
  }

  const EDU = { pref: { hover1: -1, triangle: 1, circle1: -1 }, postOrder: true };
  DS.Exam = { MANEUVERS, SEQ, Session, Run, StopTracker, ptName, EDU, PC_LABELS };
})(globalThis.DS = globalThis.DS || {});
