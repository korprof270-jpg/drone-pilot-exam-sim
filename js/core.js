/* 드론 조종자 실기 시뮬레이터 — 시험장 규격, 공용 함수, 비행 물리
 * 좌표계: x = 조종자 기준 오른쪽(+), z = 조종자 정면 앞쪽(+), y = 스키드(지면에 닿는 부속) 높이
 * 기수(yaw): 0° = 정면(조종자가 바라보는 방향), +는 오른쪽(시계 방향) 회전
 */
(function (DS) {
  'use strict';

  // ── 시험장 규격 (세부평가기준 실기시험장 규격 도면) ──────────────────────
  // P(조종자) → H(이착륙장) 15m, H → A(호버링 위치) 7.5m, A → E 40m,
  // B·D 는 A 좌우 7.5m, C 는 A 앞 7.5m, F(비상착륙장) 는 H 좌우 7.5m. 원주 반경 7.5m.
  const FIELD = {
    width: 35, length: 80, ceiling: 20,
    padHalf: 1.0,          // 이착륙장·비상착륙장 2m × 2m
    radius: 7.5,           // 원주비행 반경
    safety: 14,            // 조종자 중심 안전거리 반경
    pts: {
      P: { x: 0, z: 0 },
      H: { x: 0, z: 15 },
      A: { x: 0, z: 22.5 },
      B: { x: -7.5, z: 22.5 },
      C: { x: 0, z: 30 },
      D: { x: 7.5, z: 22.5 },
      E: { x: 0, z: 62.5 },
      FL: { x: -7.5, z: 15 },
      FR: { x: 7.5, z: 15 },
    },
  };

  // ── 공동사항 허용범위 ────────────────────────────────────────────────
  const TOL = {
    pos: 0.8,          // 기체 위치 ±1m (경로는 좌우·전후 각 1m)
    alt: 0.5,          // 기준 고도 ±0.5m
    diag: 1.0,         // 대각선 경로: 경로에서 수직 거리 1m
    hdg: 15,           // 기수방향 ±15°
    hdgEmerg: 45,      // 비상조작 ±45°
    hover: 5,          // 정지 호버링 5초 이상
    quickHold: 0.6,    // 비행 테스트: 정지 동작(0.6초 정지)만 들어가면 다음 기동
    examLimit: 1200,   // 비행 테스트 제한 시간 20분
    stopLong: 3,       // 3초 이상 멈춤 1회 → U
    stopCount: 2,      // 3초 미만 멈춤 2회 → U
    emergPause: 3,     // 비상조작 일시정지 3초 미만
    emergPauseAlt: 1,  // 비상 착륙장 지표면 기준 1m 까지만 일시정지 인정
    emergSpeedRatio: 1.5,
    refMin: 3, refMax: 5,     // 기준 고도 선택 3~5m
    bandMin: 2.5, bandMax: 5.5,
    takeoffLimit: 300, // 시동 및 이륙 5분 이내
  };

  // ── 공용 함수 ───────────────────────────────────────────────────────
  const U = {
    clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t,
    wrap: (a) => { a = ((a + 180) % 360 + 360) % 360 - 180; return a === -180 ? 180 : a; },
    angDiff: (a, b) => { let d = ((a - b + 540) % 360) - 180; return d; },
    rad: (d) => d * Math.PI / 180,
    deg: (r) => r * 180 / Math.PI,
    hyp: Math.hypot,
    fmt: (v, n = 1) => (Math.round(v * Math.pow(10, n)) / Math.pow(10, n)).toFixed(n),
    // 기수 방향의 수평 단위벡터 (x,z)
    nose: (yawDeg) => { const r = yawDeg * Math.PI / 180; return { x: Math.sin(r), z: Math.cos(r) }; },
    // 진행 방향 벡터 → 기수각
    headingOf: (vx, vz) => Math.atan2(vx, vz) * 180 / Math.PI,
    // 간단한 시드 난수
    rng: (seed) => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; },
  };

  // ── 기체 프리셋 ─────────────────────────────────────────────────────
  const PRESETS = {
    1: {
      label: '1종 교육용 헥사콥터', spec: '최대이륙중량 25kg 초과급 (EFT PREX-9 체급) · 6로터(헥사콥터) · 기체 폭 1720mm·높이 560mm (프로펠러 제외) · 28인치 프로펠러',
      vmax: 5, accTau: 0.85, accMax: 3.0, climb: 2.5, descend: 2.0,
      yawRate: 65, yawTau: 0.38, vTau: 0.6,
      tiltMax: 20, kd: 0.65, kd1: 0.15, kd2: 0.09, attTau: 0.26,
      skid: { x: 0.36, z: 0.42 }, span: 2.9, rotors: 6, propR: 0.36, bodyH: 0.56,
      frame: { L: 1.72, W: 1.72, H: 0.56, s: 0.89, hy: 0.38 }, // 기체 크기 1720 × 1720 × 560 mm (암 펼침, 프로펠러 제외)
    },
    2: {
      label: '2종 교육용 헥사콥터', spec: '최대이륙중량 7~25kg급 · 6로터 · 22인치 프로펠러',
      vmax: 5, accTau: 0.6, accMax: 4.2, climb: 3.0, descend: 2.5,
      yawRate: 90, yawTau: 0.25, vTau: 0.42,
      tiltMax: 25, kd: 0.8, kd1: 0.18, kd2: 0.11, attTau: 0.16,
      skid: { x: 0.3, z: 0.34 }, span: 1.8, rotors: 6, propR: 0.28, bodyH: 0.5,
    },
  };

  // ── 바람 (평균풍 + 돌풍) ─────────────────────────────────────────────
  class Wind {
    constructor() { this.set(0, 90, 0.4); this.gx = 0; this.gz = 0; this.t = 0; this.vx = 0; this.vz = 0; }
    set(speed, fromDeg, gust) { this.speed = speed; this.dir = fromDeg; this.gust = gust; }
    // 불어 가는 방향 벡터 (fromDeg: 바람이 불어오는 방향, 0=정면에서 조종자 쪽으로)
    step(dt, rnd) {
      if (!(dt > 0)) return;
      this.t += dt;
      const k = 0.6, g = this.gust * this.speed;
      this.gx += (-k * this.gx) * dt + g * Math.sqrt(dt) * (rnd() - 0.5) * 2.4;
      this.gz += (-k * this.gz) * dt + g * Math.sqrt(dt) * (rnd() - 0.5) * 2.4;
      const r = U.rad(this.dir);
      // fromDeg=90 → 오른쪽에서 불어와 왼쪽(-x)으로
      this.vx = -Math.sin(r) * this.speed + this.gx;
      this.vz = -Math.cos(r) * this.speed + this.gz;
      if (!isFinite(this.vx) || !isFinite(this.vz)) { this.gx = this.gz = 0; this.vx = -Math.sin(r) * this.speed; this.vz = -Math.cos(r) * this.speed; }
    }
  }

  // 공기저항 가속도: 선형 + 속도 제곱 (약한 바람에서는 조금, 빠를수록 크게)
  function drag(p, rx, rz) { const v = Math.hypot(rx, rz); const k = p.kd1 + p.kd2 * v; return { x: k * rx, z: k * rz }; }

  // ── 비행 물리 ───────────────────────────────────────────────────────
  // 입력: thr(스로틀), yaw(러더), pitch(엘리베이터), roll(에일러론) 모두 -1..1
  // GPS 모드: 스틱 = 속도 명령, 손을 떼면 위치 유지
  // 자세(ATTI) 모드: 스틱 = 기울기 명령, 위치 유지 없음(바람에 흘러감), 고도는 기압계로 유지
  class Drone {
    constructor(cls) { this.rnd = U.rng(12345); this.setClass(cls || 2); this.reset({ x: 0, z: 15 }); }
    setClass(cls) { this.cls = cls; this.p = PRESETS[cls]; }
    reset(o) {
      o = o || {};
      this.pos = { x: o.x || 0, y: o.y || 0, z: o.z || 0 };
      this.vel = { x: 0, y: 0, z: 0 };
      this.yaw = o.yaw || 0; this.yawRate = 0;
      this.roll = 0; this.pitch = 0;           // 표시용 자세 (deg)
      this.attR = 0; this.attP = 0;            // ATTI 내부 자세
      this.armed = !!o.armed;
      this.mode = o.mode || 'GPS';
      this.onGround = this.pos.y <= 0.001;
      this.crashed = false; this.crashReason = '';
      this.flown = false; this.armT = 0; this.lowT = 0; this.cscT = 0;
      this.thrust = this.armed ? (this.onGround ? 0.15 : 0.5) : 0;
      this.nx = 0; this.nz = 0;                // GPS 위치 흔들림
      this.time = 0;
    }
    get speedH() { return Math.hypot(this.vel.x, this.vel.z); }
    get speed3() { return Math.hypot(this.vel.x, this.vel.y, this.vel.z); }

    arm() { if (this.onGround && !this.armed && !this.crashed) { this.armed = true; this.armT = 0; this.flown = false; this.lowT = 0; return true; } return false; }
    disarm(force) { if (this.armed && (this.onGround || force)) { this.armed = false; return true; } return false; }
    setMode(m) { this.mode = m; }

    crash(reason) { if (!this.crashed) { this.crashed = true; this.crashReason = reason; this.armed = false; } }

    step(dt, inp, wind) {
      if (!(dt > 0)) return;
      const p = this.p; this.time += dt;
      const thr = inp.thr || 0, yawIn = inp.yaw || 0, pit = inp.pitch || 0, rol = inp.roll || 0;

      // 스틱 시동(CSC): 양 스틱을 아래 안쪽/바깥쪽으로 0.6초
      if (!this.armed && this.onGround && !this.crashed) {
        if (thr < -0.8 && pit < -0.8 && Math.abs(yawIn) > 0.8 && Math.abs(rol) > 0.8) {
          this.cscT += dt; if (this.cscT > 0.6) { this.arm(); this.cscT = -10; }
        } else if (this.cscT > 0) this.cscT = 0; else if (thr > -0.5) this.cscT = 0;
      }
      if (this.armed) this.armT += dt;

      // 지상에서 스로틀 최저 2초 유지 → 시동 종료 (비행 후 또는 시동 후 6초 경과)
      if (this.armed && this.onGround) {
        if (thr < -0.7 && (this.flown || this.armT > 10) && !(Math.abs(yawIn) > 0.8 && Math.abs(rol) > 0.8)) {
          this.lowT += dt; if (this.lowT > 2.0) this.disarm();
        } else this.lowT = 0;
      }

      if (this.crashed) {
        // 추락 후 바닥까지 떨어짐
        if (this.pos.y > 0) { this.vel.y -= 9.81 * dt; this.pos.y = Math.max(0, this.pos.y + this.vel.y * dt); }
        else { this.vel.x = this.vel.z = this.vel.y = 0; }
        this.thrust = 0; return;
      }

      // ── 기수 회전 ──
      const airborne = !this.onGround;
      const yrDes = this.armed && airborne ? yawIn * p.yawRate : 0;
      this.yawRate += (yrDes - this.yawRate) * (1 - Math.exp(-dt / p.yawTau));
      this.yaw = U.wrap(this.yaw + this.yawRate * dt);

      // ── 수직 ──
      let vyDes = thr >= 0 ? thr * p.climb : thr * p.descend;
      if (this.armed) {
        if (this.onGround) {
          if (vyDes > 0.35) { this.onGround = false; this.flown = true; this.vel.y = 0.2; }
          else this.vel.y = 0;
        } else {
          this.vel.y += (vyDes - this.vel.y) * (1 - Math.exp(-dt / p.vTau));
        }
      } else if (airborne) {
        this.vel.y -= 9.81 * dt; // 공중에서 시동 꺼짐 → 자유낙하
      }

      // ── 수평 ──
      const wx = wind ? wind.vx : 0, wz = wind ? wind.vz : 0;
      const n = U.nose(this.yaw);
      // 몸체 → 월드: 전진 = nose, 오른쪽 = (n.z, -n.x)
      const toWorld = (f, r) => ({ x: f * n.x + r * n.z, z: f * n.z - r * n.x });
      const toBody = (x, z) => ({ f: x * n.x + z * n.z, r: x * n.z - z * n.x });
      let ax = 0, az = 0;
      if (this.armed && airborne) {
        if (this.mode === 'GPS') {
          const vd = toWorld(pit * p.vmax, rol * p.vmax);
          // 감속(제동)할 때는 기체를 뒤로 크게 젖혀 더 세게 멈춤 — 실제 GPS 모드 브레이크처럼
          const braking = (vd.x * this.vel.x + vd.z * this.vel.z) < (this.vel.x * this.vel.x + this.vel.z * this.vel.z) * 0.9 && this.speedH > 0.3;
          const tau = braking ? p.accTau * 0.55 : p.accTau, amax = braking ? p.accMax * 1.6 : p.accMax;
          ax = (vd.x - this.vel.x) / tau; az = (vd.z - this.vel.z) / tau;
          const am = Math.hypot(ax, az); if (am > amax) { ax *= amax / am; az *= amax / am; }
          // GPS 위치 유지 오차 (바람이 셀수록 조금 더 흔들림)
          const ws = wind ? wind.speed : 0;
          const sig = 0.12 + 0.05 * ws;
          this.nx += (-0.8 * this.nx) * dt + sig * Math.sqrt(dt) * (this.rnd() - 0.5) * 2;
          this.nz += (-0.8 * this.nz) * dt + sig * Math.sqrt(dt) * (this.rnd() - 0.5) * 2;
          ax += this.nx; az += this.nz;
          // 표시 자세: 필요한 가속 + 공기저항 보상
          const dg = drag(p, this.vel.x - wx, this.vel.z - wz);
          const need = toBody(ax + dg.x, az + dg.z);
          this.attP += (U.deg(Math.atan(need.f / 9.81)) - this.attP) * (1 - Math.exp(-dt / 0.15));
          this.attR += (U.deg(Math.atan(need.r / 9.81)) - this.attR) * (1 - Math.exp(-dt / 0.15));
        } else {
          // ATTI: 스틱 → 목표 기울기
          const tp = pit * p.tiltMax, tr = rol * p.tiltMax;
          const k = 1 - Math.exp(-dt / p.attTau);
          this.attP += (tp - this.attP) * k; this.attR += (tr - this.attR) * k;
          const a = toWorld(9.81 * Math.tan(U.rad(this.attP)), 9.81 * Math.tan(U.rad(this.attR)));
          const dg = drag(p, this.vel.x - wx, this.vel.z - wz);
          ax = a.x - dg.x;
          az = a.z - dg.z;
        }
        this.vel.x += ax * dt; this.vel.z += az * dt;
      } else if (airborne) {
        // 시동 꺼진 낙하: 바람에 조금 밀림
        this.vel.x += (wx - this.vel.x) * 0.3 * dt; this.vel.z += (wz - this.vel.z) * 0.3 * dt;
        this.attP *= 0.98; this.attR *= 0.98;
      } else {
        this.vel.x = 0; this.vel.z = 0;
        this.attP += (0 - this.attP) * 0.3; this.attR += (0 - this.attR) * 0.3;
      }
      this.pitch = this.attP; this.roll = this.attR;

      if (!isFinite(this.vel.x) || !isFinite(this.vel.y) || !isFinite(this.vel.z)) { this.vel.x = this.vel.y = this.vel.z = 0; }
      if (!isFinite(this.attP) || !isFinite(this.attR)) { this.attP = this.attR = 0; this.pitch = this.roll = 0; }
      this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; this.pos.y += this.vel.y * dt;

      // ── 접지 ──
      if (this.pos.y <= 0 && airborne) {
        const impact = -this.vel.y, tilt = Math.max(Math.abs(this.attP), Math.abs(this.attR));
        const hs = this.speedH;
        this.pos.y = 0; this.vel.y = 0;
        if (impact > 3.2 || tilt > 30 || hs > 2.5) {
          this.crash(impact > 3.2 ? '강한 충격으로 착지' : '기울어진 상태로 지면 충돌');
        }
        this.onGround = true; this.vel.x = 0; this.vel.z = 0; this.yawRate = 0;
      }
      if (this.pos.y < 0) this.pos.y = 0;

      // 모터 출력 (소리·프로펠러 표시용)
      const tgt = !this.armed ? 0 : this.onGround ? 0.18 : U.clamp(0.52 + this.vel.y * 0.06 + (vyDes - this.vel.y) * 0.12 + Math.hypot(this.attP, this.attR) / 90, 0.25, 1);
      this.thrust += (tgt - this.thrust) * (1 - Math.exp(-dt / 0.12));
    }

    snapshot(inp) {
      return {
        x: this.pos.x, y: this.pos.y, z: this.pos.z,
        vx: this.vel.x, vy: this.vel.y, vz: this.vel.z,
        sh: this.speedH, s3: this.speed3,
        yaw: this.yaw, yawRate: this.yawRate,
        armed: this.armed, onGround: this.onGround, mode: this.mode,
        crashed: this.crashed, crashReason: this.crashReason,
        skid: this.p.skid, inp: inp || { thr: 0, yaw: 0, pitch: 0, roll: 0 },
      };
    }
  }

  DS.drag = drag;
  DS.FIELD = FIELD; DS.TOL = TOL; DS.U = U; DS.PRESETS = PRESETS; DS.Wind = Wind; DS.Drone = Drone;
})(globalThis.DS = globalThis.DS || {});
