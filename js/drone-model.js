/* 기체 3D 모델 — 25kg 초과급 방제형 쿼드콥터(1종) / 중형 쿼드콥터(2종)
 * three 좌표: 기수 = -z, 오른쪽 = +x, 위 = +y, 원점 = 스키드 바닥 중앙
 */
(function (DS) {
  'use strict';
  const T = () => window.THREE;

  function roundedRectShape(w, h, r) {
    const THREE = T(); const s = new THREE.Shape(); const x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
  }
  // 둥근 모서리 상자 (가로 w, 높이 h, 길이 d)
  function roundedBox(w, h, d, r, mat) {
    const THREE = T();
    const g = new THREE.ExtrudeGeometry(roundedRectShape(w - 2 * r, d - 2 * r, Math.min(r, (w - 2 * r) / 2, (d - 2 * r) / 2) * 0.6), { depth: h - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 4, curveSegments: 8 });
    g.rotateX(Math.PI / 2); g.translate(0, h / 2 - r, 0); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
  }
  // 두 점을 잇는 관
  function tube(a, b, r0, r1, mat, seg) {
    const THREE = T(); const d = new THREE.Vector3().subVectors(b, a); const len = d.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, seg || 14), mat);
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    m.castShadow = true; return m;
  }
  // 프로펠러 블레이드: 평면형(뿌리 좁고 30% 지점 최대, 끝은 둥글게) + 비틀림
  function bladeGeometry(R, chord, thick) {
    const THREE = T(); const sh = new THREE.Shape();
    const pts = [];
    const N = 22;
    for (let i = 0; i <= N; i++) { const t = i / N; const c = chord * (t < 0.3 ? 0.45 + 0.55 * Math.sin(t / 0.3 * Math.PI / 2) : 1 - 0.55 * Math.pow((t - 0.3) / 0.7, 1.6)); pts.push([t * R, c]); }
    sh.moveTo(0, -chord * 0.22);
    for (const [x, c] of pts) sh.lineTo(x, -c * 0.38);
    sh.quadraticCurveTo(R + chord * 0.12, 0, R, pts[N][1] * 0.62);
    for (let i = N; i >= 0; i--) sh.lineTo(pts[i][0], pts[i][1] * 0.62);
    sh.lineTo(0, chord * 0.22);
    const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.4, bevelSize: thick * 0.4, bevelSegments: 2, curveSegments: 6, steps: 1 });
    g.rotateX(-Math.PI / 2); g.translate(0, 0, 0);
    // 비틀림: 뿌리 24° → 끝 9°
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); const t = Math.max(0, Math.min(1, x / R));
      const a = (24 - 15 * t) * Math.PI / 180; const c = Math.cos(a), s = Math.sin(a);
      pa.setY(i, y * c - z * s); pa.setZ(i, y * s + z * c);
    }
    g.computeVertexNormals(); return g;
  }
  let blurTex = null;
  function propBlurTexture() {
    if (blurTex) return blurTex;
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
    gr.addColorStop(0, 'rgba(20,22,26,0.0)'); gr.addColorStop(0.18, 'rgba(20,22,26,0.55)'); gr.addColorStop(0.55, 'rgba(25,27,31,0.32)');
    gr.addColorStop(0.86, 'rgba(25,27,31,0.22)'); gr.addColorStop(0.9, 'rgba(230,230,230,0.35)'); gr.addColorStop(0.97, 'rgba(230,230,230,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    // 회전이 보이도록 블레이드 잔상 두 줄기
    for (const a0 of [0, Math.PI]) for (let k = 0; k < 14; k++) {
      const a = a0 + k * 0.06; g.strokeStyle = `rgba(18,20,24,${0.32 * (1 - k / 14)})`; g.lineWidth = 9 - k * 0.4;
      g.beginPath(); g.moveTo(128 + Math.cos(a) * 26, 128 + Math.sin(a) * 26); g.lineTo(128 + Math.cos(a) * 118, 128 + Math.sin(a) * 118); g.stroke();
    }
    blurTex = new (T().CanvasTexture)(c); blurTex.encoding = T().sRGBEncoding; return blurTex;
  }
  let glow = null;
  function glowTex() {
    if (glow) return glow;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); glow = new (T().CanvasTexture)(c); return glow;
  }

  function build(cls, env) {
    const THREE = T(); const P = DS.PRESETS[cls];
    const big = cls === 1; const s = P.frame ? (P.frame.s || 1.0) : 0.78;
    const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
    const std = (o) => { const envI = o.envI; o = Object.assign({}, o); delete o.envI; const m = new THREE.MeshStandardMaterial(o); if (env) { m.envMap = env; m.envMapIntensity = envI || 0.9; } return m; };
    const phys = (o) => { const m = new THREE.MeshPhysicalMaterial(o); if (env) { m.envMap = env; m.envMapIntensity = 1.1; } return m; };
    const M = {
      shell: phys({ color: big ? 0xf3f5f7 : 0xe9ecef, roughness: 0.32, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.18 }),
      shell2: phys({ color: 0x2a2e35, roughness: 0.45, metalness: 0.05, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
      frame: std({ color: 0x23262b, roughness: 0.5, metalness: 0.2, envI: 0.45 }),
      carbon: std({ color: 0x15171a, roughness: 0.3, metalness: 0.3, envI: 0.35 }),
      alu: std({ color: 0x9ea6b0, roughness: 0.28, metalness: 0.9 }),
      aluDark: std({ color: 0x3b4048, roughness: 0.35, metalness: 0.85 }),
      orange: phys({ color: 0xff6a13, roughness: 0.35, clearcoat: 0.6 }),
      glass: phys({ color: 0x0d1117, roughness: 0.05, metalness: 0.2, clearcoat: 1 }),
      prop: std({ color: 0x131417, roughness: 0.35, metalness: 0.1, envI: 0.5 }),
      rubber: std({ color: 0x111214, roughness: 0.9 }),
      batt: phys({ color: 0x2c3138, roughness: 0.5, clearcoat: 0.3 }),
      blue: std({ color: 0x2f80ed, roughness: 0.4, emissive: 0x0b2a55, emissiveIntensity: 0.6 }),
    };
    const parts = { props: [], arms: [], motors: [], locks: [], battery: null, skid: null, gps: null };
    const hy = (P.frame ? (P.frame.hy || 0.47) : 0.5) * s;   // 몸체 중심 높이 (스키드 바닥 기준)
    // 몸체 중심 → 모터 축 수평 거리. 기체 크기가 주어지면 모터 바깥 끝이 가로·세로 L·W 에 맞게
    const n = P.rotors;
    const motorOut = 0.067 * s;
    const armLen = P.frame ? (n === 6 ? P.frame.L / 2 - motorOut : (P.frame.L / 2 - motorOut) / Math.SQRT1_2) : P.span / 2 - P.propR;
    const armY = hy + 0.02 * s;

    // ── 몸체 ──
    const core = roundedBox(0.44 * s, 0.13 * s, 0.6 * s, 0.035 * s, M.frame); core.position.y = hy - 0.065 * s; body.add(core);
    const lower = roundedBox(0.3 * s, 0.07 * s, 0.42 * s, 0.025 * s, M.shell2); lower.position.y = hy - 0.15 * s; body.add(lower);
    // 캐노피: 회전체 돔을 앞뒤로 늘림
    const prof = []; for (let i = 0; i <= 16; i++) { const t = i / 16; prof.push(new THREE.Vector2(Math.max(0.001, 0.25 * s * Math.cos(t * Math.PI / 2) ** 0.7), 0.17 * s * Math.sin(t * Math.PI / 2))); }
    const canG = new THREE.LatheGeometry(prof, 48); const canopy = new THREE.Mesh(canG, M.shell);
    canopy.scale.set(0.95, 1, 1.32); canopy.position.y = hy; canopy.castShadow = true; body.add(canopy);
    // 캐노피 둘레 띠 + 앞쪽 주황 띠
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25 * s, 0.012 * s, 8, 48), M.shell2); rim.rotation.x = Math.PI / 2; rim.scale.set(0.95, 1.32, 1); rim.position.y = hy + 0.004; body.add(rim);
    const stripeG = new THREE.TorusGeometry(0.235 * s, 0.009 * s, 6, 24, Math.PI * 0.55); const stripe = new THREE.Mesh(stripeG, M.orange);
    stripe.rotation.x = Math.PI / 2; stripe.rotation.z = Math.PI * 1.225; stripe.scale.set(0.95, 1.32, 1); stripe.position.y = hy + 0.05 * s; body.add(stripe);
    // 앞 유리(센서 창) + 전방 카메라
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.1 * s, 24, 12, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.32, Math.PI * 0.26), M.glass);
    visor.scale.set(1.1, 0.8, 1); visor.position.set(0, hy + 0.04 * s, -0.24 * s); visor.rotation.y = Math.PI; body.add(visor);
    const camBox = roundedBox(0.09 * s, 0.06 * s, 0.07 * s, 0.012 * s, M.shell2); camBox.position.set(0, hy - 0.2 * s, -0.22 * s); body.add(camBox);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.018 * s, 0.022 * s, 0.02 * s, 20), M.glass); lens.rotation.x = Math.PI / 2; lens.position.set(0, hy - 0.17 * s, -0.26 * s); body.add(lens);
    // 전방 라이트 바
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.012 * s, 0.01 * s), new THREE.MeshBasicMaterial({ color: 0xfff6e0 })); lightBar.position.set(0, hy - 0.06 * s, -0.305 * s); body.add(lightBar);
    // 냉각 통풍구
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.008 * s, 0.03 * s, 0.07 * s), M.carbon); v.position.set(sx * 0.222 * s, hy - 0.065 * s, (0.05 + i * 0.035) * s); body.add(v); }

    // ── 스마트 배터리 (위에서 끼우는 방식) ──
    const batt = new THREE.Group();
    const bMain = roundedBox(0.2 * s, 0.13 * s, 0.26 * s, 0.02 * s, M.batt); batt.add(bMain);
    const bTop = roundedBox(0.205 * s, 0.02 * s, 0.265 * s, 0.008 * s, M.shell2); bTop.position.y = 0.13 * s; batt.add(bTop);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05 * s, 0.009 * s, 8, 20, Math.PI), M.frame); handle.position.y = 0.15 * s; batt.add(handle);
    for (let i = 0; i < 4; i++) { const led = new THREE.Mesh(new THREE.BoxGeometry(0.012 * s, 0.005 * s, 0.006 * s), M.blue); led.position.set((-0.03 + i * 0.02) * s, 0.09 * s, -0.132 * s); batt.add(led); }
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.05 * s, 0.03 * s, 0.015 * s), M.orange); latch.position.set(0, 0.07 * s, 0.135 * s); batt.add(latch);
    batt.position.set(0, hy + 0.05 * s, 0.06 * s); body.add(batt); parts.battery = batt; batt.userData = { base: batt.position.clone(), latch };

    // ── RTK/GPS 안테나 2개 ──
    const gps = new THREE.Group();
    for (const sx of [-1, 1]) {
      const mast = tube(new THREE.Vector3(sx * 0.16 * s, 0, 0), new THREE.Vector3(sx * 0.16 * s, 0.12 * s, 0), 0.008 * s, 0.008 * s, M.carbon, 8); gps.add(mast);
      const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.045 * s, 0.05 * s, 0.025 * s, 24), M.shell); puck.position.set(sx * 0.16 * s, 0.13 * s, 0); puck.castShadow = true; gps.add(puck);
      const capT = new THREE.Mesh(new THREE.SphereGeometry(0.045 * s, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.shell); capT.scale.y = 0.35; capT.position.set(sx * 0.16 * s, 0.142 * s, 0); gps.add(capT);
    }
    gps.position.set(0, hy + 0.02 * s, 0.24 * s); body.add(gps); parts.gps = gps;

    // ── 암·모터·프로펠러 ──
    const front = [], rear = [];
    for (let i = 0; i < n; i++) {
      const a = (n === 6 ? Math.PI / 6 : Math.PI / 4) + i * (Math.PI * 2 / n);   // 헥사: 앞 ±30°, 옆 ±90°, 뒤 ±150°
      const isRear = Math.cos(a) < -0.2;
      const isFront = Math.cos(a) > 0.2; // 위쪽(-z) = 기수
      const arm = new THREE.Group(); arm.position.set(0, armY, 0); arm.rotation.y = -a; body.add(arm);
      // 접이식 관절 (몸체 쪽)
      const hinge = roundedBox(0.075 * s, 0.07 * s, 0.09 * s, 0.012 * s, M.aluDark); hinge.position.set(0, -0.035 * s, -0.27 * s); arm.add(hinge);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.01 * s, 0.01 * s, 0.085 * s, 12), M.alu); pin.position.set(0, 0, -0.27 * s); arm.add(pin);
      const tubeM = tube(new THREE.Vector3(0, 0, -0.31 * s), new THREE.Vector3(0, 0, -armLen + 0.05 * s), 0.036 * s, 0.03 * s, M.carbon, 18); arm.add(tubeM);
      // 잠금 슬리브 (점검 대상)
      const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * s, 0.04 * s, 0.07 * s, 20), M.orange); lock.rotation.x = Math.PI / 2; lock.position.set(0, 0, -0.36 * s); arm.add(lock);
      // 모터 마운트 + ESC
      const mount = roundedBox(0.07 * s, 0.05 * s, 0.1 * s, 0.01 * s, M.aluDark); mount.position.set(0, -0.015 * s, -armLen); arm.add(mount);
      const esc = roundedBox(0.05 * s, 0.03 * s, 0.11 * s, 0.008 * s, M.frame); esc.position.set(0, -0.055 * s, -armLen + 0.13 * s); arm.add(esc);
      // 모터: 고정자 하우징 + 방열핀 + 회전 벨
      const motor = new THREE.Group(); motor.position.set(0, 0.035 * s, -armLen); arm.add(motor);
      const stator = new THREE.Mesh(new THREE.CylinderGeometry(0.058 * s, 0.062 * s, 0.05 * s, 32), M.aluDark); stator.castShadow = true; motor.add(stator);
      for (let k = 0; k < 16; k++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.006 * s, 0.045 * s, 0.014 * s), M.aluDark); const fa = k / 16 * Math.PI * 2; fin.position.set(Math.cos(fa) * 0.064 * s, 0, Math.sin(fa) * 0.064 * s); fin.rotation.y = -fa; motor.add(fin); }
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * s, 0.06 * s, 0.035 * s, 32), M.alu); bell.position.y = 0.042 * s; bell.castShadow = true; motor.add(bell);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06 * s, 0.004 * s, 6, 32), isFront ? M.orange : M.frame); ring.rotation.x = Math.PI / 2; ring.position.y = 0.06 * s; motor.add(ring);
      // 모터 아래 LED (앞 빨강 상시 / 뒤 초록 점멸)
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.018 * s, 12, 8), new THREE.MeshBasicMaterial({ color: isFront ? 0xff2a2a : 0x22ff66 }));
      led.position.set(0, -0.045 * s, -armLen - 0.02 * s); arm.add(led); if (isFront) front.push(led); else if (isRear) rear.push(led); else led.visible = false;
      const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: isFront ? 0xff2020 : 0x20ff60, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
      g.scale.setScalar(isFront ? 0.32 : 0.45); led.add(g);
      // 프로펠러 (2엽 접이식)
      const prop = new THREE.Group(); prop.position.set(0, 0.105 * s, -armLen); arm.add(prop);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035 * s, 0.045 * s, 0.03 * s, 24), M.aluDark); prop.add(hub);
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.03 * s, 0.035 * s, 24), M.alu); spinner.position.y = 0.032 * s; prop.add(spinner);
      const bladesG = new THREE.Group(); prop.add(bladesG);
      const bg = bladeGeometry(P.propR - 0.03 * s, (big ? 0.085 : 0.07) * s, 0.006 * s);
      const tipM = new THREE.MeshStandardMaterial({ color: isFront ? 0xff3b2f : 0xf2f2f2, roughness: 0.4 });
      const blades = []; const bladeMat = M.prop.clone(); bladeMat.transparent = true;
      for (const side of [0, 1]) {
        const holder = new THREE.Group(); holder.rotation.y = side * Math.PI; bladesG.add(holder);
        const b = new THREE.Mesh(bg, bladeMat); b.position.x = 0.03 * s; b.castShadow = true; holder.add(b);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.05 * s, 0.009 * s, 0.045 * s), tipM); tip.position.set(P.propR - 0.06 * s, 0.002, 0.004); b.add(tip);
        blades.push(b);
      }
      const blur = new THREE.Mesh(new THREE.CircleGeometry(P.propR, 48), new THREE.MeshBasicMaterial({ map: propBlurTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      blur.rotation.x = -Math.PI / 2; blur.position.set(0, 0.11 * s, -armLen); arm.add(blur);
      parts.props.push({ g: prop, blur, dir: i % 2 ? 1 : -1, blade: bladesG, blades, mat: bladeMat });
      parts.arms.push({ g: arm, tube: tubeM, a, isFront }); parts.motors.push(motor); parts.locks.push(lock);
    }

    // ── 랜딩기어: 본체의 붐대 뿌리 4곳에서 대각선으로 내려오는 다리 + 좌우 스키드 ──
    const skid = new THREE.Group();
    const dTop = 0.2 * s;                                // 붐대 뿌리 (본체 모서리)
    const tz = Math.SQRT1_2 * dTop;
    const fx = (P.skid.x || 0.32), fz0 = (P.skid.z || 0.38) * 0.78;   // 발 위치 (스키드 레일)
    const bot = 0.03 * s, ext = 0.12 * s, topY = hy - 0.11 * s;
    for (const side of [-1, 1]) {
      for (const fz of [-1, 1]) {
        const top = new THREE.Vector3(side * Math.SQRT1_2 * dTop, topY, fz * tz);
        const foot = new THREE.Vector3(side * fx, bot + 0.015 * s, fz * fz0);
        const mount = roundedBox(0.06 * s, 0.05 * s, 0.06 * s, 0.01 * s, M.aluDark); mount.position.copy(top); mount.position.y -= 0.01 * s; skid.add(mount);
        skid.add(tube(top, foot, 0.023 * s, 0.018 * s, M.carbon));
        const tee = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.03 * s, 0.05 * s, 14), M.aluDark); tee.position.copy(foot); skid.add(tee);
      }
      skid.add(tube(new THREE.Vector3(side * fx, bot, -fz0 - ext), new THREE.Vector3(side * fx, bot, fz0 + ext), 0.019 * s, 0.019 * s, M.frame));
      for (const fz of [-1, 1]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.021 * s, 12, 8), M.rubber); cap.position.set(side * fx, bot, fz * (fz0 + ext)); skid.add(cap); }
      // 같은 쪽 앞뒤 다리 보강대
      const my = topY * 0.45 + bot * 0.55, mxs = Math.SQRT1_2 * dTop * 0.45 + fx * 0.55, mzs = tz * 0.45 + fz0 * 0.55;
      skid.add(tube(new THREE.Vector3(side * mxs, my, -mzs), new THREE.Vector3(side * mxs, my, mzs), 0.009 * s, 0.009 * s, M.carbon));
    }
    // 좌우 다리 사이 가로 보강대 (본체 아래)
    for (const fz of [-1, 1]) skid.add(tube(new THREE.Vector3(-Math.SQRT1_2 * dTop, topY - 0.02 * s, fz * tz), new THREE.Vector3(Math.SQRT1_2 * dTop, topY - 0.02 * s, fz * tz), 0.011 * s, 0.011 * s, M.carbon));
    body.add(skid); parts.skid = skid;

    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    root.userData = { parts, front, rear, body };
    return root;
  }

  DS.buildDroneModel = build;
})(globalThis.DS = globalThis.DS || {});
