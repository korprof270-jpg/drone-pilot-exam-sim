/* 3D 시험장 렌더링 (three.js r128)
 * 시뮬레이션 좌표 (x, y, z) → three 좌표 (x, y, -z)
 */
(function (DS) {
  'use strict';
  const { FIELD, U } = DS; const P = FIELD.pts;
  const T = () => window.THREE;
  const v3 = (x, y, z) => new (T().Vector3)(x, y, -z);

  function canvasTex(w, h, draw, opt) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); draw(g, w, h);
    const t = new (T().CanvasTexture)(c);
    t.encoding = T().sRGBEncoding; t.anisotropy = 8;
    if (opt && opt.repeat) { t.wrapS = t.wrapT = T().RepeatWrapping; t.repeat.set(opt.repeat[0], opt.repeat[1]); }
    return t;
  }
  function textSprite(text, opt) {
    opt = opt || {};
    const fs = opt.size || 64, pad = 18;
    const c = document.createElement('canvas'); const g = c.getContext('2d');
    g.font = `700 ${fs}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
    const w = Math.ceil(g.measureText(text).width) + pad * 2, h = fs + pad * 2;
    c.width = w; c.height = h;
    g.font = `700 ${fs}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
    g.fillStyle = opt.bg || 'rgba(12,18,28,0.78)';
    const r = 14; g.beginPath(); g.moveTo(r, 0); g.arcTo(w, 0, w, h, r); g.arcTo(w, h, 0, h, r); g.arcTo(0, h, 0, 0, r); g.arcTo(0, 0, w, 0, r); g.fill();
    g.fillStyle = opt.color || '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(text, w / 2, h / 2 + 2);
    const t = new (T().CanvasTexture)(c); t.encoding = T().sRGBEncoding;
    const m = new (T().SpriteMaterial)({ map: t, depthTest: opt.depthTest !== false, transparent: true });
    const s = new (T().Sprite)(m); const sc = opt.scale || 1; s.scale.set(sc * w / h, sc, 1);
    return s;
  }

  // ── 시험장 바닥 그림 (선·표지) ─────────────────────────────────────────
  function fieldTexture() {
    const ppm = 32, W = FIELD.width * ppm, H = FIELD.length * ppm;
    return canvasTex(W, H, (g) => {
      const X = (x) => (x + FIELD.width / 2) * ppm, Y = (z) => H - z * ppm;
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 0.12 * ppm;
      g.strokeRect(0.1 * ppm, 0.1 * ppm, W - 0.2 * ppm, H - 0.2 * ppm);
      // 중심선 P–E (점선)
      g.setLineDash([1.0 * ppm, 0.6 * ppm]); g.lineWidth = 0.08 * ppm; g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.beginPath(); g.moveTo(X(0), Y(0.8)); g.lineTo(X(0), Y(P.E.z)); g.stroke();
      g.beginPath(); g.moveTo(X(P.B.x), Y(P.B.z)); g.lineTo(X(P.D.x), Y(P.D.z)); g.stroke();
      // 원주 (A 중심, 반경 7.5m)
      g.beginPath(); g.arc(X(P.A.x), Y(P.A.z), FIELD.radius * ppm, 0, Math.PI * 2); g.stroke();
      // 마름모 / 삼각 가이드는 실제 시험장에 없으므로 그리지 않음
      // 안전거리(조종자 중심 반경 14m) 와 안전라인
      g.setLineDash([0.7 * ppm, 0.5 * ppm]); g.strokeStyle = 'rgba(230,60,50,0.9)'; g.lineWidth = 0.1 * ppm;
      g.beginPath(); g.arc(X(0), Y(0), FIELD.safety * ppm, Math.PI, Math.PI * 2); g.stroke();
      g.setLineDash([]); g.lineWidth = 0.14 * ppm;
      g.beginPath(); g.moveTo(X(-FIELD.width / 2), Y(0.3)); g.lineTo(X(FIELD.width / 2), Y(0.3)); g.stroke();
      // 지점 표지 원
      const mark = (p, label) => {
        g.fillStyle = 'rgba(255,255,255,0.96)'; g.beginPath(); g.arc(X(p.x), Y(p.z), 0.55 * ppm, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#1d2a3a'; g.lineWidth = 0.07 * ppm; g.beginPath(); g.arc(X(p.x), Y(p.z), 0.45 * ppm, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#1d2a3a'; g.font = `900 ${0.62 * ppm}px "Noto Sans KR", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label, X(p.x), Y(p.z) + 0.04 * ppm);
      };
      mark(P.A, 'A'); mark(P.B, 'B'); mark(P.C, 'C'); mark(P.D, 'D'); mark(P.E, 'E');
      g.fillStyle = 'rgba(255,255,255,0.9)'; g.font = `900 ${0.9 * ppm}px "Noto Sans KR", sans-serif`;
      for (const [p, l] of [[P.H, 'H'], [P.FL, 'F'], [P.FR, 'F']]) g.fillText(l, X(p.x), Y(p.z) + 1.7 * ppm);
      // 거리 표기
      g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = `700 ${0.7 * ppm}px "Noto Sans KR", sans-serif`;
      g.fillText('15m', X(-1.6), Y(7.5)); g.fillText('7.5m', X(-1.8), Y(18.8)); g.fillText('40m', X(-1.6), Y(42)); g.fillText('R=7.5m', X(-4.6), Y(27.6));
    });
  }

  function dirtTexture() {
    return canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#d6c29a'; g.fillRect(0, 0, w, h);
      const r = U.rng(17);
      for (let i = 0; i < 1400; i++) { const x = r() * w, y = r() * h, rr = 10 + r() * 60; const gr = g.createRadialGradient(x, y, 0, x, y, rr); const c = r() < 0.5 ? '170,145,105' : '235,220,185'; gr.addColorStop(0, `rgba(${c},0.16)`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
      for (let i = 0; i < 60000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(120,100,70,0.25)' : 'rgba(250,240,215,0.3)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
      g.strokeStyle = 'rgba(150,125,90,0.18)'; g.lineWidth = 3;
      for (let i = 0; i < 40; i++) { g.beginPath(); const y = r() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 80, w * 0.7, y + (r() - 0.5) * 80, w, y + (r() - 0.5) * 60); g.stroke(); }
    }, { repeat: [3, 5] });
  }

  function grassTexture() {
    return canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#4f7d33'; g.fillRect(0, 0, w, h);
      const rnd = U.rng(3);
      for (let i = 0; i < 26000; i++) {
        const x = rnd() * w, y = rnd() * h, l = 40 + rnd() * 40;
        g.fillStyle = `hsla(${85 + rnd() * 25},${35 + rnd() * 25}%,${l * 0.6}%,0.35)`; g.fillRect(x, y, 2, 3 + rnd() * 4);
      }
    }, { repeat: [80, 80] });
  }

  let _glow = null;
  function glowTex() {
    if (_glow) return _glow;
    _glow = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    return _glow;
  }

  // ── 기체 모델 ───────────────────────────────────────────────────────
  function buildDrone(cls, env) { return DS.buildDroneModel(cls, env); }

  const cls1Wash = (cls) => (cls === 1 ? 11 : 8); // 하강풍 세기 (m/s, 대형기일수록 셈)

  // ── 렌더러 ──────────────────────────────────────────────────────────
  class Renderer {
    constructor(container) {
      const THREE = T();
      this.el = container;
      const r = this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      container.appendChild(r.domElement);
      const sc = this.scene = new THREE.Scene();
      sc.fog = new THREE.Fog(0xc9dbe8, 120, 520);
      this.cam = new THREE.PerspectiveCamera(45, 1, 0.25, 2000);
      this.camMode = 'pilot'; this.fovBase = 45; this.autoZoom = true;
      this.look = new THREE.Vector3(0, 3, -22);
      this.pipCam = new THREE.PerspectiveCamera(70, 1.5, 0.25, 600); this.pip = false; this.birdZ = P.A.z; this.birdH = 26;
      this.orbit = { yaw: 0.6, pitch: 0.5, dist: 6, target: new THREE.Vector3(0, 0.4, -15) };
      this.build();
      this.resize(); window.addEventListener('resize', () => this.resize());
      this.setupMouse();
    }
    build() {
      const THREE = T(), sc = this.scene;
      // 하늘
      const skyGeo = new THREE.SphereGeometry(1500, 32, 16);
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color(0x3d7cc9) }, mid: { value: new THREE.Color(0xa9cbe6) }, bot: { value: new THREE.Color(0xdfe9ee) }, sun: { value: new THREE.Vector3(0.45, 0.62, 0.64).normalize() } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sun; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h,0.0,1.0),0.6)) : bot; c = mix(bot, c, smoothstep(-0.02, 0.12, h)); float s = max(dot(normalize(vP), sun), 0.0); c += vec3(1.0,0.9,0.7) * (pow(s, 600.0) * 2.0 + pow(s, 12.0) * 0.18); gl_FragColor = vec4(c, 1.0); }',
      });
      sc.add(new THREE.Mesh(skyGeo, skyMat));
      // 기체 반사용 환경맵 (하늘 + 흙바닥 색)
      try {
        const es = new THREE.Scene(); es.add(new THREE.Mesh(skyGeo, skyMat));
        const gnd = new THREE.Mesh(new THREE.CircleGeometry(1400, 32), new THREE.MeshBasicMaterial({ color: 0xb9a57f })); gnd.rotation.x = -Math.PI / 2; gnd.position.y = -20; es.add(gnd);
        const pm = new THREE.PMREMGenerator(this.r); this.env = pm.fromScene(es, 0.02).texture; pm.dispose();
      } catch (e) { this.env = null; }
      // 구름 (반투명 스프라이트)
      const cloudTex = canvasTex(256, 128, (g, w, h) => {
        const rnd = U.rng(11);
        for (let i = 0; i < 26; i++) { const x = 40 + rnd() * 176, y = 50 + rnd() * 40, r = 20 + rnd() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
      });
      const rc = U.rng(21);
      for (let i = 0; i < 18; i++) {
        const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, fog: false, depthWrite: false });
        const s = new THREE.Sprite(m); const a = rc() * Math.PI * 2, d = 500 + rc() * 600;
        s.position.set(Math.cos(a) * d, 120 + rc() * 160, Math.sin(a) * d - 100); s.scale.set(260 + rc() * 200, 90 + rc() * 50, 1); sc.add(s);
      }
      // 빛
      sc.add(new THREE.HemisphereLight(0xcfe6ff, 0x5a6b3a, 0.65));
      const sun = this.sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
      sun.position.set(30, 50, 25); sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048); const sh = sun.shadow.camera; sh.left = -14; sh.right = 14; sh.top = 14; sh.bottom = -14; sh.near = 1; sh.far = 160;
      sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
      sc.add(sun); sc.add(sun.target);
      this.sunOff = new THREE.Vector3(30, 50, 25);
      // 지면: 바깥은 풀밭, 시험장은 흙바닥 (실제 실기시험장처럼)
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 0.95 }));
      ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);
      const DW = FIELD.width + 22, DL = FIELD.length + 22;
      const dirt = new THREE.Mesh(new THREE.PlaneGeometry(DW, DL), new THREE.MeshStandardMaterial({ map: dirtTexture(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      dirt.rotation.x = -Math.PI / 2; dirt.position.set(0, 0.005, -(FIELD.length / 2)); dirt.receiveShadow = true; sc.add(dirt);
      // 시험장 표시선 (실제 시험장에는 없음 → 가이드 표시를 켤 때만 보임)
      const lines = this.fieldLines = new THREE.Mesh(new THREE.PlaneGeometry(FIELD.width, FIELD.length), new THREE.MeshBasicMaterial({ map: fieldTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      lines.rotation.x = -Math.PI / 2; lines.position.set(0, 0.02, -FIELD.length / 2); sc.add(lines);
      // 착륙장: 초록 매트 2m × 2m
      const matM = new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#2f8a57'; g.fillRect(0, 0, w, h); const r = U.rng(4); for (let i = 0; i < 1500; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,40,20,0.25)' : 'rgba(120,200,150,0.18)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); } g.strokeStyle = 'rgba(20,60,35,0.8)'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4); }), roughness: 0.9 });
      for (const p of [P.H, P.FL, P.FR]) { const m = new THREE.Mesh(new THREE.BoxGeometry(2, 0.025, 2), matM); m.position.copy(v3(p.x, 0.0125, p.z)); m.receiveShadow = true; sc.add(m); }
      // 조종자 위치 P
      const pbox = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.02, 1.2), new THREE.MeshStandardMaterial({ color: 0x5f6b78, roughness: 0.9 }));
      pbox.position.copy(v3(0, 0.01, 0.3)); pbox.receiveShadow = true; sc.add(pbox);
      // 러버콘 (높이 1m) + 수술
      this.tassels = [];
      const coneTex = canvasTex(64, 256, (g, w, h) => { g.fillStyle = '#ff5a14'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f4f4'; g.fillRect(0, h * 0.18, w, h * 0.12); g.fillRect(0, h * 0.42, w, h * 0.1); });
      const coneM = new THREE.MeshStandardMaterial({ map: coneTex, roughness: 0.55 }), baseM = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 });
      for (const k of ['A', 'B', 'C', 'D', 'E']) {
        const p = P[k]; const g = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.4), baseM); base.position.y = 0.02; base.castShadow = true; g.add(base);
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.15, 0.94, 20, 1, true), coneM); cone.position.y = 0.51; cone.castShadow = true; g.add(cone);
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), new THREE.MeshStandardMaterial({ color: 0x1f8bff, emissive: 0x0b3d80, roughness: 0.5 })); knot.position.y = 1.0; g.add(knot);
        g.position.copy(v3(p.x, 0, p.z)); sc.add(g);
        this.tassels.push(this.makeTassel(v3(p.x, 1.0, p.z)));
      }
      // 주변: 나무
      const trunkG = new THREE.CylinderGeometry(0.18, 0.25, 2.4, 6), leafG = new THREE.ConeGeometry(1.8, 5.5, 8), leafG2 = new THREE.IcosahedronGeometry(2.2, 0);
      const trunkM = new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 1 }), leafM = new THREE.MeshStandardMaterial({ color: 0x2f5b2a, roughness: 0.95 }), leafM2 = new THREE.MeshStandardMaterial({ color: 0x41702f, roughness: 0.95 });
      const nT = 260, tI = new THREE.InstancedMesh(trunkG, trunkM, nT), lI = new THREE.InstancedMesh(leafG, leafM, nT / 2), lI2 = new THREE.InstancedMesh(leafG2, leafM2, nT / 2);
      const rt = U.rng(5), dm = new THREE.Object3D(); let ia = 0, ib = 0;
      for (let i = 0; i < nT; i++) {
        let x, z; do { x = (rt() - 0.5) * 300; z = -40 - (rt() - 0.3) * 260; } while (Math.abs(x) < 34 && z > -125 && z < 22);
        if (z > 30 && Math.abs(x) < 60) { z += 40; }
        const sc_ = 0.7 + rt() * 0.9;
        dm.position.set(x, 1.2 * sc_, z); dm.scale.set(sc_, sc_, sc_); dm.rotation.y = rt() * 6; dm.updateMatrix(); tI.setMatrixAt(i, dm.matrix);
        if (i % 2) { dm.position.y = (2.4 + 2.4) * sc_; dm.updateMatrix(); lI.setMatrixAt(ia++, dm.matrix); }
        else { dm.position.y = (2.4 + 1.6) * sc_; dm.updateMatrix(); lI2.setMatrixAt(ib++, dm.matrix); }
      }
      for (const m of [tI, lI, lI2]) { m.castShadow = false; m.receiveShadow = false; sc.add(m); }
      // 먼 산
      const hillM = new THREE.MeshStandardMaterial({ color: 0x6f8f72, roughness: 1, flatShading: true });
      const rh = U.rng(9);
      for (let i = 0; i < 14; i++) {
        const h = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), hillM); const a = -Math.PI * 0.9 + rh() * Math.PI * 0.8 - Math.PI / 2 + Math.PI / 2;
        const d = 420 + rh() * 220; h.position.set(Math.sin(a) * d * 1.2, -10, -Math.cos(a) * d); h.scale.set(120 + rh() * 140, 50 + rh() * 60, 90 + rh() * 60); sc.add(h);
      }
      // 노란 안전망 (전봇대 + 처진 그물)
      const postM = new THREE.MeshStandardMaterial({ color: 0x8c8f94, roughness: 0.8 });
      const netTex = canvasTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(255,214,40,0.95)'; g.lineWidth = 3; for (let i = 0; i <= w; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); } g.fillStyle = 'rgba(255,214,40,1)'; g.fillRect(0, 0, w, 6); }, { repeat: [1, 1] });
      netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
      const nx = FIELD.width / 2 + 9, nz0 = -9, nz1 = FIELD.length + 9;
      const ring = [[-nx, nz0], [-nx, nz1], [nx, nz1], [nx, nz0]];
      const poleG = new THREE.CylinderGeometry(0.11, 0.14, 8, 8);
      for (let e = 0; e < 3; e++) {
        const [ax, az] = ring[e], [bx, bz] = ring[e + 1]; const len = Math.hypot(bx - ax, bz - az); const nSp = Math.max(1, Math.round(len / 14));
        for (let i = 0; i < nSp; i++) {
          const t0 = i / nSp, t1 = (i + 1) / nSp;
          const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
          const pole = new THREE.Mesh(poleG, postM); pole.position.copy(v3(x0, 4, z0)); pole.castShadow = true; sc.add(pole);
          const sl = Math.hypot(x1 - x0, z1 - z0);
          const geo = new THREE.PlaneGeometry(sl, 1.3, 12, 1); const pa = geo.attributes.position, uv = geo.attributes.uv;
          for (let j = 0; j < pa.count; j++) { const u = pa.getX(j) / sl + 0.5; pa.setY(j, pa.getY(j) - 1.6 * 4 * u * (1 - u)); uv.setXY(j, u * sl / 1.3, uv.getY(j)); }
          geo.computeVertexNormals();
          const net = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
          net.position.copy(v3((x0 + x1) / 2, 7.2, (z0 + z1) / 2)); net.rotation.y = -Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2; sc.add(net);
        }
      }
      { const pole = new THREE.Mesh(poleG, postM); pole.position.copy(v3(nx, 4, nz0)); sc.add(pole); }
      const dm2 = new THREE.Object3D();
      // 시험관 천막
      const tent = new THREE.Group();
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.0, 4), new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.7, side: THREE.DoubleSide })); roof.position.y = 2.7; roof.rotation.y = Math.PI / 4; roof.castShadow = true; tent.add(roof);
      for (const [x, z] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) { const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), postM); pl.position.set(x, 1.1, z); tent.add(pl); }
      const table = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.8), new THREE.MeshStandardMaterial({ color: 0xd9d4c7 })); table.position.set(0, 0.75, 0); table.castShadow = true; tent.add(table);
      tent.position.copy(v3(-14, 0, -4)); sc.add(tent);
      // 풍향계
      const ws = this.windsock = new THREE.Group();
      const wpole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 5, 8), postM); wpole.position.y = 2.5; ws.add(wpole);
      const sockPivot = new THREE.Group(); sockPivot.position.y = 4.9; ws.add(sockPivot);
      const sockTex = canvasTex(64, 16, (g) => { for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#ff5a1f'; g.fillRect(i * 12.8, 0, 12.8, 16); } });
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 1.4, 16, 1, true), new THREE.MeshStandardMaterial({ map: sockTex, side: THREE.DoubleSide }));
      sock.rotation.z = Math.PI / 2; sock.position.x = 0.72; sockPivot.add(sock);
      ws.position.copy(v3(FIELD.width / 2 - 1, 0, 6)); sc.add(ws); this.sock = sockPivot;
      // 조종자 (다른 시점용)
      const pilot = this.pilot = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.7, 12), new THREE.MeshStandardMaterial({ color: 0x23446e })); torso.position.y = 1.15; pilot.add(torso);
      const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.8, 12), new THREE.MeshStandardMaterial({ color: 0x2b2e33 })); legs.position.y = 0.4; pilot.add(legs);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshStandardMaterial({ color: 0xe0b48f })); head.position.y = 1.64; pilot.add(head);
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff })); helm.position.y = 1.66; pilot.add(helm);
      const tx = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), new THREE.MeshStandardMaterial({ color: 0x1a1a1a })); tx.position.set(0, 1.12, -0.25); pilot.add(tx);
      pilot.position.copy(v3(0, 0, 0)); pilot.traverse((o) => { if (o.isMesh) o.castShadow = true; }); sc.add(pilot);
      // 보조 표시
      this.guide = new THREE.Group(); sc.add(this.guide);
      this.trailPts = []; this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.85 })); this.trail.frustumCulled = false; sc.add(this.trail);
      this.labels = new THREE.Group(); this.labels.visible = false; sc.add(this.labels);
      const lab = (t, x, y, z, sc_) => { const s = textSprite(t, { size: 54, scale: sc_ || 1.4 }); s.position.copy(v3(x, y, z)); this.labels.add(s); };
      lab('P 조종자', 0, 2.6, 0); lab('H 이착륙장', 0, 2.2, 15); lab('F 비상착륙장', -7.5, 2.2, 15); lab('F 비상착륙장', 7.5, 2.2, 15);
      lab('A 호버링 위치', 0, 3.2, 22.5); lab('B', -7.5, 2.2, 22.5); lab('C', 0, 2.2, 30); lab('D', 7.5, 2.2, 22.5); lab('E', 0, 2.6, 62.5);
      lab('15m', -2.5, 0.8, 7.5, 1.1); lab('7.5m', -2.5, 0.8, 18.75, 1.1); lab('40m', -2.5, 0.8, 42.5, 1.1); lab('R = 7.5m', -5.5, 0.8, 27.5, 1.1);
      lab('35m', 0, 0.8, 79, 1.2); lab('80m', -16, 0.8, 40, 1.2); lab('안전거리 14m', 9, 0.8, 11, 1.1); lab('제한 고도 20m', 14, 20, 78, 1.2);
    }
    // ── 러버콘 위 수술: 비닐 리본 여러 가닥을 질점-막대(Verlet)로 계산 ──
    makeTassel(anchor) {
      const THREE = T(); const rib = []; const N = 11, segL = 0.065, n = 22;
      const colors = [0x0a4fe0, 0x1466ff, 0x0640c0, 0x2a7bff];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + (i % 2) * 0.2;
        const nodes = [], prev = [];
        for (let j = 0; j < N; j++) { const q = new THREE.Vector3(anchor.x + Math.cos(a) * (0.03 + j * 0.01), anchor.y - j * segL, anchor.z + Math.sin(a) * (0.03 + j * 0.01)); nodes.push(q); prev.push(q.clone()); }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
        const idx = []; for (let j = 0; j < N - 1; j++) { const k = j * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } geo.setIndex(idx);
        const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: colors[i % colors.length], emissive: 0x0a2a90, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
        mesh.frustumCulled = false; mesh.castShadow = true; this.scene.add(mesh);
        rib.push({ drag: 3 + Math.random() * 2.6, flut: 0.6 + Math.random() * 0.9, nodes, prev, mesh, a, side: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.065), seed: Math.random() * 100 });
      }
      return { anchor, rib, segL, N };
    }
    updateTassels(dt, wind, st) {
      if (!this.tassels) return;
      const THREE = T(); const h = Math.min(dt, 1 / 30); const sub = 3, hs = h / sub; const t = performance.now() / 1000;
      const wx = wind ? wind.vx : 0, wz = wind ? -wind.vz : 0;
      const dp = st ? v3(st.x, st.y, st.z) : null; const thrust = st && st.armed && !st.onGround ? (st.thrust || 0.5) : 0;
      const air = new THREE.Vector3(), vel = new THREE.Vector3(), tmp = new THREE.Vector3();
      for (const ts of this.tassels) {
        // 하강풍: 기체 바로 아래일수록, 낮을수록 세게 아래·바깥으로
        let dwx = 0, dwy = 0, dwz = 0;
        if (dp && thrust > 0) {
          const dx = ts.anchor.x - dp.x, dz = ts.anchor.z - dp.z, r = Math.hypot(dx, dz), hh = dp.y - ts.anchor.y;
          if (hh > -0.3 && r < 6) {
            const spread = 0.9 + 0.22 * Math.max(hh, 0), sp = (cls1Wash(this.cls)) * thrust / (1 + 0.18 * Math.max(hh, 0)) * Math.exp(-(r / spread) * (r / spread));
            dwy = -sp; const out = sp * 0.8 * (r / (r + 0.25)); if (r > 1e-3) { dwx = dx / r * out; dwz = dz / r * out; }
          }
        }
        for (const rb of ts.rib) {
          for (let s_ = 0; s_ < sub; s_++) {
            const N = rb.nodes.length;
            for (let j = 1; j < N; j++) {
              const q = rb.nodes[j], pq = rb.prev[j];
              vel.copy(q).sub(pq).divideScalar(hs);
              const flut = (Math.sin(t * 13 + rb.seed + j * 0.9) * 0.6 + Math.sin(t * 7.3 + rb.seed * 2) * 0.5) * rb.flut;
              const gust = 1 + Math.sin(t * 1.7 + rb.seed) * 0.25;
              air.set(wx * gust + dwx + flut * 0.35 * (Math.abs(wx) + Math.abs(wz) + Math.abs(dwy) * 0.4 + 0.15), dwy + flut * 0.1, wz * gust + dwz + Math.cos(t * 11 + rb.seed + j) * 0.3 * (Math.abs(wx) + Math.abs(wz) + Math.abs(dwy) * 0.4 + 0.15));
              tmp.copy(air).sub(vel).multiplyScalar(rb.drag); tmp.y -= 9.81 * 0.85; tmp.x += Math.cos(rb.a) * 2.2; tmp.z += Math.sin(rb.a) * 2.2;
              const nx = q.x + (q.x - pq.x) * 0.985 + tmp.x * hs * hs, ny = q.y + (q.y - pq.y) * 0.985 + tmp.y * hs * hs, nz = q.z + (q.z - pq.z) * 0.985 + tmp.z * hs * hs;
              pq.copy(q); q.set(nx, ny, nz);
            }
            rb.nodes[0].set(ts.anchor.x + Math.cos(rb.a) * 0.045, ts.anchor.y, ts.anchor.z + Math.sin(rb.a) * 0.045);
            for (let it = 0; it < 4; it++) {
              for (let j = 1; j < N; j++) {
                const a = rb.nodes[j - 1], b = rb.nodes[j]; tmp.copy(b).sub(a); const d = tmp.length() || 1e-6; const k = (d - ts.segL) / d;
                if (j === 1) b.addScaledVector(tmp, -k); else { a.addScaledVector(tmp, k * 0.5); b.addScaledVector(tmp, -k * 0.5); }
              }
            }
            // 콘 몸체 아래로는 파고들지 않게
            for (let j = 1; j < N; j++) { const q = rb.nodes[j]; const dx = q.x - ts.anchor.x, dz = q.z - ts.anchor.z, rr = Math.hypot(dx, dz); const below = ts.anchor.y - q.y; const cr = 0.03 + below * 0.13; if (below > 0 && rr < cr) { const f = cr / (rr || 1e-4); q.x = ts.anchor.x + dx * f; q.z = ts.anchor.z + dz * f; } }
          }
          const pa = rb.mesh.geometry.attributes.position;
          for (let j = 0; j < rb.nodes.length; j++) { const q = rb.nodes[j]; const w = j === 0 ? 0.4 : 1; pa.setXYZ(j * 2, q.x - rb.side.x * w, q.y, q.z - rb.side.z * w); pa.setXYZ(j * 2 + 1, q.x + rb.side.x * w, q.y, q.z + rb.side.z * w); }
          pa.needsUpdate = true; rb.mesh.geometry.computeVertexNormals();
        }
      }
    }
    setLines(v) { if (this.fieldLines) this.fieldLines.visible = !!v; }
    setClass(cls) {
      if (this.drone) this.scene.remove(this.drone);
      this.drone = buildDrone(cls, this.env); this.cls = cls; this.scene.add(this.drone); this.powerT = performance.now() / 1000;
      this.drone.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.parts = this.drone.userData.parts;
      this.defect = null; this.applyDefect(null);
    }
    // 비행 전 점검용 결함 표시
    applyDefect(d) {
      const pr = this.parts; if (!pr) return;
      const THREE = T();
      this.defect = d;
      pr.props.forEach((p) => { p.blades[1].scale.x = 1; })
      pr.arms.forEach((a) => { a.g.rotation.x = 0; a.g.rotation.z = 0; });
      pr.locks.forEach((l) => { l.scale.set(1, 1, 1); });
      const b = pr.battery; b.position.copy(b.userData.base); b.rotation.set(0, 0, 0);
      pr.gps.rotation.set(0, 0, 0); pr.skid.rotation.set(0, 0, 0); pr.skid.position.set(0, 0, 0);
      if (!d) return;
      if (d.type === 'prop') { const p = pr.props[d.i % pr.props.length]; p.blades[1].scale.x = 0.68; }
      if (d.type === 'arm') { const a = pr.arms[d.i % pr.arms.length]; a.g.rotation.x = -0.11; const l = pr.locks[d.i % pr.locks.length]; l.scale.set(1.25, 1.6, 1.25); }
      if (d.type === 'battery') { b.position.y += 0.045; b.position.z += 0.05; b.rotation.x = 0.12; }
      if (d.type === 'gps') { pr.gps.rotation.z = 0.5; }
      if (d.type === 'skid') { pr.skid.rotation.z = 0.08; pr.skid.position.y = 0.02; }
    }
    partPos(kind, i) {
      const pr = this.parts; const THREE = T(); const w = new THREE.Vector3();
      let o = null;
      if (kind === 'prop') o = pr.props[i || 0].g; else if (kind === 'arm' || kind === 'lock') o = pr.locks[i || 0]; else if (kind === 'motor') o = pr.motors[i || 0];
      else if (kind === 'battery') o = pr.battery; else if (kind === 'gps') o = pr.gps; else if (kind === 'skid') o = pr.skid; else o = this.drone;
      o.getWorldPosition(w); return w;
    }
    resize() {
      const w = this.el.clientWidth || window.innerWidth, h = this.el.clientHeight || window.innerHeight;
      this.r.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    }
    setQuality(q) { this.r.setPixelRatio(q === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 2)); this.r.shadowMap.enabled = q !== 'low'; this.resize(); }
    setupMouse() {
      const el = this.r.domElement; let drag = null;
      el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; });
      window.addEventListener('pointerup', () => { drag = null; });
      window.addEventListener('pointermove', (e) => {
        if (!drag || (this.camMode !== 'orbit' && this.camMode !== 'inspect' && this.camMode !== 'tour')) return;
        this.orbit.yaw -= (e.clientX - drag.x) * 0.006; this.orbit.pitch = U.clamp(this.orbit.pitch + (e.clientY - drag.y) * 0.005, 0.05, 1.45);
        drag = { x: e.clientX, y: e.clientY };
      });
      el.addEventListener('wheel', (e) => { this.zoom(e.deltaY > 0 ? -1 : 1); e.preventDefault(); }, { passive: false });
    }
    setGuide(g) {
      const THREE = T(); const G = this.guide;
      while (G.children.length) { const c = G.children.pop(); c.geometry && c.geometry.dispose(); }
      if (!g) return;
      const m = new THREE.MeshBasicMaterial({ color: g.color || 0x1e90ff, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide });
      const em = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false });
      // 바닥에 허용범위 그림자(발자국)를 진하게 깔아 위치를 알아보기 쉽게
      const fm = new THREE.MeshBasicMaterial({ color: g.color || 0x1565ff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
      const W = g.w || DS.TOL.pos;
      const foot = (geo, pos, rotY) => { const f = new THREE.Mesh(geo, fm); f.rotation.x = -Math.PI / 2; if (rotY) f.rotation.z = rotY; f.position.copy(pos); f.position.y = 0.04; G.add(f); };
      const addBox = (geo, pos, rotY, rotZ) => {
        const mesh = new THREE.Mesh(geo, m); mesh.position.copy(pos); if (rotY) mesh.rotation.y = rotY; if (rotZ) mesh.rotation.z = rotZ; G.add(mesh);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), em); e.position.copy(pos); e.rotation.copy(mesh.rotation); G.add(e);
      };
      if (g.kind === 'box') { addBox(new THREE.BoxGeometry(g.hx * 2, g.hy * 2, g.hz * 2), v3(g.x, g.y, g.z)); foot(new THREE.PlaneGeometry(g.hx * 2, g.hz * 2), v3(g.x, 0, g.z)); }
      if (g.kind === 'path') {
        const dx = g.x1 - g.x0, dz = g.z1 - g.z0, dy = g.y1 - g.y0, L = Math.hypot(dx, dz);
        const len3 = Math.hypot(L, dy);
        const geo = new THREE.BoxGeometry(W * 2, g.h * 2, len3);
        foot(new THREE.PlaneGeometry(W * 2, L), v3((g.x0 + g.x1) / 2, 0, (g.z0 + g.z1) / 2), Math.atan2(dx, dz));
        const mesh = new THREE.Mesh(geo, m); mesh.position.copy(v3((g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2, (g.z0 + g.z1) / 2));
        const yaw = Math.atan2(dx, dz); mesh.rotation.order = 'YXZ'; mesh.rotation.y = -yaw; mesh.rotation.x = Math.atan2(dy, L);
        G.add(mesh); const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), em); e.position.copy(mesh.position); e.rotation.copy(mesh.rotation); G.add(e);
      }
      if (g.kind === 'arc') {
        const geo = new THREE.RingGeometry(g.r - W, g.r + W, 96);
        { const f = new THREE.Mesh(geo, fm); f.rotation.x = -Math.PI / 2; f.position.copy(v3(g.cx, 0.04, g.cz)); G.add(f); }
        for (const rr of [g.r - W, g.r + W]) for (const dy of [-g.h, g.h]) { const pts = []; for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2; pts.push(v3(g.cx + Math.cos(a) * rr, g.y + dy, g.cz + Math.sin(a) * rr)); } G.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), em)); } const mesh = new THREE.Mesh(geo, m); mesh.rotation.x = -Math.PI / 2; mesh.position.copy(v3(g.cx, g.y, g.cz)); G.add(mesh);
        for (const dy of [-g.h, g.h]) { const pts = []; for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2; pts.push(v3(g.cx + Math.cos(a) * g.r, g.y + dy, g.cz + Math.sin(a) * g.r)); } G.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), em)); }
      }
      if (g.target) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.04, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9 }));
        ring.rotation.x = Math.PI / 2; ring.position.copy(v3(g.target.x, g.target.y, g.target.z)); G.add(ring);
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v3(g.target.x, 0, g.target.z), v3(g.target.x, g.target.y, g.target.z)]), new THREE.LineDashedMaterial({ color: 0xffd23f, dashSize: 0.3, gapSize: 0.2 }));
        ln.computeLineDistances(); G.add(ln);
      }
    }
    clearTrail() { this.trailPts = []; this.trail.geometry.setFromPoints([]); this.trailForce = false; }
    // 다시 보기용: 시뮬레이션 좌표 배열로 궤적 지정
    setTrail(pts) { this.trailForce = !!pts; this.trailPts = pts ? pts.map((p) => v3(p[0], p[1], p[2])) : []; this.trail.geometry.setFromPoints(this.trailPts); }
    // 위반 지점 표시 (빨간 링 + 기둥 + 사유)
    setMarker(m) {
      const THREE = T();
      if (this.marker) { this.scene.remove(this.marker); this.marker = null; }
      if (!m) return;
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.07, 10, 48), new THREE.MeshBasicMaterial({ color: 0xff3b4f, transparent: true, opacity: 0.95, depthTest: false }));
      ring.rotation.x = Math.PI / 2; ring.position.copy(v3(m.x, m.y, m.z)); ring.renderOrder = 10; g.add(ring);
      const pole = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v3(m.x, 0, m.z), v3(m.x, m.y, m.z)]), new THREE.LineDashedMaterial({ color: 0xff3b4f, dashSize: 0.25, gapSize: 0.15 }));
      pole.computeLineDistances(); g.add(pole);
      const lab = textSprite('위반 · ' + m.text, { size: 44, bg: 'rgba(200,30,50,0.9)', scale: 0.7, depthTest: false }); lab.position.copy(v3(m.x, m.y + 1.4, m.z)); lab.renderOrder = 11; g.add(lab);
      g.userData.ring = ring; this.marker = g; this.scene.add(g);
    }
    update(st, dt, opt) {
      const THREE = T(); opt = opt || {};
      const d = this.drone; if (!d) return;
      d.position.copy(v3(st.x, st.y, st.z));
      d.rotation.order = 'YXZ'; d.rotation.y = -U.rad(st.yaw); d.rotation.x = -U.rad(st.pitch || 0); d.rotation.z = -U.rad(st.roll || 0);
      // 프로펠러
      // 시동이 걸려 있으면 항상 회전: 블레이드는 잔상처럼 보이는 속도로 돌고, 회전 원판이 함께 돔
      const spin = st.thrust || 0; const ud = d.userData; const on = !!st.armed && !st.crashed;
      for (const p of ud.parts.props) {
        const w = on ? 17 + spin * 16 : (spin > 0.01 ? spin * 40 : 0);   // 화면에서 보이는 회전 속도 (rad/s)
        p.g.rotation.y += p.dir * dt * w;
        p.blur.rotation.z += p.dir * dt * (on ? 31 + spin * 20 : 0);
        const f = U.clamp((spin - 0.15) / 0.45, 0, 1);
        p.blur.material.opacity = on ? 0.35 + 0.5 * f : 0; p.blur.visible = on;
        p.blade.visible = true; p.mat.opacity = on ? 1 - 0.55 * f : 1;
      }
      // LED 깜빡임
      // 앞 빨간 LED 상시 점등, 뒤 초록 LED: 전원 후 4초마다 GPS 두 번 / 자세(ATTI) 한 번 점멸
      const tt = performance.now() / 1000; const ph = ((tt - this.powerT) % 4 + 4) % 4;
      const blink = st.mode === 'ATTI' ? ph < 0.2 : (ph < 0.2 || (ph > 0.45 && ph < 0.65));
      for (const l of ud.front) l.visible = true; for (const l of ud.rear) l.visible = blink;
      // 그림자 카메라를 기체에 맞춤
      const tgt = v3(st.x, 0, st.z);
      if (this.camMode === 'top' || this.camMode === 'tour') tgt.set(0, 0, -30);
      this.sun.target.position.copy(tgt); this.sun.position.copy(tgt).add(this.sunOff);
      const big = this.camMode === 'top' || this.camMode === 'tour';
      const sh = this.sun.shadow.camera; const ext = big ? 50 : 14; if (sh.right !== ext) { sh.left = -ext; sh.right = ext; sh.top = ext; sh.bottom = -ext; sh.updateProjectionMatrix(); }
      // 풍향계
      if (opt.wind) {
        const w = opt.wind; const sp = Math.hypot(w.vx, w.vz);
        this.sock.rotation.y = Math.atan2(w.vz, w.vx);
        this.sock.rotation.z = -U.clamp(1.25 - sp * 0.28, 0.05, 1.25) + Math.sin(tt * 3) * 0.04 * sp;
      }
      // 궤적
      if (opt.trail && !st.onGround && !this.trailForce) {
        const last = this.trailPts[this.trailPts.length - 1]; const pnow = v3(st.x, st.y, st.z);
        if (!last || last.distanceTo(pnow) > 0.25) { this.trailPts.push(pnow); if (this.trailPts.length > 900) this.trailPts.shift(); this.trail.geometry.setFromPoints(this.trailPts); }
      }
      this.trail.visible = !!opt.trail || !!this.trailForce;
      if (this.marker) { const r = this.marker.userData.ring; const k = 1 + 0.15 * Math.sin(performance.now() / 160); r.scale.set(k, k, k); }
      this.updateTassels(dt, opt.wind, st);
      this.updateCamera(st, dt);
    }
    updateCamera(st, dt) {
      const THREE = T(); const cam = this.cam; const dp = v3(st.x, st.y + 0.4, st.z);
      this.pilot.visible = this.camMode !== 'pilot';
      const k = 1 - Math.exp(-dt * 6);
      cam.up.set(0, 1, 0);
      this.birdZ += ((Math.abs(st.z - P.A.z) < 12 ? P.A.z : st.z - Math.sign(st.z - P.A.z) * 12) - this.birdZ) * k;
      this.aimBird(this.pipCam);
      if (this.camMode === 'bird') { this.aimBird(cam); cam.fov += (70 - cam.fov) * k; cam.updateProjectionMatrix(); this.labels.visible = !!this.showLabels; return; }
      if (this.camMode === 'pilot') {
        // 큰 기동(삼각비행 등)에서는 조종석 뒤·위로 물러나 전체가 보이게 (frame 힌트, 부드럽게 전환)
        const fr = this.frame; const kk = 1 - Math.exp(-dt * 1.6);
        this.frameH = (this.frameH || 0) + ((fr ? 1 : 0) - (this.frameH || 0)) * kk;
        const h = this.frameH; if (fr) this.lastFrame = fr; const F = this.lastFrame || { back: 0, up: 0, fov: 45, blend: 0 };
        cam.position.set(0, 1.65 + F.up * h, F.back * h);
        const want = dp.clone(); if (F.center) want.lerp(v3(F.center.x, F.center.y, F.center.z), F.blend * h);
        this.look.lerp(want, k);
        cam.lookAt(this.look);
        const dist = cam.position.distanceTo(dp);
        const autoF = this.autoZoom ? this.fovBase * U.clamp(26 / dist, 0.42, 1) : this.fovBase;
        const fov = autoF + (Math.max(autoF, F.fov) - autoF) * h;
        cam.fov += (fov - cam.fov) * k; cam.updateProjectionMatrix();
      } else if (this.camMode === 'chase') {
        // 조종자 쪽 뒤·위에서 따라감
        const back = new THREE.Vector3(st.x * 0.15, 0, 0);
        const want = new THREE.Vector3(st.x - back.x * 0, st.y + 3.2, -(st.z - 8));
        cam.position.lerp(want, k); this.look.lerp(dp, k); cam.lookAt(this.look);
        cam.fov += (55 - cam.fov) * k; cam.updateProjectionMatrix();
      } else if (this.camMode === 'top') {
        cam.position.lerp(new THREE.Vector3(0, 92, -12), k); this.look.lerp(new THREE.Vector3(0, 0, -33), k); cam.lookAt(this.look);
        cam.fov += (50 - cam.fov) * k; cam.updateProjectionMatrix();
      } else {
        const o = this.orbit; const t = this.camMode === 'inspect' ? o.target : (this.camMode === 'tour' ? new THREE.Vector3(0, 0, -30) : dp);
        const want = new THREE.Vector3(t.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, t.y + Math.sin(o.pitch) * o.dist, t.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
        cam.position.lerp(want, this.camMode === 'inspect' ? 1 - Math.exp(-dt * 5) : 1); this.look.lerp(t, this.camMode === 'inspect' ? 1 - Math.exp(-dt * 5) : 1); cam.lookAt(this.look);
        cam.fov += (45 - cam.fov) * k; cam.updateProjectionMatrix();
      }
      this.labels.visible = !!this.showLabels;
    }
    // 중앙 호버링콘(A) 위 약 25m 에서 내려다보는 시점 (조종자 쪽이 화면 아래)
    aimBird(c) { c.up.set(0, 0, -1); c.position.set(0, this.birdH, -this.birdZ); c.lookAt(0, 0, -this.birdZ); }
    // 확대(+1) / 축소(-1): 조종자=화각, 버드아이=높이, 관전=거리
    zoom(dir) {
      if (this.camMode === 'pilot') this.fovBase = U.clamp(this.fovBase - dir * 4, 12, 75);
      else if (this.camMode === 'bird') this.birdH = U.clamp(this.birdH * (dir > 0 ? 0.88 : 1.14), 8, 70);
      else this.orbit.dist = U.clamp(this.orbit.dist * (dir > 0 ? 0.88 : 1.14), 1.2, 160);
    }
    resetZoom() { this.fovBase = 45; this.birdH = 26; }
    pipRect() { const W = this.el.clientWidth || window.innerWidth, H = this.el.clientHeight || window.innerHeight; const w = Math.round(Math.min(320, W * 0.3)), h = Math.round(w * 0.6); return { w, h, right: 14, bottom: W < 760 ? 110 : 132, W, H }; }
    render() {
      const r = this.r; r.render(this.scene, this.cam);
      if (this.pip && this.camMode !== 'bird') {
        const p = this.pipRect(); const x = p.W - p.w - p.right, y = p.bottom;
        this.pipCam.aspect = p.w / p.h; this.pipCam.updateProjectionMatrix();
        const fogOld = this.scene.fog; this.scene.fog = null;
        r.setScissorTest(true); r.setViewport(x, y, p.w, p.h); r.setScissor(x, y, p.w, p.h);
        r.render(this.scene, this.pipCam);
        r.setScissorTest(false); r.setViewport(0, 0, p.W, p.H); this.scene.fog = fogOld;
      }
    }
  }

  DS.Renderer = Renderer; DS.v3 = v3;
})(globalThis.DS = globalThis.DS || {});
