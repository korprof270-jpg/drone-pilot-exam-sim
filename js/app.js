/* 드론 조종자 실기시험 시뮬레이터 — 화면 흐름과 게임 루프 */
(function (DS) {
  'use strict';
  const { U, FIELD, TOL } = DS; const P = FIELD.pts;
  const $ = (id) => document.getElementById(id);
  const f1 = (v) => U.fmt(v, 1);
  const SKEY = 'dps.settings.v1', HKEY = 'dps.history.v1';

  const settings = Object.assign({
    cls: 1, wind: 0, windDir: '90', ref: 4, normal: 1.0, aids: false, aidsExam: false, trail: false, zoom: true,
    voice: true, sound: true, oral: true, full: false, hq: true, hud: false, stepBar: true, edu: true,
  }, (() => { try { return JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; } })());
  // 기본 바람을 ‘없음’으로 바꾼 뒤 한 번만 적용 (이전에 저장된 1.5m/s 초기값 정리)
  if (!settings.windV2) { if (settings.wind === 1.5) settings.wind = 0; settings.windV2 = true; }
  const saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) { /* 무시 */ } };

  // ── 상태 ──
  const app = {
    state: 'menu', kind: null,        // kind: exam | practice | free | tour
    ses: null, demo: null, paused: false, failOpen: false,
    flightT: 0, armedT: 0, firstArm: null, lastDisarm: null,
    trace: [], fails: [], guideKey: null, camModes: ['pilot', 'bird', 'orbit'], camI: 0, examT: 0, examOn: false, airT: 0, candidate: null,
    pre: null, oral: null, post: null, callT: 0,
  };
  let R, inp, snd, drone, wind;

  // ── 시작 ──
  function boot() {
    if (!window.THREE) { $('loading').textContent = '3D 라이브러리를 불러오지 못했습니다. vendor/three.min.js 파일이 있는지 확인하세요.'; return; }
    R = new DS.Renderer($('view'));
    inp = new DS.Input(); snd = new DS.Sound();
    drone = new DS.Drone(settings.cls); wind = new DS.Wind();
    R.setClass(settings.cls); R.setQuality(settings.hq ? 'high' : 'low'); R.autoZoom = settings.zoom;
    DS.R = R; DS.drone = drone; DS.wind = wind; DS.snd = snd;
    applyWind();
    drone.reset({ x: P.H.x, z: P.H.z });
    document.body.classList.toggle('clean', !settings.hud);
    bindUI(); renderMenu(); toMenu();
    $('loading').hidden = true;
    let last = performance.now();
    const loop = (now) => { const dt = U.clamp((now - last) / 1000, 0, 0.05); last = now; if (dt > 0) frame(dt); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    document.addEventListener('pointerdown', () => snd.init(), { once: false });
    document.addEventListener('keydown', () => snd.init());
    if (matchMedia('(pointer: coarse)').matches) setupTouch();
  }

  function applyWind() {
    const dir = settings.windDir === 'rand' ? Math.floor(Math.random() * 8) * 45 : +settings.windDir;
    wind.set(+settings.wind, dir, 0.35);
  }

  // ── 메뉴 ──
  // 시작 화면 없이 바로 자유 비행 화면으로
  function toMenu() { R.applyDefect(null); R.pip = false; R.frame = null; R.frameH = 0; app.examOn = false; startFlight('free'); renderMenu(); }
  // 메뉴에서 창을 열 때 비행을 잠시 멈춤 (닫으면 이어서)
  function pauseFor() { if (app.state === 'flight' && !app.paused) { app.paused = true; app.coursePause = true; } }
  function gearOpen(v) { $('gearMenu').hidden = !v; $('gearBtn').classList.toggle('open', v); if (v) { updatePadStatus(); $('gmClass').textContent = `기체 바꾸기 (지금 ${settings.cls}종 → ${settings.cls === 1 ? 2 : 1}종)`; } }
  // 시험 중에 다른 메뉴로 나가려면 한 번 더 눌러 확인
  function leaveOk() {
    if (!(app.kind === 'exam' && ['flight', 'oral', 'preflight', 'post'].includes(app.state))) return true;
    const now = Date.now(); if (app.leaveAt && now - app.leaveAt < 4000) { app.leaveAt = 0; return true; }
    app.leaveAt = now; hint('시험 진행 중입니다 — 그만두려면 한 번 더 누르세요', 4); return false;
  }
  function hideAll() {
    for (const id of ['menu', 'hud', 'pre', 'hint', 'practiceModal', 'settingsModal', 'rcModal', 'criteriaModal', 'oralModal', 'failModal', 'pauseModal', 'postModal', 'reportModal', 'candModal', 'pipFrame', 'orbitHelp', 'testPick', 'courseModal', 'demoBar', 'courseEnd', 'coach', 'replayBar', 'oralHub']) $(id).hidden = true;
  }
  function renderMenu() {
    $('kbMode').textContent = inp.cfg.stickMode;
    const m2 = inp.cfg.stickMode === 2;
    const rows = m2
      ? [['W / S', '스로틀 (상승·하강)'], ['A / D', '러더 (기수 좌·우 회전)'], ['↑ / ↓', '엘리베이터 (전진·후진)'], ['← / →', '에일러론 (좌·우 이동)']]
      : [['↑ / ↓', '스로틀 (상승·하강)'], ['A / D', '러더 (기수 좌·우 회전)'], ['W / S', '엘리베이터 (전진·후진)'], ['← / →', '에일러론 (좌·우 이동)']];
    rows.push(['Shift', '스틱 끝까지'], ['Space', '시동 켜기/끄기 (지상)'], ['G', 'GPS ↔ 자세(ATTI) 모드'], ['E', '“비상” 구호'], ['C', '시점: 조종자 → 버드아이 → 관전'], ['B', '버드아이 작은 창 켜기/끄기'], ['R', '기동 다시 시작'], ['Esc', '일시정지']);
    $('kbKeys').innerHTML = rows.map(([k, v]) => `<span class="kbd">${k}</span><span>${v}</span>`).join('');
    let hist = []; try { hist = JSON.parse(localStorage.getItem(HKEY) || '[]'); } catch (e) { /* 무시 */ }
    $('hist').innerHTML = hist.length ? hist.slice(0, 12).map((h) => `<div><span>${h.date} · ${h.kind === 'oral' ? '구술' : h.cls + '종 ' + (h.kind === 'exam' ? '시험' : '연습')}${h.name ? ' · ' + esc(h.name) : ''}</span><span class="${h.passed ? 'tag-s' : 'tag-u'}">${h.passed ? '합격' : '불합격'} ${h.score || ''}</span></div>`).join('') : '<div class="muted">아직 기록이 없습니다</div>';
    updatePadStatus();
  }
  function updatePadStatus() {
    const p = inp.getPad();
    const html = p ? `<span class="chip on"><span class="dot"></span>${esc(shortId(p.id))}</span><span class="chip">${inp.cfg.map && inp.cfg.map.kind === 'rc' ? 'RC 송신기' : '게임패드'}</span>` : '<span class="chip"><span class="dot"></span>연결된 조종기 없음 · 키보드 사용</span>';
    if ($('padStatus').innerHTML !== html) $('padStatus').innerHTML = html;
  }
  const shortId = (id) => id.replace(/\(.*?Vendor.*?\)/i, '').replace(/\s+/g, ' ').trim().slice(0, 34);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ── 비행 시작 ──
  function setClass(cls) { settings.cls = cls; saveSettings(); drone.setClass(cls); R.setClass(cls); }
  function startFlight(kind, opt) {
    opt = opt || {};
    app.lastStart = { kind, opt };
    hideAll(); gearOpen(false); app.kind = kind; app.state = 'flight'; app.paused = false; app.coursePause = false; app.failOpen = false; app.demo = null; app.timeScale = 1;
    app.course = opt.course || null; app.courseDemo = !!opt.demo; app.seqRun = !!opt.seq;
    app.flightT = 0; app.airT = 0; app.trace = []; app.rec = { s: [], steps: [], segs: [], lastT: -1, key: '' }; app.fails = []; app.guideKey = null; app.firstArm = null; app.lastDisarm = null; app.armedT = 0;
    applyWind(); R.clearTrail(); R.showLabels = false;
    drone.setClass(settings.cls); R.setClass(settings.cls);
    if (kind === 'free') {
      app.ses = null; drone.reset({ x: P.H.x, z: P.H.z });
    } else {
      const edu = settings.edu ? DS.Exam.EDU : {};
      app.ses = new DS.Exam.Session({ cls: settings.cls, mode: kind === 'exam' ? 'exam' : 'practice', ids: opt.ids, ref: settings.ref, normalSpeed: settings.normal, skipLead: kind !== 'exam', quickHold: kind === 'exam', pref: edu.pref, postOrder: edu.postOrder });
      drone.reset(app.ses.startState(0));
      app.ses.start(drone.snapshot());
    }
    setCam(app.camI); R.look.set(drone.pos.x, drone.pos.y, -drone.pos.z);
    $('hud').hidden = false;
    if (settings.pip) R.pip = true;
    $('btnAids').classList.toggle('sel', !!settings.aids); $('stepBar').hidden = !settings.stepBar || kind === 'exam';
    $('btnEndExam').hidden = kind !== 'exam'; app.endReason = null; app.cutIdx = null;
    if (app.seqRun && opt.demo) { app.demo = new DS.Autopilot({ side: -1 }); $('demoBar').hidden = false; $('demoTitle').textContent = `시범 비행 · ${settings.cls}종 전체 코스`; document.querySelectorAll('#demoSpeed button').forEach((b) => b.classList.toggle('sel', b.dataset.v === '1')); }
    if (app.course && app.courseDemo) { app.demo = new DS.Autopilot({ side: -1 }); $('demoBar').hidden = false; $('demoTitle').textContent = '시범 비행 · ' + DS.Exam.MANEUVERS[app.course].name; document.querySelectorAll('#demoSpeed button').forEach((b) => b.classList.toggle('sel', b.dataset.v === '1')); }
    $('hudCls').textContent = `${settings.cls}종 ${kind === 'exam' ? '실기시험' : kind === 'practice' ? '기동 연습' : '자유 비행'}`;
    renderSteps(); drainSession();
    if (kind === 'free' && !settings.hud) hint('자유 비행 — 시동: Space / 조종기 시동 버튼 · T 키: 비행 테스트 · 왼쪽 위 톱니바퀴에서 시범 비행·코스 연습', 6);
    if (kind === 'free') { $('hudName').textContent = '자유 비행'; $('hudNow').textContent = '시동(Space / 시동 버튼) 후 스로틀을 올려 이륙하세요'; $('hudProg').textContent = ''; $('steps').innerHTML = ''; }
  }

  // ── 매 프레임 ──
  function frame(dt) {
    const input = inp.poll(dt);
    if (app.examOn) { app.examT += dt * (app.state === 'flight' && !app.paused && !app.failOpen ? (app.timeScale || 1) : 1); const pc = $('preClock'); if (pc) pc.textContent = '응시 ' + mmss(app.examT); }
    for (const e of inp.drain()) handleEvent(e);
    if (app.state === 'flight' && app.kind === 'exam' && app.examOn && app.examT >= TOL.examLimit) endExam('timeout');
    if (app.state === 'replay') replayTick(dt);
    if (app.state === 'flight' && !app.paused && !app.failOpen && !app.examHold) { for (let k = 0; k < (app.timeScale || 1) && app.state === 'flight' && !app.failOpen; k++) stepFlight(dt, input); }
    else if (app.state === 'preflight' || app.state === 'menu' || app.state === 'tour') { wind.step(dt, drone.rnd); }
    if ($('rcModal').hidden === false) rcLive(input);
    const st = Object.assign(drone.snapshot(), { pitch: drone.pitch, roll: drone.roll, thrust: drone.thrust });
    R.update(st, dt, { wind, trail: settings.trail && app.state === 'flight' });
    R.render();
    if (snd.ctx) { const cp = R.cam.position; snd.motor(drone.thrust, Math.hypot(drone.pos.x - cp.x, drone.pos.y - cp.y, -drone.pos.z - cp.z), settings.cls, drone.armed); }
  }

  function stepFlight(dt, input) {
    let ctl = input; const ev = { call: false }; const wasArmed = drone.armed;
    if (app.callReq) { ev.call = true; app.callReq = false; }
    // 시범 비행(자동 조종)
    if (app.demo && app.ses) {
      const r = app.demo.control(dt, drone, app.ses);
      ctl = r.inp; if (r.act.arm) drone.arm(); if (r.act.mode) setMode(r.act.mode); if (r.act.call) { ev.call = true; callFx(); }
      const any = Math.max(Math.abs(input.thr), Math.abs(input.yaw), Math.abs(input.pitch), Math.abs(input.roll)) > 0.3 && input.src !== 'rc';
      if (any) { takeOver(); }
    } else if (input.modeSwitch && input.modeSwitch !== drone.mode) setMode(input.modeSwitch);
    const sub = 4, h = dt / sub;
    for (let i = 0; i < sub; i++) {
      wind.step(h, drone.rnd); drone.step(h, ctl, wind);
      if (app.ses) app.ses.update(h, drone.snapshot(ctl), i === 0 ? ev : {});
    }
    if (!wasArmed && drone.armed) { snd.beep('arm'); if (app.firstArm == null) app.firstArm = app.flightT; }
    if (wasArmed && !drone.armed) { app.lastDisarm = app.flightT; }
    if (drone.armed) app.armedT += dt;
    takeoffHelp(dt, ctl);
    if (!drone.onGround) app.airT += dt;
    { const still = !drone.onGround && drone.speedH < 0.25 && Math.abs(drone.vel.y) < 0.2 && Math.abs(drone.yawRate) < 5; app.stillT = still ? (app.stillT || 0) + dt : 0; }
    app.flightT += dt;
    if (app.trace.length === 0 || app.flightT - app.trace[app.trace.length - 1].t > 0.25) {
      if (!drone.onGround) app.trace.push({ t: app.flightT, x: drone.pos.x, z: drone.pos.z, y: drone.pos.y, m: app.ses ? app.ses.idx : 0 });
    }
    if (drone.crashed && !app.ses && !app.crashShown) { app.crashShown = true; toast('U', '추락', drone.crashReason); setTimeout(() => { drone.reset({ x: P.H.x, z: P.H.z }); app.crashShown = false; }, 2500); }
    recordFrame();
    stuckHelp(dt);
    drainSession();
    updateFrame();
    updateHUD(ctl);
  }
  // 삼각비행처럼 높고 넓은 기동은 조종자 시점을 뒤로 물려 전체 경로가 보이게 함
  function updateFrame() {
    const ses = app.ses; const ref = ses ? ses.ctx.ref : settings.ref;
    const tri = ses && ses.phase === 'maneuver' && ses.def().id === 'triangle';
    const high = drone.pos.y > ref + 3 && !drone.onGround;
    R.frame = tri || high ? { back: 5, up: 0.9, fov: 54, blend: 0.3, center: { x: P.A.x, y: ref + 3.75, z: P.A.z } } : null;
  }

  // 시동 후 이륙이 안 될 때 원인을 바로 알려 줌
  function takeoffHelp(dt, ctl) {
    if (!(drone.armed && drone.onGround) || app.demo) { app.toHelpT = 0; return; }
    app.toHelpT = (app.toHelpT || 0) + dt;
    if (app.toHelpT < 3 || app.toHelpShownAt > app.flightT - 6) return;
    app.toHelpShownAt = app.flightT;
    const pct = Math.round(ctl.thr * 100);
    const src = inp.state ? inp.state.src : 'keyboard';
    if (src === 'keyboard') hint(`스로틀 ${pct}% — W(모드 1은 ↑)를 누르고 있으면 상승합니다`, 4);
    else hint(`스로틀 입력 ${pct}% — 가운데보다 위로 올려야 이륙합니다. 스틱을 올려도 숫자가 오르지 않으면 설정 → 조종기 설정 → 자동 설정`, 6);
  }
  function setMode(m) { if (drone.mode !== m) { drone.setMode(m); snd.beep('step'); hint(m === 'GPS' ? 'GPS 모드 — 고도·수평 위치 유지 (뒤 초록 LED 4초마다 2번 점멸)' : '자세(ATTI) 모드 — 수평·고도는 유지, GPS 위치 보정 없음 (뒤 초록 LED 4초마다 1번 점멸)', 3); } }

  function handleEvent(e) {
    if (e.type === 'padConnected') { hint(`조종기 연결됨: ${shortId(e.id)}`, 3); updatePadStatus(); return; }
    if (e.type === 'padDisconnected') { hint('조종기 연결이 끊겼습니다', 3); return; }
    if (e.type === 'rcAuto') { hint(`RC 조종기 인식: 스로틀 축 ${e.thr}${e.inv ? ' (반전)' : ''}. 스틱 방향이 다르면 조종기 설정 → 자동 설정`, 5); return; }
    if (app.state === 'replay') { if (e.type === 'pause') endReplay(); else if (e.type === 'cam') cycleCam(); else if (e.type === 'pip') togglePip(); else if (e.type === 'aids') toggleAids(); return; }
    if (e.type === 'test') { if ((app.state === 'flight' && app.kind !== 'exam' && !app.failOpen) && $('testPick').hidden && $('candModal').hidden) { gearOpen(false); snd.init(); pickTest(); } return; }
    if (e.type === 'zoomIn' || e.type === 'zoomOut') { if (app.state === 'flight' || app.state === 'replay' || app.state === 'tour') R.zoom(e.type === 'zoomIn' ? 1 : -1); return; }
    if (app.state !== 'flight') return;
    if (e.type === 'reset' && app.paused && !app.failOpen && app.kind !== 'exam') { resetToStart(); return; }
    if (e.type === 'pause') { if (!app.failOpen && !app.coursePause) togglePause(); return; }
    if (app.paused || app.failOpen) return;
    if (e.type === 'armToggle') {
      if (drone.onGround) { if (drone.armed) drone.disarm(); else drone.arm(); }
      else hint('공중에서는 시동을 끌 수 없습니다', 1.5);
    } else if (e.type === 'modeToggle') setMode(drone.mode === 'GPS' ? 'ATTI' : 'GPS');
    else if (e.type === 'call') { app.callReq = true; callFx(); }
    else if (e.type === 'cam') cycleCam();
    else if (e.type === 'pip') togglePip();
    else if (e.type === 'reset') resetToStart();
    else if (e.type === 'aids') toggleAids();
  }
  function callFx() { $('callFlash').hidden = false; snd.say('비상!', true); clearTimeout(app.callTo); app.callTo = setTimeout(() => { $('callFlash').hidden = true; }, 1200); }
  function cycleCam() { setCam((app.camI + 1) % app.camModes.length); }
  // 조종자(지상 조종석) / 버드아이(A 콘 위 25m) / 관전(기체 주위를 자유롭게)
  function setCam(i) {
    app.camI = i; R.camMode = app.camModes[i];
    if (R.camMode === 'orbit') { R.orbit.dist = 10; R.orbit.pitch = 0.35; R.orbit.yaw = 0.5; }
    $('btnCam').textContent = '시점: ' + { pilot: '조종자', bird: '버드아이', orbit: '관전' }[R.camMode];
    document.querySelectorAll('#camSeg button').forEach((b) => b.classList.toggle('sel', +b.dataset.cam === i));
    $('orbitHelp').hidden = R.camMode !== 'orbit' || app.state !== 'flight';
    if (app.state === 'flight') hint({ pilot: '조종자 시점 — 지상 조종석(P)에서 바라봅니다', bird: '버드아이 — 중앙 호버링콘(A) 위 약 25m 에서 내려다봅니다', orbit: '관전 모드 — 마우스로 끌어 돌리고 휠로 확대합니다' }[R.camMode], 2.5);
    syncPip();
  }
  function togglePip() { R.pip = !R.pip; syncPip(); }
  // R: 기체를 처음 상태로 (자유 비행 = H 착륙장·시동 꺼짐·GPS, 코스 연습·시범 = 그 코스 처음부터)
  function resetToStart() {
    if (app.state !== 'flight') return;
    if (app.kind === 'exam') { hint('실기시험 중에는 처음 상태로 되돌릴 수 없습니다', 2); return; }
    const ls = app.lastStart || { kind: 'free', opt: {} };
    const cam = app.camI; startFlight(ls.kind, ls.opt); setCam(cam); R.resetZoom();
    if (drone.armed) drone.disarm();
    hint('처음 상태로 되돌렸습니다 (R)', 2);
  }
  function syncPip() {
    const f = $('pipFrame'); const on = R.pip && R.camMode !== 'bird' && (app.state === 'flight' || app.state === 'replay');
    f.hidden = !on; $('btnPip').classList.toggle('sel', !!R.pip); $('btnPip2').classList.toggle('sel', !!R.pip); $('btnPip2').disabled = R.camMode === 'bird';
    if (on) { const p = R.pipRect(); Object.assign(f.style, { width: p.w + 'px', height: p.h + 'px', right: p.right + 'px', bottom: p.bottom + 'px' }); }
  }

  // ── 세션 이벤트 ──
  function drainSession() {
    if (!app.ses) return;
    for (const e of app.ses.drain()) {
      if (e.type === 'maneuver') {
        const d = app.ses.def(e.idx);
        $('hudName').textContent = d.name; $('hudProg').textContent = `${e.idx + 1} / ${app.ses.ids.length}`;
        renderSteps(); app.guideKey = null;
        snd.say(`${d.name}${app.ses.mode === 'exam' ? ' 시작하십시오' : ''}`);
        if (!settings.hud) hint(app.ses.mode === 'exam' ? `${e.idx + 1}. ${d.name} — 시작하십시오` : `${d.name} — ${e.text || ''}`, 5);
      } else if (e.type === 'step') { renderSteps(); snd.beep('step'); app.guideKey = null; if (app.kind === 'practice' && !settings.hud) hint(e.text, 5); }
      else if (e.type === 'result') {
        if (e.result === 'S') { toast('S', `${e.name} · 만족`); snd.beep('S'); snd.say('만족'); renderSteps(true); }
        else {
          toast('U', `${e.name} · 불만족`, e.reason); snd.beep('U'); snd.say('불만족. ' + e.reason.replace(/\(.*?\)/g, ''), true);
          app.fails.push({ x: drone.pos.x, z: drone.pos.z, name: e.name, reason: e.reason });
          if (app.course) setTimeout(() => courseEnd('U', e.reason), 1300);
          else if (app.kind === 'exam' || app.seqRun) examContinue(e);
          else setTimeout(() => openFail(e), 1300);
        }
      } else if (e.type === 'after') { app.guideKey = null; renderSteps(); hint(e.text, 4); }
      else if (e.type === 'done') { setTimeout(() => (app.course ? courseEnd('S') : finishFlight()), 1600); }
    }
  }
  function renderSteps(allDone) {
    const ses = app.ses; if (!ses) return;
    const ul = $('steps');
    if (ses.phase === 'after') { $('hudNow').textContent = ses.current.text; ul.innerHTML = ''; return; }
    const run = ses.run; if (!run) return;
    ul.innerHTML = run.steps.map((s, i) => s.lead ? '' : `<li class="${allDone || i < run.i || run.status === 'S' ? 'done' : i === run.i ? 'cur' : ''}">${esc(s.text)}</li>`).join('');
    const cur = ul.querySelector('.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  function openFail(e) {
    if (app.state !== 'flight') return;
    app.failOpen = true;
    $('failModal').hidden = false;
    $('fmName').textContent = e.name;
    $('fmReason').textContent = e.reason;
    const res = app.ses.results[app.ses.idx];
    $('fmStep').textContent = res && res.failStep ? '불만족 단계: ' + res.failStep : '';
    const exam = app.ses.mode === 'exam';
    $('fmNote').textContent = exam ? '실제 시험에서는 한 기동이라도 U이면 불합격입니다. 연습을 위해 이어서 비행할 수 있고, 결과표에는 첫 판정이 남습니다.' : '';
    const last = app.ses.idx >= app.ses.ids.length - 1;
    const btns = [];
    btns.push(`<button class="btn" data-a="retry">이 기동 다시</button>`);
    if (!last) btns.push(`<button class="btn" data-a="next">다음 기동 진행</button>`);
    btns.push(exam ? `<button class="btn danger" data-a="end">시험 종료 · 결과표</button>` : `<button class="btn" data-a="pick">기동 선택</button>`);
    btns.push(`<button class="btn primary" data-a="demo">시범 비행 보기</button>`);
    $('fmBtns').innerHTML = btns.join('');
  }
  function closeFail() { $('failModal').hidden = true; app.failOpen = false; }
  function retryManeuver() {
    const ses = app.ses; if (!ses) return;
    const keep = ses.results[ses.idx];
    drone.reset(ses.startState(ses.idx)); R.clearTrail();
    ses.phase = 'maneuver'; ses.retry(drone.snapshot());
    if (keep && ses.mode === 'exam') ses.keepFirst = Object.assign(ses.keepFirst || {}, { [ses.idx]: ses.keepFirst && ses.keepFirst[ses.idx] || keep });
    drainSession();
  }
  function nextManeuver() {
    const ses = app.ses; const i = ses.idx + 1; if (i >= ses.ids.length) { finishFlight(); return; }
    drone.reset(ses.startState(i)); R.clearTrail(); ses.skipTo(i, drone.snapshot()); drainSession();
  }
  // ── 코스 연습: 시범 비행 → 직접 연습 ──
  const COURSE_DESC = {
    takeoff1: 'H에서 시동 → 수직 이륙 → 3~5m 정지(기준 고도) → 이륙 후 점검(전·후·좌·우·좌러더·우러더) → 정지',
    takeoff2: 'H에서 시동 → 수직 이륙 → 3~5m 정지(기준 고도) → 이륙 후 점검(전·후·좌·우·좌러더·우러더) → 정지',
    hover1: 'A에서 정지 → 좌로 90° → 정지 → 우로 180° → 정지 → 좌로 90° 돌아와 기수 전방 (왼쪽 시작, 대면비행 금지)',
    straight1: 'A → E 40m 수평 전진 → E 3초 정지 → A로 40m 후진 → 정지',
    straight2: 'H → C 15m 수평 전진 → C 3초 정지 → A로 7.5m 후진 → 정지',
    triangle: 'A → D(오른쪽) 수평 → A 상공 +7.5m 대각선 상승 → B 대각선 하강 → A, 지점마다 정지 (오른쪽 시작)',
    circle1: 'H에서 좌로 90° 회전 → H→B→C→D→H 원주(반경 7.5m, 기수는 진행 방향) → 정지 → 우로 90° 기수 전방 (왼쪽 시작)',
    emergency1: 'H에서 2m 이상 상승 → 정지 → “비상” → F까지 빠르게(1.5배) 비상 강하 → 착륙',
    atti1: '자세(ATTI) 모드 전환 → F에서 이륙 → 기준 고도 → H로 횡이동 → 정지 → 착륙',
    crosswind: 'B(D)에서 바람 쪽으로 90° 회전 → 측면 상태로 H까지 직선 이동 → 정지 → 착륙',
    diamond2: 'H → B → C → D → H, 기수 전방 유지, 지점 통과하며 멈춤 없이',
  };
  const BEST = 'dps.course.v1';
  const bestGet = () => { try { return JSON.parse(localStorage.getItem(BEST) || '{}'); } catch (e) { return {}; } };
  function openCourses(mode) {
    app.courseMode = mode === 'demo' ? 'demo' : mode === 'go' ? 'go' : (app.courseMode || 'go');
    if (app.state === 'flight' && !app.paused) { app.paused = true; app.coursePause = true; }
    $('courseModal').hidden = false; renderCourses();
  }
  function renderCourses() {
    const dm = app.courseMode === 'demo';
    $('courseTitle').textContent = dm ? '시범 비행 보기' : '코스 연습';
    $('courseLead').textContent = dm ? '보고 싶은 코스를 고르면 자동 조종이 평가기준대로 비행합니다. 왼쪽에 평가 포인트, 아래에 단계 진행이 나옵니다.' : '연습할 코스를 고르면 그 코스의 시작 위치에서 바로 비행합니다. 끝나면 S/U와 수정 권고가 나옵니다.';
    $('seqDemo').className = 'btn small' + (dm ? ' primary' : ''); $('seqGo').className = 'btn small' + (dm ? '' : ' primary');
    const n = DS.Exam.SEQ[settings.cls].length; $('seqTitle').textContent = `${settings.cls}종 전체 코스 연속 비행 (${n}개 기동)`;
    document.querySelectorAll('#courseCls button').forEach((b) => b.classList.toggle('sel', +b.dataset.v === settings.cls));
    const best = bestGet();
    $('clist').innerHTML = DS.Exam.SEQ[settings.cls].map((id, i) => {
      const b = best[settings.cls + ':' + id];
      return `<div class="ccard"><span class="n">${String(i + 1).padStart(2, '0')} · ${settings.cls}종</span><b>${DS.Exam.MANEUVERS[id].name}</b><p>${COURSE_DESC[id] || ''}</p>` +
        `${b ? `<span class="best ${b.s ? 'tag-s' : 'muted'}">연습 ${b.n}회 · 만족 ${b.s}회</span>` : ''}` +
        (app.courseMode === 'demo' ? `<div class="row"><button class="btn small primary" data-demo="${id}">▶ 시범 비행 보기</button><button class="btn small" data-go="${id}">바로 연습</button></div></div>` : `<div class="row"><button class="btn small primary" data-go="${id}">연습 시작</button><button class="btn small" data-demo="${id}">▶ 시범 먼저 보기</button></div></div>`);
    }).join('');
    $('clist').querySelectorAll('[data-demo]').forEach((b) => b.onclick = () => runCourse(b.dataset.demo, true));
    $('clist').querySelectorAll('[data-go]').forEach((b) => b.onclick = () => runCourse(b.dataset.go, false));
  }
  // 전체 코스를 시험 순서대로 이어서 (연습)
  function runSequence(demo) {
    $('courseModal').hidden = true; $('courseEnd').hidden = true; $('failModal').hidden = true; app.paused = false; app.coursePause = false;
    startFlight('practice', { ids: DS.Exam.SEQ[settings.cls].slice(), seq: true, demo });
    if (!demo) hint(`${settings.cls}종 전체 코스 연속 연습 — 첫 기동: ${DS.Exam.MANEUVERS[DS.Exam.SEQ[settings.cls][0]].name}`, 5);
  }
  function runCourse(id, demo) {
    if (!id) return;
    $('courseModal').hidden = true; $('courseEnd').hidden = true; $('failModal').hidden = true; app.paused = false; app.coursePause = false;
    startFlight('practice', { ids: [id], course: id, demo });
    if (!demo) hint(`${DS.Exam.MANEUVERS[id].name} — 직접 연습. ${COURSE_DESC[id] || ''}`, 6);
  }
  function takeOver() {
    if (!app.demo) return;
    app.demo = null; app.courseDemo = false; app.timeScale = 1; $('demoBar').hidden = true;
    if (app.lastStart) app.lastStart = { kind: app.lastStart.kind, opt: Object.assign({}, app.lastStart.opt, { demo: false }) };
    hint('시범 비행을 멈추고 직접 조종합니다 — 이어서 연습하세요', 3);
  }
  function courseEnd(res, reason) {
    if (app.state !== 'flight' || !app.course) return;
    const id = app.course, name = DS.Exam.MANEUVERS[id].name, wasDemo = !!app.demo;
    app.demo = null; app.timeScale = 1; $('demoBar').hidden = true; app.failOpen = true;
    if (!wasDemo) { try { const b = bestGet(); const k = settings.cls + ':' + id; const v = b[k] || { n: 0, s: 0 }; v.n++; if (res === 'S') v.s++; b[k] = v; localStorage.setItem(BEST, JSON.stringify(b)); } catch (e) { /* 무시 */ } }
    const r = app.ses && app.ses.results[0];
    const mark = $('ceMark'); mark.textContent = wasDemo ? '▶' : res; mark.style.color = wasDemo ? 'var(--accent2)' : res === 'S' ? 'var(--s)' : 'var(--u)';
    $('ceTitle').textContent = wasDemo ? `${name} 시범 비행 끝` : `${name} · ${res === 'S' ? '만족' : '불만족'}`;
    const notes = r && r.notes && r.notes.length ? ' · 수정 권고: ' + r.notes.slice(0, 2).join(' / ') : '';
    $('ceSub').textContent = wasDemo ? '이제 같은 코스를 직접 비행해 보세요.' : res === 'S' ? ('기준대로 비행했습니다' + notes) : reason;
    const btns = wasDemo
      ? [['go', '직접 연습하기', 'primary'], ['demo', '다시 보기', ''], ['list', '다른 코스', '']]
      : [['go', '다시 연습', 'primary'], ['demo', '시범 비행 보기', ''], ['next', '다음 코스', ''], ['list', '코스 목록', '']];
    $('ceBtns').innerHTML = btns.map(([a, l, c]) => `<button class="btn small ${c}" data-a="${a}">${l}</button>`).join('');
    $('ceBtns').querySelectorAll('button').forEach((b) => b.onclick = () => {
      const a = b.dataset.a; app.failOpen = false; $('courseEnd').hidden = true;
      if (a === 'go') runCourse(id, false); else if (a === 'demo') runCourse(id, true); else if (a === 'list') openCourses();
      else if (a === 'next') { const seq = DS.Exam.SEQ[settings.cls]; runCourse(seq[(seq.indexOf(id) + 1) % seq.length], true); }
    });
    $('courseEnd').hidden = false;
  }
  function startDemo() {
    app.demo = new DS.Autopilot({ side: Math.random() < 0.5 ? -1 : 1 });
    hint('시범 비행 중 — 스틱을 움직이면 직접 조종으로 돌아옵니다', 4);
  }

  function togglePause() {
    app.paused = !app.paused; $('pauseModal').hidden = !app.paused;
    $('pRetry').hidden = $('pNext').hidden = $('pDemo').hidden = !app.ses;
  }

  // ── HUD ──
  let hudT = 0;
  function updateHUD(ctl) {
    hudT += 1; if (hudT % 3) return;
    const s = drone, ses = app.ses, L = ses ? ses.ctx.live : {};
    $('tAlt').textContent = f1(s.pos.y) + ' m';
    $('tRef').textContent = ses && (ses.ctx.tookOff || ses.mode !== 'exam') ? f1(ses.ctx.ref) + ' m' : '—';
    $('tSpd').textContent = f1(s.speedH) + ' m/s'; $('tVs').textContent = (s.vel.y >= 0 ? '+' : '') + f1(s.vel.y) + ' m/s';
    $('tHdg').textContent = Math.round(s.yaw) + '°'; $('tDist').textContent = f1(Math.hypot(s.pos.x, s.pos.z)) + ' m';
    chip('chArm', s.armed ? 'on' : '', s.crashed ? '추락' : s.armed ? '시동 켜짐' : '시동 꺼짐');
    chip('chMode', s.mode === 'GPS' ? 'on' : 'warn', s.mode === 'GPS' ? 'GPS 모드' : '자세(ATTI) 모드');
    chip('chWind', wind.speed > 2.5 ? 'warn' : '', `바람 ${f1(Math.hypot(wind.vx, wind.vz))}m/s`);
    chip('chTime', drone.onGround ? '' : 'on', '비행 ' + mmss(app.airT));
    { const t = app.kind === 'exam' ? `시험 ${mmss(app.examT)} / ${mmss(TOL.examLimit)}` : '비행 ' + mmss(app.airT); if ($('cpTime').textContent !== t) $('cpTime').textContent = t; }
    { const h = Math.round(R.birdH); if (app.pipH !== h) { app.pipH = h; $('pipLbl').textContent = `버드아이 · A 콘 위 ${h}m`; } }
    if (app.modeShown !== drone.mode) { app.modeShown = drone.mode; document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('sel', b.dataset.mode === drone.mode)); }
    $('chExam').hidden = app.kind !== 'exam'; if (app.kind === 'exam') chip('chExam', 'on', '응시 ' + mmss(app.examT));
    chip('chSrc', inp.state && inp.state.src !== 'keyboard' ? 'on' : '', app.demo ? '시범 비행' : { keyboard: '키보드', rc: 'RC 조종기', gamepad: '게임패드', touch: '터치' }[inp.state ? inp.state.src : 'keyboard']);
    // 현재 단계 안내
    if (ses) {
      const cur = ses.current;
      let now = cur ? cur.text : (ses.phase === 'done' ? '모든 기동 완료' : '');
      if (cur && cur.type === 'climb' && !cur.started) {
        if (cur.o.mode && s.mode !== cur.o.mode) now = '비행모드를 자세제어(ATTI)로 전환하세요 (G 키 / 모드 스위치)';
        else if (!s.armed) now = '시동을 거세요 (Space / 시동 버튼 / 양 스틱 아래 안쪽)';
        else now = '스로틀을 올려 수직 이륙 → 3~5m에서 정지';
        if (ses.mode === 'exam' && !ses.ctx.tookOff) now += ` · 이륙 제한 ${Math.max(0, Math.ceil(TOL.takeoffLimit - ses.ctx.preT))}초`;
      }
      if (cur && cur.type === 'land' && s.onGround) now = '착륙 완료 — 시동을 끄세요 (스로틀 최저 2초 또는 시동 버튼)';
      if (cur && cur.type === 'emergency' && s.onGround) now = '착지 완료 — 시동을 끄세요';
      if (cur && cur.type === 'mode') now = s.mode === 'ATTI' ? '자세모드 전환 완료' : '이륙 전에 비행모드를 자세제어(ATTI)로 전환하세요 (G 키 / 모드 스위치)';
      if (cur && cur.type === 'transit' && cur.o.needGPS && s.mode !== 'GPS') now = 'GPS 모드로 전환하세요 (평가 제외 구간)';
      if (cur && cur.type === 'hover' && cur.t >= cur.min) now += ' — 다음 동작 진행 가능';
      if ($('hudNow').textContent !== now) $('hudNow').textContent = now;
      // 이륙 후 점검 항목
      const ch = $('hudChecks');
      if (cur && cur.type === 'postcheck' && L.checks) {
        ch.hidden = false; const lab = DS.Exam.PC_LABELS;
        ch.innerHTML = lab.map((l, i) => `<span class="${L.checks[i] ? 'on' : ''}">${l}</span>`).join('');
      } else ch.hidden = true;
    }
    // 게이지
    gauge('gPos', 'vPos', L.posErr, L.posLim, false, 'm');
    gauge('gAlt', 'vAlt', L.altErr, L.altLim, true, 'm');
    gauge('gHdg', 'vHdg', L.hdgErr, L.hdgLim, true, '°');
    const pg = L.progress != null ? U.clamp(L.progress, 0, 1) : null;
    $('gProg').firstElementChild.style.cssText = `left:0;width:${pg == null ? 0 : pg * 100}%;background:var(--accent)`;
    $('vProg').textContent = pg == null ? '—' : Math.round(pg * 100) + '%';
    // 호버링 타이머
    const arc = $('ringArc');
    if (L.hoverT != null && ses && ses.current && ses.current.type === 'hover') {
      const fr = U.clamp(L.hoverT / L.hoverReq, 0, 1); arc.style.strokeDashoffset = 201 * (1 - fr); arc.style.stroke = fr >= 1 ? '#34d17c' : '#ffb547';
      $('ringT').textContent = f1(L.hoverT) + 's'; $('ringL').textContent = `호버링 ${L.hoverReq}초`;
    } else if (L.emergReq != null) {
      const sp = L.emergSpeed || 0; const fr = U.clamp(sp / L.emergReq, 0, 1); arc.style.strokeDashoffset = 201 * (1 - fr); arc.style.stroke = fr >= 1 ? '#34d17c' : '#ff5468';
      $('ringT').textContent = U.fmt(sp, 1); $('ringL').textContent = `기준 ${U.fmt(L.emergReq, 1)}m/s`;
    } else { arc.style.strokeDashoffset = 201; $('ringT').textContent = '—'; $('ringL').textContent = '호버링'; }
    const n = ses ? ses.ctx.stops ? ses.ctx.stops.count : 0 : 0;
    $('stops').innerHTML = `멈춤 <i class="${n >= 1 ? 'on' : ''}"></i><i class="${n >= 2 ? 'on' : ''}"></i>`;
    // 스틱
    const m2 = inp.cfg.stickMode === 2;
    const Lx = ctl.yaw, Ly = m2 ? ctl.thr : ctl.pitch, Rx = ctl.roll, Ry = m2 ? ctl.pitch : ctl.thr;
    stickDot('stL', Lx, Ly); stickDot('stR', Rx, Ry);
    $('stLl').textContent = m2 ? '스로틀·러더' : '엘리베이터·러더'; $('stRl').textContent = m2 ? '엘리베이터·에일러론' : '스로틀·에일러론';
    drawMinimap();
    updateGuide();
    updateStepBar();
    updateCoach();
  }
  // 코스 진행 상황과 정지(호버링) 시간 — 5초 기준을 눈으로 확인
  function updateStepBar() {
    const bar = $('stepBar'); const sbOn = settings.stepBar && app.kind !== 'exam'; bar.hidden = !sbOn; if (!sbOn) return;
    const s = drone, ses = app.ses; const L = ses ? ses.ctx.live : {};
    // 정지 판정 (평가와 같은 기준: 수평 0.25m/s, 수직 0.2m/s, 회전 5°/s 미만)
    const still = !s.onGround && s.speedH < 0.25 && Math.abs(s.vel.y) < 0.2 && Math.abs(s.yawRate) < 5;
    const st = $('sbState');
    const stTxt = s.onGround ? (s.armed ? '지상 · 시동' : '지상') : still ? '정지 중' : `이동 중 ${f1(s.speedH)}m/s`;
    st.className = 'chip ' + (s.onGround ? '' : still ? 'on' : 'warn'); const sh = `<span class="dot"></span>${stTxt}`; if (st.innerHTML !== sh) st.innerHTML = sh;
    const ring = $('sbRing'), arc = $('sbArc'); let t, unit, fr, col, done = false;
    const cur = ses ? ses.current : null;
    if (cur && cur.lead && ses.phase === 'maneuver') {
      t = '▶'; fr = 0; unit = '준비'; col = '#3ea7ff';
    } else if (cur && cur.type === 'hover' && ses.phase === 'maneuver') {
      t = cur.t; fr = U.clamp(cur.t / cur.min, 0, 1); done = cur.t >= cur.min; unit = done ? '충족 ✓' : `/ ${cur.min}초`; col = done ? '#34d17c' : '#ffb547';
    } else if (cur && cur.type === 'postcheck' && ses.phase === 'maneuver') {
      const c = (L.checks || []).filter(Boolean).length; t = c; fr = c / 6; done = c === 6; unit = '/ 6 점검'; col = done ? '#34d17c' : '#3ea7ff';
    } else if (cur && L.progress != null && ses.phase === 'maneuver') {
      t = Math.round(U.clamp(L.progress, 0, 1) * 100); fr = t / 100; unit = '진행%'; col = '#3ea7ff';
    } else {
      t = app.stillT || 0; fr = U.clamp(t / 5, 0, 1); done = t >= 5; unit = done ? '5초 ✓' : '/ 5초'; col = done ? '#34d17c' : '#ffb547';
    }
    $('sbT').textContent = typeof t === 'string' || unit === '진행%' || unit === '/ 6 점검' ? String(t) : f1(t); $('sbU').textContent = unit;
    arc.style.strokeDashoffset = 169.6 * (1 - fr); arc.style.stroke = col; ring.classList.toggle('done', done);
    // 코스·단계
    if (ses && ses.run && ses.phase !== 'done') {
      const run = ses.run; const d = ses.def();
      $('sbName').textContent = (app.demo ? '시범 · ' : '') + d.name;
      $('sbIdx').textContent = ses.phase === 'after' ? '이동 구간' : (run.step.lead ? '준비' : `단계 ${Math.min(run.i + 1, run.steps.length) - (run.steps[0].lead ? 1 : 0)} / ${run.steps.length - (run.steps[0].lead ? 1 : 0)}`) + (ses.ids.length > 1 ? ` · 기동 ${ses.idx + 1}/${ses.ids.length}` : '');
      const tr = ses.ctx.live && ses.ctx.live.transit;
      const txt = ses.phase === 'after' ? (tr ? `${tr.name} 지점까지 ${f1(tr.dist)}m · 기준고도 ${f1(tr.ref)}m 대비 ${tr.dAlt >= 0 ? '+' : ''}${f1(tr.dAlt)}m${tr.ground ? ' · 이륙 필요' : ''}` : (ses.current ? ses.current.text : '')) : run.status === 'S' ? '완료 — 만족' : run.status === 'U' ? '불만족' : (run.step.lead ? '조작을 시작하세요 → ' + run.steps[1].text : run.step.liveText && run.i > 0 && run.step.type === 'postcheck' ? run.step.liveText() : run.step.text);
      if ($('sbStep').textContent !== txt) $('sbStep').textContent = txt;
      const key = run.steps.length + ':' + run.i + ':' + run.status;
      if (app.sbKey !== key) { app.sbKey = key; $('sbDots').innerHTML = run.steps.map((x, i) => x.lead ? '' : `<i class="${run.status === 'S' || i < run.i ? 'done' : i === run.i ? 'cur' : ''}"></i>`).join(''); }
      const n = ses.ctx.stops ? ses.ctx.stops.count : 0;
      $('sbStops').innerHTML = `멈춤 <i class="${n >= 1 ? 'on' : ''}"></i><i class="${n >= 2 ? 'on' : ''}"></i>`;
    } else {
      $('sbName').textContent = ses && ses.phase === 'done' ? '완료' : '자유 비행'; $('sbIdx').textContent = '';
      const txt = ses ? '모든 기동 완료' : (s.onGround ? '시동 후 이륙하세요' : '호버링 연습: 5초 이상 정지해 보세요'); if ($('sbStep').textContent !== txt) $('sbStep').textContent = txt;
      if (app.sbKey !== 'free') { app.sbKey = 'free'; $('sbDots').innerHTML = ''; $('sbStops').innerHTML = ''; }
    }
  }
  // 시범 비행 중: 지금 단계의 평가 기준과 실시간 값
  const COACH_TIP = {
    hover: '흔들림 없이 제자리에서 버티고, 기준 시간을 다 채운 뒤에 다음 동작을 시작합니다.',
    move: '정해진 선을 따라 일정한 속도로 이동합니다. 중간에 멈추면 감점, 목표 지점에서 멈춥니다.',
    rotate: '위치·고도는 그대로 두고 러더만 써서 멈추지 않고 돌립니다. 목표 방향에서 정확히 멈춥니다.',
    arc: '전진(엘리베이터)과 러더를 함께 써서 기수가 늘 진행 방향(원의 접선)을 향하게 합니다.',
    climb: 'H 바로 위로 곧게, 멈추지 않고 적당한 속도로 올라 3~5m에서 정지합니다. 이 높이가 기준 고도가 됩니다.',
    postcheck: '제자리를 지키며 정해진 순서대로 스틱을 살짝 밀어 각 조종면이 작동하는지 확인합니다.',
    land: '착륙장 중앙 위에서 수직으로 내려와 착지한 뒤 바로 시동을 끕니다.',
    climbBy: '기준 고도에서 수직으로 2m 이상 올라가 정지합니다.',
    call: '“비상”을 외친 뒤 3초 안에 바로 강하를 시작합니다.',
    emergency: '스로틀을 올리지 말고 비상착륙장(F)을 향해 일반 속도의 1.5배 이상으로 빠르게 강하합니다.',
    mode: '이륙 전에 자세(ATTI) 모드로 바꿉니다. 이 기동 내내 자세 모드를 유지해야 합니다.',
    transit: '평가하지 않는 이동 구간입니다.',
  };
  function coachItems(st, L, ses) {
    const s = drone, o = st.o || {}, ref = ses.ctx.ref, n = ses.ctx.stops ? ses.ctx.stops.count : 0;
    const R_ = (label, v, lim, unit, signed) => {
      if (v == null || !lim) return [label, '—', 'pend', 0];
      const fr = Math.abs(v) / lim; return [label, (signed && v > 0 ? '+' : '') + (unit === '°' ? Math.round(v) : U.fmt(v, 2)) + unit, fr < 0.6 ? 'ok' : fr < 1 ? 'warn' : 'bad', fr];
    };
    const stops = ['멈춤 없이 진행 (2회면 U)', `${n}회`, n === 0 ? 'ok' : n === 1 ? 'warn' : 'bad', n / 2];
    const PT = '±' + f1(TOL.pos) + 'm';
    const pos = (lab) => R_((lab || '위치 ±1m').replace('±1m', PT), L.posErr, L.posLim || TOL.pos, 'm');
    const alt = (lab) => R_(lab || '기준 고도 ±0.5m', L.altErr, L.altLim || 0.5, 'm', true);
    const hdg = (lab) => R_(lab || '기수 방향 ±15°', L.hdgErr, L.hdgLim || 15, '°', true);
    const prog = () => [`진행`, L.progress != null ? Math.round(U.clamp(L.progress, 0, 1) * 100) + '%' : '—', 'pend', U.clamp(L.progress || 0, 0, 1)];
    switch (st.type) {
      case 'hover': { const ok = st.t >= st.min; return [pos('정지 위치 ±1m'), alt(), hdg(), [`정지 ${st.min}초 이상`, f1(st.t) + '초', ok ? 'ok' : 'warn', U.clamp(st.t / st.min, 0, 1)]]; }
      case 'move': {
        const vert = st.vert; const name = DS.Exam.ptName(o.to);
        return [pos('경로 이탈 ±1m'), alt(vert ? '대각선(45°) 경로 ±1.0m' : '고도 유지 ±0.5m'), hdg((o.hdg ? '측면 기수' : '기수 전방') + ' ±15°'), stops, [`${name} 지점 ${o.alongTol === 5 ? '전후 5m' : PT} ${o.pass ? '통과' : '정지'}`, prog()[1], 'pend', prog()[3]]];
      }
      case 'rotate': {
        const items = [pos('제자리 위치 ±1m'), alt(), [`${o.dir < 0 ? '좌' : '우'}로 ${st.total}° 회전`, Math.round(st.cum || 0) + '°', 'pend', U.clamp((st.cum || 0) / st.total, 0, 1)], R_('목표 방향 ±15°', L.hdgErr, 15, '°', true), stops];
        if (o.forbidFace !== false) items.push(['대면비행 금지 (기수가 조종자 쪽)', Math.round(Math.abs(s.yaw)) + '°', Math.abs(s.yaw) < 90 ? 'ok' : Math.abs(s.yaw) < 105 ? 'warn' : 'bad', Math.abs(s.yaw) / 105]);
        return items;
      }
      case 'arc': return [pos('반경 7.5m ±1m'), alt(), hdg('기수 = 진행 방향 ±15°'), ['B·C·D 지점 통과', L.passed ? L.passed + '까지' : '—', L.passed ? 'ok' : 'pend', U.clamp(L.progress || 0, 0, 1)], stops];
      case 'climb': return [pos('H 기준 수직 상승 ±1m'), hdg('기수 전방 ±15°'), ['상승 중 멈춤 없음', `${n}회`, n ? 'warn' : 'ok', n / 2], ['3~5m 사이에서 정지', f1(s.pos.y) + 'm', s.pos.y >= 2.5 && s.pos.y <= 5.5 ? 'ok' : 'pend', U.clamp(s.pos.y / 4, 0, 1)]];
      case 'postcheck': { const c = L.checks || []; return DS.Exam.PC_LABELS.map((l, i) => [`${i + 1}. ${l}`, c[i] ? '확인' : '', c[i] ? 'ok' : 'pend', c[i] ? 1 : 0]).concat([pos('제자리 ±1m'), alt()]); }
      case 'land': return [pos('착륙장 안 (중심 ±1m)'), hdg(), ['강하 중 멈춤 최소', `${n}회`, n ? 'warn' : 'ok', n / 2], ['착지 후 시동 종료', s.onGround ? (s.armed ? '시동 끄기' : '완료') : f1(s.pos.y) + 'm', s.onGround && !s.armed ? 'ok' : 'pend', s.onGround ? 1 : 0]];
      case 'climbBy': return [pos('수직 유지 ±1m'), ['기준 고도 +2m 이상', '+' + f1(s.pos.y - ref) + 'm', s.pos.y - ref >= 2 ? 'ok' : 'pend', U.clamp((s.pos.y - ref) / 2, 0, 1)], hdg()];
      case 'call': return [['“비상” 구호', '완료', 'ok', 1], ['3초 안에 강하 시작', f1(st.t || 0) + '초', (st.t || 0) < 2 ? 'ok' : 'warn', U.clamp((st.t || 0) / 3, 0, 1)]];
      case 'emergency': {
        const sp = L.emergSpeed || 0, rq = L.emergReq || 1;
        return [[`강하 속도 ≥ ${U.fmt(rq, 1)}m/s (1.5배)`, U.fmt(sp, 1) + 'm/s', sp >= rq ? 'ok' : 'warn', U.clamp(sp / rq, 0, 1)], hdg('기수 ±45°'), ['고도 상승 금지', (s.vel.y >= 0 ? '+' : '') + f1(s.vel.y) + 'm/s', s.vel.y > 0.3 ? 'bad' : 'ok', 0], ['일시정지는 지면 1m 이내·3초 미만', f1(s.pos.y) + 'm', s.pos.y <= 1 ? 'ok' : 'pend', 0], pos('경로 이탈 ±1m'), ['스키드가 F 안에 착지', s.onGround ? '착지' : '—', s.onGround ? 'ok' : 'pend', s.onGround ? 1 : 0]];
      }
      case 'mode': return [['자세(ATTI) 모드 전환', s.mode, s.mode === 'ATTI' ? 'ok' : 'pend', s.mode === 'ATTI' ? 1 : 0]];
      default: return [];
    }
  }
  function updateCoach() {
    const box = $('coach'); const ses = app.ses;
    if (app.state === 'replay') return;
    const on = !!(app.demo && app.kind !== 'exam' && ses && ses.phase === 'maneuver' && ses.current);
    box.hidden = !on; if (!on) return;
    const st = ses.current, run = ses.run, L = ses.ctx.live;
    const ld = run.steps[0].lead ? 1 : 0;
    $('coStep').textContent = st.lead ? '준비' : `단계 ${run.i + 1 - ld} / ${run.steps.length - ld}`;
    if (st.lead) { const nx = run.steps[1]; const tt = '조작을 시작하면 평가가 시작됩니다'; if ($('coTitle').textContent !== tt) $('coTitle').textContent = tt; $('coList').innerHTML = `<li class="pend"><i></i><b>다음: ${esc(nx.text)}</b><span></span></li>`; const tp = COACH_TIP[nx.type] || ''; if ($('coTip').textContent !== tp) $('coTip').textContent = tp; return; }
    const title = st.liveText && st.type === 'postcheck' ? st.liveText() : st.text; if ($('coTitle').textContent !== title) $('coTitle').textContent = title;
    const items = coachItems(st, L, ses);
    $('coList').innerHTML = items.map(([l, v, c, fr]) => `<li class="${c}"><i></i><b>${esc(l)}</b><span>${esc(v)}</span><div class="co-bar"><u style="width:${Math.round(U.clamp(fr, 0, 1) * 100)}%"></u></div></li>`).join('');
    const tip = COACH_TIP[st.type] || ''; if ($('coTip').textContent !== tip) $('coTip').textContent = tip;
  }
  // 다음으로 안 넘어갈 때 무엇을 해야 하는지 알려 줌
  function stuckHelp(dt) {
    const ses = app.ses; if (!ses || app.demo) { app.stuckT = 0; return; }
    const cur = ses.current; if (!cur) { app.stuckT = 0; return; }
    const L = ses.ctx.live || {};
    let msg = null;
    if (ses.phase === 'after' && L.transit) {
      const T_ = L.transit; const bits = [];
      if (T_.ground) bits.push(T_.gps ? '시동 후 이륙' : 'GPS 모드로 전환 후 시동·이륙');
      if (T_.dist > 1.5) bits.push(`${T_.name} 지점까지 ${f1(T_.dist)}m`);
      if (!T_.ground && Math.abs(T_.dAlt) > 0.45) bits.push(`고도 ${T_.dAlt > 0 ? '낮추기' : '높이기'} ${f1(Math.abs(T_.dAlt))}m (기준 ${f1(T_.ref)}m)`);
      if (Math.abs(T_.hdg) > 15) bits.push('기수를 전방으로');
      msg = (bits.length ? bits.join(' · ') : `${T_.name} 지점에서 잠시 정지`) + ' → 다음 기동이 시작됩니다';
    } else if (ses.phase === 'maneuver' && cur.type === 'hover' && cur.t >= cur.min) {
      const run = ses.run; const nx = run.steps[run.i + 1];
      if (nx) {
        const tip = { rotate: nx.o.dir < 0 ? '러더를 왼쪽으로 꾸준히' : '러더를 오른쪽으로 꾸준히', move: '엘리베이터/에일러론을 목표 방향으로 일정하게', arc: '엘리베이터(전진)와 러더를 함께', land: '스로틀을 내려 수직 강하', climbBy: '스로틀을 올려 수직 상승', call: '“비상” 버튼(E 키)', postcheck: '전진부터 순서대로 스틱을 살짝' }[nx.type] || '';
        msg = `${cur.lead ? '조작을 시작하세요' : `정지 ${cur.min}초 충족`} — 다음: ${nx.liveText && nx.type === 'postcheck' ? nx.text : nx.text}${tip ? ' (' + tip + ')' : ''}`;
      }
    }
    if (!msg) { app.stuckT = 0; return; }
    app.stuckT = (app.stuckT || 0) + dt;
    if (app.stuckT > 4) { app.stuckT = -2; hint(msg, 5); }
  }
  function toggleAids() {
    settings.aids = !settings.aids; saveSettings(); app.guideKey = null;
    $('btnAids').classList.toggle('sel', settings.aids);
    if (app.kind === 'exam' && settings.aids && !settings.aidsExam) hint('테스트 중에는 허용 범위를 표시하지 않습니다 (설정에서 바꿀 수 있음)', 3);
    else hint(settings.aids ? '허용 범위 표시: 파란 상자·통로 안에서 비행하면 기준 이내입니다' : '허용 범위 표시 끔', 2.5);
    if (app.state === 'replay') replayGuide(true);
  }

  // ── 비행 기록 (다시 보기용) ──
  function recordFrame() {
    const ses = app.ses, rc = app.rec; if (!ses || !rc) return;
    const t = app.flightT;
    if (ses.phase === 'maneuver' || ses.phase === 'after') {
      const gs = guideSpec(ses, false);
      if (gs && gs.key !== rc.key) { rc.key = gs.key; rc.steps.push({ t, mi: ses.idx, g: gs.g, text: ses.current ? ses.current.text : '' }); }
      if (ses.phase === 'maneuver') { const sg = rc.segs[ses.idx] || (rc.segs[ses.idx] = { t0: t, t1: t, name: ses.def().name }); if (sg.t1 < t) sg.t1 = t; }
    }
    if (t - rc.lastT < 0.05) return; rc.lastT = t;
    const L = ses.ctx.live || {};
    rc.s.push([t, drone.pos.x, drone.pos.y, drone.pos.z, drone.yaw, drone.pitch, drone.roll, drone.thrust, drone.armed ? 1 : 0, ses.phase === 'maneuver' ? ses.idx : -1,
      L.posErr == null ? null : L.posErr, L.posLim || 1, L.altErr == null ? null : L.altErr, L.altLim || 0.5, L.hdgErr == null ? null : L.hdgErr, L.hdgLim || 15]);
  }
  // 테스트: 불만족이어도 끝까지 — 위반을 기록하고 다음 기동 위치로 옮겨 계속
  function examContinue(e) {
    const ses = app.ses, rc = app.rec; const sg = rc && rc.segs[ses.idx];
    if (sg) { sg.fail = { t: app.flightT, x: drone.pos.x, y: Math.max(drone.pos.y, 0.3), z: drone.pos.z, reason: e.reason }; sg.t1 = app.flightT + 1.5; }
    const last = ses.idx >= ses.ids.length - 1;
    hint(last ? '마지막 기동 불만족 — 시험을 마칩니다' : '불만족 기록 — 3초 뒤 다음 기동 시작 위치로 이동합니다', 3);
    app.examHold = true;
    setTimeout(() => {
      app.examHold = false; if (app.state !== 'flight' || app.ses !== ses) return;
      if (last) finishFlight(); else nextManeuver();
    }, 3000);
  }

  // ── 다시 보기 ──
  function startReplay(mi) {
    const rc = app.rec; if (!rc || !rc.s.length) return;
    let t0 = rc.s[0][0], t1 = rc.s[rc.s.length - 1][0], name = '전체 비행';
    if (mi >= 0) { const sg = rc.segs[mi]; if (!sg) return; t0 = Math.max(rc.s[0][0], sg.t0 - 0.5); t1 = sg.t1 + 1; name = sg.name; }
    app.rp = { mi, t0, t1, t: t0, speed: 1, play: true, i: 0, gKey: null, failShown: false, fail: mi >= 0 ? rc.segs[mi].fail : null };
    hideAll(); app.state = 'replay'; app.paused = false;
    $('hud').hidden = false; $('stepBar').hidden = true; $('replayBar').hidden = false; $('coach').hidden = false;
    $('rpTitle').textContent = '다시 보기 · ' + name + (app.rp.fail ? ' (불만족)' : '');
    $('rpJump').hidden = !app.rp.fail; $('rpPrev').hidden = $('rpNext').hidden = mi < 0;
    document.querySelectorAll('#rpSpeed button').forEach((b) => b.classList.toggle('sel', b.dataset.v === '1'));
    $('rpPlay').textContent = '❚❚';
    R.setMarker(null); R.setTrail([]); setCam(app.camI);
    if (settings.aids == null) settings.aids = true;
    replayApply(true);
  }
  function replayIndex(t) { const s = app.rec.s; let lo = 0, hi = s.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m][0] <= t) lo = m; else hi = m - 1; } return lo; }
  function replayGuide(force) {
    const rp = app.rp, st = app.rec.steps; let cur = null;
    for (const e of st) { if (e.t <= rp.t + 1e-6) cur = e; else break; }
    const show = settings.aids || app.rp.mi >= 0;
    const key = show && cur ? cur.t : 'none';
    if (force || key !== rp.gKey) { rp.gKey = key; R.setGuide(show && cur ? cur.g : null); R.setLines(show); }
    return cur;
  }
  function replayApply(force) {
    const rp = app.rp, s = app.rec.s; const i = replayIndex(rp.t); const a = s[i], b = s[Math.min(i + 1, s.length - 1)];
    const k = b[0] > a[0] ? U.clamp((rp.t - a[0]) / (b[0] - a[0]), 0, 1) : 0; const L = (j) => a[j] + (b[j] - a[j]) * k;
    drone.pos.x = L(1); drone.pos.y = L(2); drone.pos.z = L(3);
    drone.yaw = a[4] + U.angDiff(b[4], a[4]) * k; drone.pitch = L(5); drone.roll = L(6); drone.thrust = L(7); drone.armed = !!a[8]; drone.onGround = drone.pos.y <= 0.01; drone.crashed = false;
    // 궤적 (이 구간 시작부터 현재까지)
    const i0 = replayIndex(rp.t0); const pts = []; for (let j = i0; j <= i; j += 1) pts.push([s[j][1], s[j][2], s[j][3]]);
    R.setTrail(pts);
    const cur = replayGuide(force);
    // 위반 순간
    const f = rp.fail;
    if (f && rp.t >= f.t && !rp.failShown) { rp.failShown = true; rp.play = false; $('rpPlay').textContent = '▶'; R.setMarker({ x: f.x, y: f.y, z: f.z, text: f.reason.replace(/\(.*?\)/g, '').trim() }); toast('U', '위반 발생', f.reason); snd.beep('U'); }
    if (f && rp.t < f.t && rp.failShown) { rp.failShown = false; R.setMarker(null); }
    // 패널: 단계·오차
    $('coStep').textContent = f1(rp.t - rp.t0) + '초';
    const title = cur ? cur.text : ''; if ($('coTitle').textContent !== title) $('coTitle').textContent = title;
    const row = (lab, v, lim, unit) => { if (v == null) return `<li class="pend"><i></i><b>${lab}</b><span>—</span><div class="co-bar"><u style="width:0"></u></div></li>`; const fr = Math.abs(v) / lim; const c = fr < 0.6 ? 'ok' : fr < 1 ? 'warn' : 'bad'; return `<li class="${c}"><i></i><b>${lab} ±${unit === '°' ? lim : U.fmt(lim, 1)}${unit}</b><span>${unit === '°' ? Math.round(v) : U.fmt(v, 2)}${unit}</span><div class="co-bar"><u style="width:${Math.round(U.clamp(fr, 0, 1) * 100)}%"></u></div></li>`; };
    $('coList').innerHTML = row('위치', a[10], a[11], 'm') + row('고도', a[12], a[13], 'm') + row('기수', a[14], a[15], '°') + `<li class="pend"><i></i><b>속도</b><span>${f1(Math.hypot(b[1] - a[1], b[3] - a[3]) / Math.max(1e-3, b[0] - a[0]))}m/s</span></li>`;
    $('coTip').textContent = f ? (rp.t >= f.t ? '위반: ' + f.reason : `이 기동은 ${f1(f.t - rp.t0)}초에 불만족이 됩니다 — “위반 순간으로”를 눌러 바로 볼 수 있습니다.`) : '파란 상자·통로가 허용 범위입니다. 기체가 그 안에 있으면 기준 이내입니다.';
    $('rpTime').textContent = `${f1(rp.t - rp.t0)} / ${f1(rp.t1 - rp.t0)}초`;
    $('rpSeek').value = Math.round((rp.t - rp.t0) / Math.max(0.01, rp.t1 - rp.t0) * 1000);
  }
  function replayTick(dt) {
    const rp = app.rp; if (!rp) return;
    if (rp.play) { rp.t += dt * rp.speed; if (rp.t >= rp.t1) { rp.t = rp.t1; rp.play = false; $('rpPlay').textContent = '▶'; } }
    replayApply(false);
  }
  function endReplay() {
    app.rp = null; R.setMarker(null); R.setTrail(null); R.setGuide(null); R.setLines(false);
    hideAll(); app.state = 'report'; $('reportModal').hidden = false;
  }
  // ── 구술시험 공부 ──
  const OKEY = 'dps.oral.v1';
  const oStats = () => { try { return JSON.parse(localStorage.getItem(OKEY) || '{}'); } catch (e) { return {}; } };
  const oSave = (st) => { try { localStorage.setItem(OKEY, JSON.stringify(st)); } catch (e) { /* 무시 */ } };
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function openOralHub(mode) {
    pauseFor(); $('testPick').hidden = true; $('oralHub').hidden = false;
    app.oh = { cat: app.oh ? app.oh.cat : '전체' };
    if (mode === 'mock') ohStart(DS.Quiz.pick(), 'mock'); else ohHome();
  }
  function ohHome() {
    const Q = DS.Quiz.Q, cats = ['전체'].concat(DS.Quiz.CATS), st = oStats(), oh = app.oh;
    const pool = oh.cat === '전체' ? Q : Q.filter((q) => q.cat === oh.cat);
    const seen = pool.filter((q) => st[q.q]).length, right = pool.filter((q) => st[q.q] && st[q.q].ok).length, wrongs = pool.filter((q) => st[q.q] && !st[q.q].ok);
    $('ohTitle').textContent = '구술시험 공부';
    $('ohBody').innerHTML = `<div class="oh-cats">${cats.map((c) => `<button data-c="${esc(c)}" class="${c === oh.cat ? 'sel' : ''}">${esc(c)}${c === '전체' ? '' : ` ${Q.filter((q) => q.cat === c).length}`}</button>`).join('')}</div>
      <div class="oh-modes">
        <button data-m="all"><b>문제 풀기</b><span>${esc(oh.cat)} ${pool.length}문제를 섞어서 풀고, 답할 때마다 해설을 봅니다.</span></button>
        <button data-m="wrong" ${wrongs.length ? '' : 'disabled style="opacity:.5"'}><b>틀린 문제만</b><span>${wrongs.length ? `최근 틀린 ${wrongs.length}문제를 다시 풉니다.` : '아직 틀린 문제가 없습니다.'}</span></button>
        <button data-m="mock"><b>모의 구술시험</b><span>항목별 1문제씩 5문제, 실제 시험처럼 항목별 S/U 판정.</span></button>
        <button data-m="note"><b>요약 노트</b><span>${esc(oh.cat)}의 문제·정답·해설을 한눈에 봅니다.</span></button>
      </div>
      <div class="oh-stat">학습 기록 (${esc(oh.cat)}): 푼 문제 ${seen} / ${pool.length} · 마지막에 맞힌 문제 ${right}</div>`;
    $('ohBody').querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { oh.cat = b.dataset.c; ohHome(); });
    $('ohBody').querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
      const m = b.dataset.m;
      if (m === 'all') ohStart(shuffle(pool), 'study'); else if (m === 'wrong' && wrongs.length) ohStart(shuffle(wrongs), 'study');
      else if (m === 'mock') ohStart(DS.Quiz.pick(), 'mock'); else if (m === 'note') ohNote(pool);
    });
    $('ohFt').innerHTML = `<button class="btn" id="ohReset">학습 기록 지우기</button>`;
    $('ohReset').onclick = () => { oSave({}); ohHome(); };
  }
  function ohNote(pool) {
    $('ohTitle').textContent = '요약 노트 · ' + app.oh.cat;
    $('ohBody').innerHTML = pool.map((q, i) => `<div class="oh-note"><b>${i + 1}. ${esc(q.q)}</b><span class="muted" style="font-size:12px">${esc(q.cat)}</span><div class="ans">정답: ${esc(q.a[q.c])}</div><div class="ex">${esc(q.e || '')}</div></div>`).join('');
    $('ohFt').innerHTML = `<button class="btn" id="ohBack">목록으로</button>`; $('ohBack').onclick = ohHome;
  }
  function ohStart(list, mode) { app.oh.run = { list, mode, i: 0, ans: [] }; ohQ(); }
  function ohQ() {
    const r = app.oh.run, q = r.list[r.i], mock = r.mode === 'mock';
    const nOk = r.ans.filter((a, i) => a === r.list[i].c).length;
    $('ohTitle').textContent = mock ? '모의 구술시험' : '구술 문제 풀기';
    $('ohBody').innerHTML = `<div class="oh-meta"><span>${esc(q.cat)}</span><span class="mono">${r.i + 1} / ${r.list.length}${mock ? '' : ` · 정답 ${nOk}`}</span></div><div class="oh-q">${esc(q.q)}</div><div class="oh-opts">${q.a.map((a, i) => `<button class="btn" data-i="${i}">${i + 1}. ${esc(a)}</button>`).join('')}</div><div id="ohFb"></div>`;
    $('ohFt').innerHTML = `<button class="btn" id="ohQuit">그만하기</button><button class="btn primary" id="ohNext" disabled>${r.i + 1 >= r.list.length ? '결과 보기' : '다음'}</button>`;
    $('ohQuit').onclick = ohHome;
    $('ohNext').onclick = () => { r.i++; if (r.i >= r.list.length) ohEnd(); else ohQ(); };
    $('ohBody').querySelectorAll('.oh-opts button').forEach((b) => b.onclick = () => {
      if (r.ans[r.i] != null) return; const i = +b.dataset.i; r.ans[r.i] = i; const ok = i === q.c;
      const st = oStats(); st[q.q] = { ok, t: Date.now() }; oSave(st);
      $('ohBody').querySelectorAll('.oh-opts button').forEach((x, j) => { x.disabled = true; if (j === q.c) x.classList.add('ok'); if (j === i && !ok) x.classList.add('danger'); });
      $('ohFb').innerHTML = `<div class="oh-exp"><b class="${ok ? 'tag-s' : 'tag-u'}">${ok ? '정답' : `오답 — 정답 ${q.c + 1}번`}</b><br>${esc(q.e || '')}</div>`;
      $('ohNext').disabled = false; snd.init(); snd.beep(ok ? 'step' : 'U');
    });
  }
  function ohEnd() {
    const r = app.oh.run, mock = r.mode === 'mock';
    const res = r.list.map((q, i) => ({ q, ok: r.ans[i] === q.c, a: r.ans[i] }));
    const n = res.filter((x) => x.ok).length, wrong = res.filter((x) => !x.ok);
    $('ohTitle').textContent = mock ? '모의 구술시험 결과' : '문제 풀기 결과';
    const head = mock
      ? `<div class="rep-head"><div class="verdict ${n === res.length ? 's' : 'u'}">${n === res.length ? '합격' : '불합격'}</div><div style="font-size:14px">5개 항목 중 ${n}개 만족 · 구술시험은 항목마다 충분히 설명해야 하므로 한 항목이라도 U면 불합격입니다.</div></div>`
      : `<div class="rep-head"><div class="verdict ${n / res.length >= 0.8 ? 's' : 'u'}">${Math.round(n / res.length * 100)}점</div><div style="font-size:14px">${res.length}문제 중 ${n}문제 정답</div></div>`;
    $('ohBody').innerHTML = head + res.map((x, i) => `<div class="oh-note"><b>${mock ? esc(x.q.cat) + ' — ' : ''}<span class="${x.ok ? 'tag-s' : 'tag-u'}">${x.ok ? 'S' : 'U'}</span> ${esc(x.q.q)}</b>${x.ok ? '' : `<div class="muted">내 답: ${x.a == null ? '—' : esc(x.q.a[x.a])}</div>`}<div class="ans">정답: ${esc(x.q.a[x.q.c])}</div><div class="ex">${esc(x.q.e || '')}</div></div>`).join('');
    $('ohFt').innerHTML = `${wrong.length ? '<button class="btn" id="ohRetry">틀린 문제 다시</button>' : ''}<button class="btn" id="ohAgain">${mock ? '모의시험 다시' : '처음부터 다시'}</button><button class="btn primary" id="ohHomeB">목록으로</button>`;
    if (wrong.length) $('ohRetry').onclick = () => ohStart(wrong.map((x) => x.q), 'study');
    $('ohAgain').onclick = () => (mock ? ohStart(DS.Quiz.pick(), 'mock') : ohStart(shuffle(r.list), 'study'));
    $('ohHomeB').onclick = ohHome;
    if (mock) { try { const h = JSON.parse(localStorage.getItem(HKEY) || '[]'); h.unshift({ date: new Date().toLocaleDateString('ko-KR'), cls: '-', kind: 'oral', passed: n === res.length, score: `구술 ${n}/5` }); localStorage.setItem(HKEY, JSON.stringify(h.slice(0, 30))); } catch (e) { /* 무시 */ } }
  }
  function chip(id, cls, text) { const el = $(id); el.className = 'chip ' + cls; const t = `<span class="dot"></span>${text}`; if (el.innerHTML !== t) el.innerHTML = t; }
  function stickDot(id, x, y) { const i = $(id).firstElementChild; i.style.left = (50 + x * 42) + '%'; i.style.top = (50 - y * 42) + '%'; }
  function gauge(bid, vid, v, lim, centered, unit) {
    const b = $(bid).firstElementChild;
    if (v == null || !lim) { b.style.cssText = 'width:0'; $(vid).textContent = '—'; return; }
    const fr = Math.abs(v) / lim; const col = fr < 0.6 ? 'var(--ok)' : fr < 1 ? 'var(--warn)' : 'var(--bad)';
    if (centered) { const w = U.clamp(fr, 0, 1) * 50; b.style.cssText = `background:${col};width:${w}%;left:${v >= 0 ? 50 : 50 - w}%`; }
    else b.style.cssText = `background:${col};left:0;width:${U.clamp(fr, 0, 1) * 100}%`;
    $(vid).textContent = (centered && v > 0 ? '+' : '') + (unit === '°' ? Math.round(v) : U.fmt(v, 2)) + unit + ` /${unit === '°' ? lim : U.fmt(lim, 1)}`;
  }

  // ── 허용범위 가이드 ──
  // 현재 단계의 허용범위 형상 (화면 표시·다시 보기 기록 공용)
  function guideSpec(ses, preview) {
    const st = ses.current; if (!st) return null;
    let k = st;
    if (preview && st.type === 'hover' && st.t >= st.min && ses.run && ses.run.steps[ses.run.i + 1]) k = ses.run.steps[ses.run.i + 1];
    const key = (k === st ? 'c' : 'n') + ses.idx + ':' + ses.phase + ':' + (ses.run ? ses.run.i : 'a') + ':' + (ses.run ? ses.run.side : '') + ':' + (st.type === 'emergency' && st.target ? st.target.x : '');
    const ref = ses.ctx.ref; const o = k.o || {}; let g = null;
    if (k.type === 'hover' && k === st) g = { kind: 'box', x: st.cx, y: st.altT, z: st.cz, hx: st.hx, hy: TOL.alt, hz: st.hz };
    else if (k.type === 'move') { const gm = k === st ? st : k.geom(ses.ctx, null); g = { kind: 'path', x0: gm.x0, z0: gm.z0, y0: gm.y0, x1: o.to.x, z1: o.to.z, y1: gm.y1, h: gm.vert ? TOL.diag / gm.cosA : TOL.alt, target: { x: o.to.x, y: gm.y1, z: o.to.z } }; }
    else if (k.type === 'rotate') g = { kind: 'box', x: o.at.x, y: ref + (o.dy || 0), z: o.at.z, hx: TOL.pos, hy: TOL.alt, hz: TOL.pos };
    else if (k.type === 'arc') g = { kind: 'arc', cx: o.c.x, cz: o.c.z, r: o.r, y: ref, h: TOL.alt };
    else if (k.type === 'climb') { const lo = o.band === 'ref' ? ref - 0.5 : TOL.bandMin, hi = o.band === 'ref' ? ref + 0.5 : TOL.bandMax; g = { kind: 'box', x: o.at.x, y: (lo + hi) / 2, z: o.at.z, hx: TOL.pos, hy: (hi - lo) / 2, hz: TOL.pos, color: 0x7dffb0 }; }
    else if (k.type === 'land') g = { kind: 'box', x: o.pad.x, y: ref / 2, z: o.pad.z, hx: 1, hy: ref / 2, hz: 1, color: 0x7dffb0 };
    else if (k.type === 'climbBy') g = { kind: 'box', x: o.at.x, y: ref + 2.5, z: o.at.z, hx: TOL.pos, hy: 0.5, hz: TOL.pos, color: 0x7dffb0 };
    else if (k.type === 'postcheck' || k.type === 'call') g = { kind: 'box', x: st.cx != null ? st.cx : P.H.x, y: st.y0 || ref, z: st.cz != null ? st.cz : P.H.z, hx: TOL.pos, hy: 0.5, hz: TOL.pos };
    else if (k.type === 'emergency') { const F = st.target || P.FL; g = { kind: 'path', x0: st.x0, z0: st.z0, y0: st.y0, x1: F.x, z1: F.z, y1: 0.2, h: 1.2, color: 0xff7a7a, target: { x: F.x, y: 0.1, z: F.z } }; }
    else if (k.type === 'transit') { const t = o.to === 'BD' ? (drone.pos.x < 0 ? P.B : P.D) : o.to; g = { kind: 'box', x: t.x, y: ref, z: t.z, hx: 1.2, hy: 0.6, hz: 1.2, color: 0xc7c7c7 }; }
    return { key, g };
  }
  function updateGuide() {
    const ses = app.ses; const show = (settings.aids || !!app.demo) && (app.kind !== 'exam' || settings.aidsExam);
    R.setLines(show);
    if (!ses || !show) { if (app.guideKey !== 'none') { R.setGuide(null); app.guideKey = 'none'; } return; }
    const gs = guideSpec(ses, true); if (!gs) return;
    if (gs.key === app.guideKey) return; app.guideKey = gs.key;
    R.setGuide(gs.g);
  }

  // ── 미니맵 ──
  function drawMinimap() {
    const c = $('minimap'), g = c.getContext('2d'), W = c.width, H = c.height;
    const sc = Math.min(W / (FIELD.width + 2), H / (FIELD.length + 2));
    const X = (x) => W / 2 + x * sc, Y = (z) => H - (z + 1) * sc;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#8f7d5c'; g.fillRect(X(-FIELD.width / 2), Y(FIELD.length), FIELD.width * sc, FIELD.length * sc);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2; g.strokeRect(X(-FIELD.width / 2), Y(FIELD.length), FIELD.width * sc, FIELD.length * sc);
    g.setLineDash([6, 5]); g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(0), Y(P.E.z)); g.moveTo(X(P.B.x), Y(P.B.z)); g.lineTo(X(P.D.x), Y(P.D.z)); g.stroke();
    g.beginPath(); g.arc(X(P.A.x), Y(P.A.z), FIELD.radius * sc, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(255,90,90,0.7)'; g.beginPath(); g.arc(X(0), Y(0), FIELD.safety * sc, Math.PI, Math.PI * 2); g.stroke(); g.setLineDash([]);
    for (const p of [P.H, P.FL, P.FR]) { g.fillStyle = '#2f8a57'; g.fillRect(X(p.x - 1), Y(p.z + 1), 2 * sc, 2 * sc); }
    g.font = `700 ${Math.round(sc * 2.2)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const k of ['A', 'B', 'C', 'D', 'E']) { const p = P[k]; g.fillStyle = '#ff6a1a'; g.beginPath(); g.arc(X(p.x), Y(p.z), sc * 0.7, 0, 7); g.fill(); g.fillStyle = '#fff'; g.fillText(k, X(p.x) + sc * 2.2, Y(p.z)); }
    g.fillStyle = '#fff'; g.fillText('H', X(P.H.x), Y(P.H.z)); g.fillText('F', X(P.FL.x), Y(P.FL.z)); g.fillText('F', X(P.FR.x), Y(P.FR.z)); g.fillText('P', X(0), Y(0) - sc * 1.2);
    // 궤적
    g.strokeStyle = 'rgba(255,224,102,0.85)'; g.lineWidth = 2; g.beginPath();
    const tr = app.trace; for (let i = Math.max(0, tr.length - 400); i < tr.length; i++) { const p = tr[i]; i === Math.max(0, tr.length - 400) ? g.moveTo(X(p.x), Y(p.z)) : g.lineTo(X(p.x), Y(p.z)); } g.stroke();
    // 기체
    const n = U.nose(drone.yaw); const x = X(drone.pos.x), y = Y(drone.pos.z);
    g.save(); g.translate(x, y); g.rotate(U.rad(drone.yaw));
    g.fillStyle = drone.armed ? '#3ea7ff' : '#cfd8e3'; g.beginPath(); g.moveTo(0, -sc * 2.2); g.lineTo(sc * 1.4, sc * 1.5); g.lineTo(0, sc * 0.8); g.lineTo(-sc * 1.4, sc * 1.5); g.closePath(); g.fill();
    g.restore(); void n;
  }

  // ── 토스트·안내 ──
  function toast(kind, label, why) {
    const t = $('toast'); t.className = kind === 'S' ? 's' : 'u';
    t.querySelector('.mark').textContent = kind; t.querySelector('.lbl').textContent = label;
    const w = t.querySelector('.why'); w.hidden = !why; w.textContent = why || '';
    void t.offsetWidth; t.classList.add('show'); clearTimeout(app.toastTo); app.toastTo = setTimeout(() => t.classList.remove('show'), kind === 'S' ? 1800 : 2600);
  }
  function hint(text, sec) { const h = $('hint'); h.textContent = text; h.hidden = false; clearTimeout(app.hintTo); app.hintTo = setTimeout(() => { h.hidden = true; }, (sec || 3) * 1000); }

  // ── 시험 모드: 구술 → 비행 전 점검 → 비행 ──
  function pickTest() { pauseFor(); $('testPick').hidden = false; }
  function startExam() {
    pauseFor(); $('testPick').hidden = true; $('reportModal').hidden = true; $('candModal').hidden = false; $('candCls').textContent = `무인멀티콥터 ${settings.cls}종`;
    const c = app.candidate || {}; $('candName').value = c.name || ''; $('candNo').value = c.no || ''; $('candOrg').value = c.org || '';
    setTimeout(() => $('candName').focus(), 50);
  }
  function candGo() {
    const name = $('candName').value.trim();
    if (!name) { $('candName').focus(); $('candName').style.borderColor = 'var(--bad)'; return; }
    $('candName').style.borderColor = '';
    app.candidate = { name, no: $('candNo').value.trim(), org: $('candOrg').value.trim() };
    $('candModal').hidden = true;
    app.kind = 'exam'; app.examStart = new Date(); app.examT = 0; app.examOn = true; app.airT = 0;
    app.oral = null; app.pre = null; app.post = null; app.report = null; app.savedUrl = null;
    $('repDrive').textContent = 'Google Drive 에 결과서 저장';
    app.fullFlow = !!settings.full;
    if (app.fullFlow) { if (settings.oral) openOral(); else openPreflight(); return; }
    R.applyDefect(null); startFlight('exam');
    hint(`${settings.cls}종 비행 테스트 — 제한 시간 20분 · 오른쪽 위 ‘시험 종료’로 언제든 마칠 수 있습니다`, 6);
  }
  function openOral() {
    hideAll(); app.state = 'oral';
    app.oral = { qs: DS.Quiz.pick(), i: 0, ans: [] };
    $('oralModal').hidden = false; showOralQ();
  }
  function showOralQ() {
    const o = app.oral, q = o.qs[o.i];
    $('oralProg').textContent = `${o.i + 1} / ${o.qs.length}${app.candidate ? ' · ' + app.candidate.name : ''}`; $('oralCat').textContent = q.cat; $('oralQ').textContent = q.q;
    $('oralFb').textContent = ''; $('oralNext').disabled = true;
    $('oralA').innerHTML = q.a.map((a, i) => `<button class="btn" data-i="${i}" style="text-align:left;font-weight:500">${i + 1}. ${esc(a)}</button>`).join('');
    $('oralA').querySelectorAll('button').forEach((b) => b.onclick = () => {
      if (o.ans[o.i] != null) return;
      const i = +b.dataset.i; o.ans[o.i] = i;
      $('oralA').querySelectorAll('button').forEach((x, j) => { x.classList.toggle('ok', j === q.c); if (j === i && i !== q.c) x.classList.add('danger'); });
      $('oralFb').innerHTML = i === q.c ? '<span class="tag-s">S · 정답</span>' : `<span class="tag-u">U · 오답</span> <span class="muted">정답: ${q.c + 1}번</span>`;
      $('oralNext').disabled = false;
    });
  }
  function nextOral() { const o = app.oral; o.i++; if (o.i >= o.qs.length) { $('oralModal').hidden = true; openPreflight(); } else showOralQ(); }

  const INS = (cls) => [
    { k: 'prop', label: '프로펠러 파손·균열', part: 'prop', d: '블레이드 끝단 깨짐·균열, 양쪽 길이 차이를 확인합니다.' },
    { k: 'motor', label: '모터·프로펠러 고정 볼트/너트', part: 'motor', d: '모터 고정 볼트와 프로펠러 고정 너트의 조임 상태, 유격을 확인합니다.' },
    { k: 'arm', label: '암(Arm) 폴딩 잠금 상태', part: 'lock', d: '접이식 암이 끝까지 펴져 잠금 링이 체결되었는지, 처짐이 없는지 확인합니다.' },
    { k: 'battery', label: '배터리 장착·잠금 및 전압', part: 'battery', d: '배터리가 끝까지 들어가 걸쇠가 잠겼는지, 전압이 충분한지 확인합니다.' },
    { k: 'gps', label: 'GPS 안테나 고정', part: 'gps', d: 'GPS 마스트가 똑바로 세워져 고정되었는지 확인합니다.' },
    { k: 'skid', label: '랜딩기어(스키드) 변형·고정', part: 'skid', d: '스키드가 휘거나 비틀리지 않았는지, 고정 상태를 확인합니다.' },
    { k: 'body', label: '기체 몸체·배선 상태', part: 'body', d: '몸체 균열, 커넥터 빠짐, 배선 손상이 없는지 확인합니다.' },
  ];
  function openPreflight() {
    hideAll(); app.state = 'preflight';
    drone.setClass(settings.cls); R.setClass(settings.cls); drone.reset({ x: P.H.x, z: P.H.z });
    const types = ['prop', 'arm', 'battery', 'lowbatt', 'gps', 'skid', null, null];
    const t = types[Math.floor(Math.random() * types.length)];
    const nR = DS.PRESETS[settings.cls].rotors;
    const defect = t ? { type: t === 'lowbatt' ? 'lowbatt' : t, i: Math.floor(Math.random() * nR) } : null;
    R.applyDefect(defect && defect.type !== 'lowbatt' ? defect : null);
    const cells = settings.cls === 1 ? 12 : 6;
    const volt = defect && (defect.type === 'lowbatt') ? (3.81 + Math.random() * 0.04) * cells : (4.16 + Math.random() * 0.03) * cells;
    app.pre = { defect, items: INS(settings.cls), judged: {}, cur: null, phase: 'ins', volt, cells, ok: true, wrong: [], checks: {} };
    R.camMode = 'inspect'; R.orbit.target.copy(DS.v3(P.H.x, 0.5, P.H.z)); R.orbit.dist = 3.2; R.orbit.pitch = 0.45; R.orbit.yaw = 0.5;
    $('pre').hidden = false; renderPre();
  }
  function isBad(k) {
    const d = app.pre.defect; if (!d) return false;
    return (k === 'prop' && d.type === 'prop') || (k === 'arm' && d.type === 'arm') || (k === 'battery' && (d.type === 'battery' || d.type === 'lowbatt')) || (k === 'gps' && d.type === 'gps') || (k === 'skid' && d.type === 'skid');
  }
  function focusPart(it) {
    const d = app.pre.defect; const idx = d && (it.part === 'prop' || it.part === 'lock' || it.part === 'motor') ? d.i : 0;
    const p = R.partPos(it.part, it.part === 'prop' && d && d.type === 'prop' ? d.i : it.part === 'lock' && d && d.type === 'arm' ? d.i : idx);
    R.orbit.target.copy(p); R.orbit.dist = it.part === 'body' || it.part === 'skid' ? 2.2 : 1.25; R.orbit.pitch = it.part === 'skid' ? 0.2 : 0.6;
  }
  function renderPre() {
    const pre = app.pre; const L = $('preList');
    if (pre.phase === 'ins') {
      $('preTitle').innerHTML = '비행 전 점검 <span class="chip on" id="preClock" style="font-size:12px;vertical-align:middle"></span>'; $('preSub').textContent = '항목을 눌러 해당 부위를 확인하고 양호/불량을 판정하세요. 마우스로 끌면 시점이 돌아가고, 휠로 확대됩니다.';
      L.innerHTML = pre.items.map((it, i) => {
        const j = pre.judged[it.k];
        const res = j ? (j.fixed ? '<span class="res tag-s">불량 → 정비 완료</span>' : j.v === 'good' ? '<span class="res" style="color:#9fdcbc">양호</span>' : '<span class="res tag-u">불량 판정</span>') : '<span class="res muted">미점검</span>';
        const open = pre.cur === i;
        const meas = it.k === 'battery' && open ? `<div class="meas">전압 측정: ${U.fmt(pre.volt, 1)} V (${pre.cells}S · 셀당 ${U.fmt(pre.volt / pre.cells, 2)} V, 만충 ${U.fmt(4.2 * pre.cells, 1)} V)</div>` : '';
        return `<div class="ins ${open ? 'cur' : ''}" data-i="${i}"><div class="t"><span>${i + 1}. ${it.label}</span>${res}</div>${open ? `<div class="d">${it.d}</div>${meas}${j ? '' : '<div class="row"><button class="btn small ok" data-v="good">양호</button><button class="btn small danger" data-v="bad">불량</button></div>'}` : ''}</div>`;
      }).join('');
      L.querySelectorAll('.ins').forEach((el) => {
        el.querySelector('.t').onclick = () => { pre.cur = +el.dataset.i; focusPart(pre.items[pre.cur]); renderPre(); };
        el.querySelectorAll('button[data-v]').forEach((b) => b.onclick = () => judge(pre.items[+el.dataset.i], b.dataset.v));
      });
      const done = pre.items.every((it) => pre.judged[it.k]);
      $('preNext').disabled = !done; $('preNext').textContent = '이륙 전 점검으로';
    } else {
      $('preTitle').innerHTML = '이륙 전 점검 <span class="chip on" id="preClock" style="font-size:12px;vertical-align:middle"></span>'; $('preSub').textContent = '이륙 직전 확인 항목입니다. 시작하면 시동 및 이륙 제한 시간(5분)이 흐릅니다.';
      const cks = [['area', '주변 안전 확인 및 “이륙합니다” 구호'], ['mode', '조종기 비행모드 GPS 확인'], ['thr', '스로틀 최저·트림 중립 확인'], ['wind', `풍향·풍속 확인 (수술·풍향계: 약 ${f1(wind.speed)} m/s)`]];
      L.innerHTML = (pre.ok ? '<div class="ins" style="border-color:rgba(52,209,124,.5)"><b class="tag-s">비행 전 점검 S</b><div class="d">모든 항목을 바르게 판정했습니다.</div></div>' : `<div class="ins" style="border-color:rgba(255,77,97,.5)"><b class="tag-u">비행 전 점검 U</b><div class="d">${pre.wrong.map(esc).join('<br>')}</div></div>`) +
        cks.map(([k, l]) => `<label class="ins toggle" style="cursor:pointer"><span>${l}</span><input type="checkbox" data-k="${k}" ${pre.checks[k] ? 'checked' : ''}></label>`).join('');
      L.querySelectorAll('input[data-k]').forEach((c) => c.onchange = () => { pre.checks[c.dataset.k] = c.checked; renderPre(); });
      $('preNext').disabled = !cks.every(([k]) => pre.checks[k]); $('preNext').textContent = '비행 시작';
    }
  }
  function judge(it, v) {
    const pre = app.pre, bad = isBad(it.k);
    pre.judged[it.k] = { v };
    if (v === 'bad' && bad) { pre.judged[it.k].fixed = true; R.applyDefect(null); hint('불량을 찾았습니다 — 정비(교체·체결) 후 비행합니다', 3); snd.beep('S'); }
    else if (v === 'bad' && !bad) { pre.ok = false; pre.wrong.push(`${it.label}: 양호한 상태를 불량으로 판정`); snd.beep('U'); }
    else if (v === 'good' && bad) { pre.ok = false; pre.wrong.push(`${it.label}: 불량을 발견하지 못함`); R.applyDefect(null); snd.beep('U'); }
    const next = pre.items.findIndex((x) => !pre.judged[x.k]);
    pre.cur = next >= 0 ? next : null; if (next >= 0) focusPart(pre.items[next]);
    renderPre();
  }
  function preNext() {
    const pre = app.pre;
    if (pre.phase === 'ins') { pre.phase = 'takeoff'; R.orbit.target.copy(DS.v3(P.H.x, 0.4, P.H.z)); R.orbit.dist = 5; renderPre(); return; }
    $('pre').hidden = true; startFlight('exam');
  }

  // 비행 테스트 종료: 종료 버튼 / 20분 경과 / 전체 코스 완료
  const END_TXT = { complete: '전체 코스 완료', user: '시험 종료 버튼', timeout: '제한 시간 20분 경과' };
  function endExam(reason) {
    if (app.state !== 'flight' || app.kind !== 'exam') return;
    app.endReason = reason;
    const ses = app.ses;
    if (ses && ses.phase === 'maneuver' && !ses.results[ses.idx]) {
      const sg = app.rec && app.rec.segs[ses.idx];
      app.cutIdx = ses.idx; app.cutWhy = reason === 'timeout' ? '제한 시간 20분 경과로 중단' : '시험 종료로 중단';
      if (sg) { sg.t1 = app.flightT; sg.fail = { t: app.flightT, x: drone.pos.x, y: Math.max(drone.pos.y, 0.3), z: drone.pos.z, reason: app.cutWhy }; }
    } else app.cutIdx = null;
    if (reason === 'timeout') snd.say('제한 시간 20분이 지났습니다. 시험을 종료합니다', true);
    finishFlight();
  }

  // ── 비행 종료 → 비행 후 점검 → 결과표 ──
  function finishFlight() {
    if (app.state !== 'flight') return;
    app.state = 'post'; app.demo = null;
    if (app.kind !== 'exam') { showReport(); return; }
    if (!app.endReason) app.endReason = 'complete';
    if (!app.fullFlow) { $('failModal').hidden = true; app.failOpen = false; app.examHold = false; showReport(); saveDrive(); return; }
    $('hud').hidden = true; $('failModal').hidden = true; app.failOpen = false;
    const items = ['프로펠러 파손·이물질 확인', '모터 발열·고정 상태 확인', '배터리 분리 및 온도·부풀음 확인', '기체 외관·볼트/너트 조임 상태 확인'];
    $('postChecks').innerHTML = items.map((l, i) => `<label class="ins toggle" style="cursor:pointer"><span>${l}</span><input type="checkbox" data-i="${i}"></label>`).join('');
    const d = app.examStart || new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const flightMin = Math.round(app.airT / 60);
    app.post = { flightMin };
    $('logForm').innerHTML = `
      <div class="field"><label>비행 일자</label><input type="text" value="${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}" readonly></div>
      <div class="field"><label>기체</label><input type="text" value="${esc(DS.PRESETS[settings.cls].label)}" readonly></div>
      <div class="field"><label>비행 장소</label><input type="text" value="실기시험장 (이착륙장 H)" readonly></div>
      <div class="field"><label>비행 목적</label><input type="text" value="조종자 증명 실기시험 (${settings.cls}종)" readonly></div>
      <div class="field"><label>조종자 성명</label><input type="text" id="logName" placeholder="이름" value="${esc(app.candidate ? app.candidate.name : '')}"></div>
      <div class="field"><label>비행 시간 (분)</label><input type="number" id="logMin" min="0" max="120" placeholder="분"></div>
      <div class="field" style="grid-column:1/-1"><label>특이사항</label><input type="text" id="logNote" placeholder="이상 없음"></div>`;
    $('postModal').hidden = false;
  }
  function postDone() {
    const allCk = Array.from($('postChecks').querySelectorAll('input')).every((c) => c.checked);
    const name = $('logName').value.trim(); const min = parseFloat($('logMin').value);
    const actual = app.airT / 60; app.post.min = isFinite(min) ? min : null;
    app.post.check = allCk; app.post.log = !!name && isFinite(min) && Math.abs(min - actual) <= 1;
    app.post.logWhy = !name ? '조종자 성명 누락' : !isFinite(min) ? '비행 시간 누락' : Math.abs(min - actual) > 1 ? `비행 시간 오기재 (기재 ${min}분, 실제 ${U.fmt(actual, 1)}분)` : '';
    $('postModal').hidden = true; showReport(); saveDrive();
  }
  const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  // 결과 항목 모으기 (화면 결과표·스프레드시트 공용)
  function collectReport() {
    const ses = app.ses; const exam = app.kind === 'exam'; const E = [];
    const add = (sec, name, ok, reason, notes, detail) => E.push({ sec, name, ok, reason: reason || '', notes: notes || [], detail: detail || '' });
    if (exam && app.oral) app.oral.qs.forEach((q, i) => {
      const a = app.oral.ans[i];
      add('구술시험', q.cat, a === q.c, a == null ? '미응답' : a === q.c ? '' : `오답: “${q.a[a]}” 선택 (정답 ${q.c + 1}번 “${q.a[q.c]}”)`, [], q.q);
    });
    if (exam && app.pre) {
      add('비행 전 절차', '비행 전 점검', app.pre.ok, app.pre.wrong.join(' / '), [], app.pre.defect ? '숨겨진 결함: ' + ({ prop: '프로펠러 파손', arm: '암 잠금 풀림', battery: '배터리 미체결', lowbatt: '배터리 저전압', gps: 'GPS 마스트 기울어짐', skid: '스키드 변형' }[app.pre.defect.type]) + (app.pre.ok ? ' → 발견·정비' : '') : '결함 없음');
      add('비행 전 절차', '기체의 시동', app.firstArm != null, app.firstArm != null ? '' : '시동하지 않음');
      const toT = ses ? ses.ctx.preT : 0; const toOK = ses && ses.ctx.tookOff && toT <= TOL.takeoffLimit;
      add('비행 전 절차', '이륙 전 점검 (시동 및 이륙 5분 이내)', !!toOK, toOK ? '' : (ses && ses.ctx.tookOff ? `시동·이륙 ${mmss(toT)} 소요 (5분 초과)` : '이륙하지 않음'), toOK && toT > 180 ? [`시동·이륙까지 ${mmss(toT)} — 5분 제한에 근접`] : [], `시동·이륙까지 ${f1(toT)}초`);
    }
    if (ses) ses.ids.forEach((id, i) => {
      const keep = ses.keepFirst && ses.keepFirst[i]; const r = keep || ses.results[i]; const d = DS.Exam.MANEUVERS[id];
      const sec = exam ? '실비행 기동' : '기동 연습';
      if (!r) { add(sec, d.name, exam ? false : null, exam && app.cutIdx === i ? app.cutWhy : '실시하지 않음'); if (exam && app.cutIdx === i) E[E.length - 1].mi = i; return; }
      const m = r.max || {};
      const det = `위치 최대 ${U.fmt(m.pos || 0, 2)}m · 고도 최대 ${U.fmt(m.alt || 0, 2)}m · 기수 최대 ${Math.round(m.hdg || 0)}° · 멈춤 ${r.stops}회 · ${f1(r.time)}초` + (r.emerg ? ` · 비상 강하 ${U.fmt(r.emerg.avg, 2)}m/s (기준 ${U.fmt(r.emerg.req, 2)})` : '');
      add(sec, d.name, r.result === 'S', r.result === 'U' ? `${r.reason} — 발생 단계: ${r.failStep || ''}` : '', r.notes || [], det); E[E.length - 1].mi = i;
    });
    if (exam && app.post) {
      add('비행 후 점검', '비행 후 점검', app.post.check, app.post.check ? '' : '점검 항목 누락');
      add('비행 후 점검', '비행기록', app.post.log, app.post.logWhy, [], `기재 ${app.post.min == null ? '—' : app.post.min}분 / 실제 ${f1(app.airT / 60)}분`);
    }
    if (ses) {
      add('종합능력', '안전거리 유지 (조종자 반경 14m)', ses.safetyOK, ses.safetyOK ? '' : '조종자 반경 14m 안으로 진입');
      add('종합능력', '계획성·판단력·규칙의 준수·조작의 원활성', null, '', [], '시험관 종합 판단 항목 (시뮬레이터 미평가)');
    }
    const passed = E.every((e) => e.ok !== false) && (!ses || ses.results.length === ses.ids.length);
    return { E, passed, exam };
  }
  function showReport() {
    hideAll(); app.state = 'report'; app.examOn = false;
    const ses = app.ses; const { E, passed, exam } = collectReport(); app.report = { E, passed, exam, at: new Date() };
    let last = '';
    const rows = E.map((e) => {
      const head = e.sec !== last ? `<tr class="sec"><td colspan="4">${esc(e.sec)}</td></tr>` : ''; last = e.sec;
      const rb = e.mi != null && app.rec && app.rec.segs[e.mi] ? `<div><button class="rbtn ${e.ok === false ? 'u' : ''}" data-replay="${e.mi}">▶ ${e.ok === false ? '위반 비행 다시 보기' : '비행 다시 보기'}</button></div>` : '';
      return head + `<tr><td>${esc(e.name)}${e.detail ? `<div class="muted" style="font-size:11.5px;margin-top:2px">${esc(e.detail)}</div>` : ''}${rb}</td><td class="r ${e.ok == null ? 'muted' : e.ok ? 'tag-s' : 'tag-u'}">${e.ok == null ? '—' : e.ok ? 'S' : 'U'}</td><td style="font-size:12.5px;color:var(--u)">${esc(e.reason)}</td><td style="font-size:12.5px;color:var(--warn)">${e.notes.map(esc).join('<br>')}</td></tr>`;
    });
    setTimeout(() => $('repTable').querySelectorAll('[data-replay]').forEach((b) => b.onclick = () => startReplay(+b.dataset.replay)), 0);
    $('replayAll').hidden = !(app.rec && app.rec.s.length);
    $('repTable').innerHTML = `<tr><th>항목</th><th style="text-align:center">판정</th><th>위반·불만족 사유</th><th>수정 권고 (통과 항목 포함)</th></tr>` + rows.join('');
    const v = $('repVerdict'); v.className = 'verdict ' + (passed ? 's' : 'u'); v.textContent = exam ? (passed ? '합격' : '불합격') : (passed ? '전체 만족' : '불만족 있음');
    const nS = ses ? ses.results.filter((r) => r && r.result === 'S').length : 0;
    const nNote = E.reduce((a, e) => a + e.notes.length, 0);
    const c = app.candidate;
    $('repSummary').innerHTML = `${c && exam ? `<b>${esc(c.name)}</b>${c.no ? ' · ' + esc(c.no) : ''}${c.org ? ' · ' + esc(c.org) : ''}<br>` : ''}${settings.cls}종 · ${esc(DS.PRESETS[settings.cls].label)}<br>기동 만족 ${nS} / ${ses ? ses.ids.length : 0} · 수정 권고 ${nNote}건 · ${exam ? `시험 시간 ${mmss(app.examT)} · ` : ''}전체 비행시간 ${mmss(app.airT)}${exam && app.endReason ? ` · 종료: ${END_TXT[app.endReason]}` : ''} · 바람 ${f1(wind.speed)}m/s`;
    $('repMeta').textContent = new Date().toLocaleString('ko-KR');
    $('driveStatus').textContent = '';
    drawRepMap();
    $('reportModal').hidden = false;
    try {
      const hist = JSON.parse(localStorage.getItem(HKEY) || '[]');
      hist.unshift({ date: new Date().toLocaleDateString('ko-KR'), cls: settings.cls, kind: app.kind, passed, score: ses ? `${nS}/${ses.ids.length}` : '', name: c && exam ? c.name : '' });
      localStorage.setItem(HKEY, JSON.stringify(hist.slice(0, 30)));
    } catch (e) { /* 무시 */ }
    snd.say(exam ? (passed ? '합격입니다' : '불합격입니다') : '연습 결과입니다');
  }
  function reportRows() {
    const R_ = app.report; const c = app.candidate || {}; const d = R_.at; const exam = R_.exam;
    const rows = [
      ['드론 조종자 실기시험 결과서' + (exam ? '' : ' (연습)')],
      ['응시자', exam ? c.name || '' : '(연습)', '응시 번호', c.no || ''],
      ['교육기관·시험장', c.org || '', '응시 일시', d.toLocaleString('ko-KR')],
      ['응시 종류', `무인멀티콥터 ${settings.cls}종`, '기체', DS.PRESETS[settings.cls].label],
      ['시험 시작', exam && app.examStart ? app.examStart.toLocaleString('ko-KR') : '', '종료 사유', exam && app.endReason ? END_TXT[app.endReason] : ''],
      ['시험 시간', exam ? mmss(app.examT) : '', '전체 비행시간', mmss(app.airT)],
      ['바람', `${f1(wind.speed)} m/s`, '최종 결과', exam ? (R_.passed ? '합격' : '불합격') : (R_.passed ? '전체 만족' : '불만족 있음')],
      [],
      ['과정', '항목', '판정', '위반·불만족 사유 (발생 단계)', '수정 권고 (통과 항목 포함)', '세부 수치'],
    ];
    for (const e of R_.E) rows.push([e.sec, e.name, e.ok == null ? '-' : e.ok ? 'S' : 'U', e.reason, e.notes.join(' / '), e.detail]);
    return rows;
  }
  function sheetTitle() {
    const d = app.report.at, pad = (n) => String(n).padStart(2, '0');
    const nm = app.report.exam && app.candidate ? app.candidate.name : '연습';
    return `드론실기_${settings.cls}종_${nm}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}_${app.report.exam ? (app.report.passed ? '합격' : '불합격') : '연습'}`.replace(/[\\/:*?"<>|\n\t]/g, ' ');
  }
  async function saveDrive() {
    if (!app.report || app.saving) return;
    const st = $('driveStatus'); app.saving = true; $('repDrive').disabled = true;
    st.style.color = 'var(--muted)'; st.textContent = 'Google Drive 에 결과서를 저장하는 중…';
    const r = await DS.Drive.saveSheet(sheetTitle(), reportRows());
    app.saving = false; $('repDrive').disabled = false;
    if (r.ok) {
      app.savedUrl = r.url; st.style.color = 'var(--ok)'; st.textContent = '';
      st.append('저장 완료 — “' + DS.Drive.FOLDER + '” 폴더 ');
      if (r.url) { const a = document.createElement('a'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '스프레드시트 열기'; a.style.color = 'var(--accent2)'; st.append(a); }
      $('repDrive').textContent = '다시 저장 (새 파일)';
    } else if (r.offline) {
      st.style.color = 'var(--warn)'; st.textContent = 'Google Drive 저장은 claude.ai 에서 이 시뮬레이터를 열었을 때 됩니다. 지금은 “CSV 받기”로 내려받아 구글 시트에서 여세요.';
    } else { st.style.color = 'var(--bad)'; st.textContent = r.error; }
  }
  function drawRepMap() {
    const c = $('repMap'), g = c.getContext('2d'), W = c.width, H = c.height;
    const sc = Math.min(W / (FIELD.width + 2), H / (FIELD.length + 2)); const X = (x) => W / 2 + x * sc, Y = (z) => H - (z + 1) * sc;
    g.fillStyle = '#2b3a26'; g.fillRect(0, 0, W, H); g.fillStyle = '#8f7d5c'; g.fillRect(X(-FIELD.width / 2), Y(FIELD.length), FIELD.width * sc, FIELD.length * sc);
    g.strokeStyle = 'rgba(255,255,255,0.4)'; g.setLineDash([6, 5]); g.lineWidth = 2;
    g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(0), Y(P.E.z)); g.moveTo(X(P.B.x), Y(P.B.z)); g.lineTo(X(P.D.x), Y(P.D.z)); g.stroke();
    g.beginPath(); g.arc(X(P.A.x), Y(P.A.z), FIELD.radius * sc, 0, 7); g.stroke(); g.setLineDash([]);
    for (const p of [P.H, P.FL, P.FR]) { g.fillStyle = '#2f8a57'; g.fillRect(X(p.x - 1), Y(p.z + 1), 2 * sc, 2 * sc); }
    g.font = `700 ${Math.round(sc * 2.4)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const k of ['A', 'B', 'C', 'D', 'E']) { const p = P[k]; g.fillStyle = '#ff6a1a'; g.beginPath(); g.arc(X(p.x), Y(p.z), sc * 0.7, 0, 7); g.fill(); g.fillStyle = '#fff'; g.fillText(k, X(p.x) + sc * 2.4, Y(p.z)); }
    const cols = ['#ffd23f', '#7cd3ff', '#ff9ff3', '#7dffb0', '#ffa94d', '#b197fc', '#63e6be', '#ff8787'];
    const tr = app.trace;
    for (let i = 1; i < tr.length; i++) { const a = tr[i - 1], b = tr[i]; if (b.t - a.t > 1) continue; g.strokeStyle = cols[b.m % cols.length]; g.beginPath(); g.moveTo(X(a.x), Y(a.z)); g.lineTo(X(b.x), Y(b.z)); g.stroke(); }
    for (const f of app.fails) { g.fillStyle = '#ff4d61'; g.beginPath(); g.arc(X(f.x), Y(f.z), 7, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.stroke(); }
  }

  // ── 시험장 둘러보기 ──
  function startTour() {
    hideAll(); app.state = 'tour'; app.kind = 'tour';
    R.camMode = 'tour'; R.orbit.dist = 70; R.orbit.pitch = 0.6; R.showLabels = true; R.setLines(true);
    $('hint').hidden = false; $('hint').textContent = '마우스로 끌어 돌리고 휠로 확대 · Esc 또는 여기를 눌러 비행 화면으로';
    const back = (e) => { if (app.state !== 'tour') return; if (e.type === 'keydown' && e.code !== 'Escape') return; if (e.type === 'dblclick' || e.type === 'keydown') { window.removeEventListener('keydown', back); toMenu(); } };
    window.addEventListener('keydown', back); $('view').addEventListener('dblclick', back, { once: true });
    $('hint').style.pointerEvents = 'auto'; $('hint').onclick = () => { $('hint').style.pointerEvents = 'none'; toMenu(); };
  }

  // ── 연습 선택 ──
  function openPractice() {
    const ids = DS.Exam.SEQ[settings.cls];
    $('pmTitle').textContent = `${settings.cls}종 기동별 연습`; $('pmRef').textContent = f1(settings.ref);
    const desc = {
      takeoff1: 'H에서 수직 이륙 → 3~5m 기준 고도 → 이륙 후 점검', takeoff2: 'H에서 수직 이륙 → 3~5m 기준 고도 → 이륙 후 점검',
      hover1: 'A에서 90° → 180° → 90° 회전 (대면비행 금지)', straight1: 'A → E 40m 전진, E 3초 호버링, A로 후진', straight2: 'H → C 15m 전진, C 3초 호버링, A로 7.5m 후진',
      triangle: 'A → B(D) → A 상공 +7.5m → D(B) → A', circle1: 'H에서 90° 회전 후 반경 7.5m 원주, 기수는 진행 방향', emergency1: '2m 상승 → “비상” → F로 1.5배 속도 비상 강하',
      atti1: 'ATTI 모드로 F에서 이륙 → H로 횡이동 → 착륙', crosswind: 'B(D)에서 바람 방향 90° 회전 → H로 측면 이동 → 착륙', diamond2: 'H → B → C → D → H, 멈춤 없이 통과',
    };
    $('mlist').innerHTML = ids.map((id, i) => `<button class="mcard" data-id="${id}"><span class="n">${String(i + 1).padStart(2, '0')}</span><b>${DS.Exam.MANEUVERS[id].name}</b><span>${desc[id] || ''}</span></button>`).join('');
    $('mlist').querySelectorAll('.mcard').forEach((b) => b.onclick = () => { $('practiceModal').hidden = true; startFlight('practice', { ids: [b.dataset.id] }); });
    $('practiceModal').hidden = false;
  }

  // ── 설정 ──
  function openSettings() {
    pauseFor();
    const segSel = (id, v) => document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('sel', b.dataset.v === String(v)));
    segSel('sMode', inp.cfg.stickMode); segSel('sWind', settings.wind);
    $('sWindDir').value = settings.windDir; $('sRef').value = settings.ref; $('sRefV').textContent = f1(settings.ref) + ' m';
    $('sNorm').value = settings.normal; $('sNormV').textContent = f1(settings.normal) + ' m/s';
    $('sExpo').value = inp.cfg.expo; $('sExpoV').textContent = U.fmt(inp.cfg.expo, 2);
    for (const [id, k] of [['sEdu', 'edu'], ['sStep', 'stepBar'], ['sHud', 'hud'], ['sPip', 'pip'], ['sAids', 'aids'], ['sAidsExam', 'aidsExam'], ['sTrail', 'trail'], ['sZoom', 'zoom'], ['sVoice', 'voice'], ['sSound', 'sound'], ['sFull', 'full'], ['sHQ', 'hq']]) $(id).checked = !!settings[k];
    $('settingsModal').hidden = false;
  }
  function applySettings() {
    snd.voice = settings.voice; snd.on = settings.sound; R.autoZoom = settings.zoom; document.body.classList.toggle('clean', !settings.hud); R.setQuality(settings.hq ? 'high' : 'low');
    app.guideKey = null; renderMenu();
  }

  // ── 조종기 설정 ──
  const wiz = { on: false, step: 0, base: null, steps: [
    { k: 'center', t: '모든 스틱을 가운데에 두고, 스로틀도 가운데(호버링 위치)에 둔 뒤 “다음”을 누르세요.' },
    { k: 'thr', t: '스로틀 스틱을 끝까지 <b>위로</b> 올렸다가 가운데로 돌려놓으세요.' },
    { k: 'yaw', t: '러더 스틱을 끝까지 <b>오른쪽</b>으로 밀었다가 놓으세요.' },
    { k: 'pitch', t: '엘리베이터 스틱을 끝까지 <b>위(앞)</b>로 밀었다가 놓으세요.' },
    { k: 'roll', t: '에일러론 스틱을 끝까지 <b>오른쪽</b>으로 밀었다가 놓으세요.' },
    { k: 'mode', t: '비행모드 스위치를 <b>자세(ATTI)</b> 쪽으로 바꾸세요. 없으면 “건너뛰기”.' },
    { k: 'arm', t: '시동(ARM)에 쓸 버튼·스위치를 누르세요. 없으면 “건너뛰기” (스틱 시동·Space 사용).' },
    { k: 'call', t: '“비상” 구호에 쓸 버튼을 누르세요. 없으면 “건너뛰기” (E 키 사용).' },
  ] };
  function openRc() { pauseFor(); $('rcModal').hidden = false; wiz.on = false; $('rcWiz').hidden = true; segRc(); renderMapTable(); }
  function segRc() { document.querySelectorAll('#rcMode button').forEach((b) => b.classList.toggle('sel', +b.dataset.v === inp.cfg.stickMode)); }
  function rcLive(input) {
    const p = inp.getPad();
    $('rcName').className = 'chip ' + (p ? 'on' : ''); $('rcName').innerHTML = `<span class="dot"></span>${p ? esc(shortId(p.id)) + ` · 축 ${p.axes.length}개 · 버튼 ${p.buttons.length}개` : '연결된 조종기 없음 (스틱을 한 번 움직여 보세요)'}`;
    if (p) {
      $('rcAxes').innerHTML = p.axes.map((v, i) => `<div class="axrow"><span>축 ${i}</span><div class="bar c"><i style="left:${v >= 0 ? 50 : 50 + v * 50}%;width:${Math.abs(v) * 50}%"></i></div><span>${v.toFixed(2)}</span></div>`).join('');
      $('rcBtns').innerHTML = p.buttons.map((b, i) => `<span class="chip ${b.pressed ? 'on' : ''}"><span class="dot"></span>${i}</span>`).join('');
    }
    const m2 = inp.cfg.stickMode === 2;
    stickDot('rcL', input.yaw, m2 ? input.thr : input.pitch); stickDot('rcR', input.roll, m2 ? input.pitch : input.thr);
    $('rcLl').textContent = m2 ? '스로틀·러더' : '엘리베이터·러더'; $('rcRl').textContent = m2 ? '엘리베이터·에일러론' : '스로틀·에일러론';
    for (const [id, k] of [['rcThr', 'thr'], ['rcYaw', 'yaw'], ['rcPit', 'pitch'], ['rcRol', 'roll']]) {
      const v = input[k]; $(id).firstElementChild.style.cssText = `left:${v >= 0 ? 50 : 50 + v * 50}%;width:${Math.abs(v) * 50}%;background:var(--accent)`; $(id + 'V').textContent = v.toFixed(2);
    }
    $('rcModeSw').innerHTML = `<span class="dot"></span>비행모드 스위치: ${input.modeSwitch || (inp.cfg.map && inp.cfg.map.sw && inp.cfg.map.sw.mode ? '버튼(토글)' : '없음 — G 키')}`;
    if (wiz.on) wizTick(p);
  }
  function startWiz() {
    const p = inp.getPad(); if (!p) { hint('조종기가 인식되지 않았습니다. 연결 후 스틱을 움직여 보세요.', 3); return; }
    wiz.on = true; wiz.step = 0; wiz.map = { id: p.id, kind: p.mapping === 'standard' ? 'gamepad' : 'rc', axes: {}, sw: {} }; wiz.peak = null;
    showWiz();
  }
  function showWiz() {
    const s = wiz.steps[wiz.step];
    $('rcWiz').hidden = false;
    $('rcWiz').innerHTML = `<div style="font-size:12px;color:var(--accent2)">자동 설정 ${wiz.step + 1} / ${wiz.steps.length}</div><div style="margin:6px 0 10px">${s.t}</div><div class="row">${s.k === 'center' ? '<button class="btn small primary" id="wzNext">다음</button>' : ''}${['mode', 'arm', 'call'].includes(s.k) ? '<button class="btn small" id="wzSkip">건너뛰기</button>' : ''}<button class="btn small" id="wzStop">취소</button><span class="muted" id="wzSt" style="font-size:12px"></span></div>`;
    const nb = $('wzNext'); if (nb) nb.onclick = () => { wiz.base = inp.snapshotAxes(); wiz.btnBase = inp.snapshotButtons(); wiz.step++; wiz.peak = null; showWiz(); };
    const sk = $('wzSkip'); if (sk) sk.onclick = () => { wiz.step++; wiz.peak = null; wiz.step >= wiz.steps.length ? endWiz() : showWiz(); };
    $('wzStop').onclick = () => { wiz.on = false; $('rcWiz').hidden = true; };
  }
  function wizTick(p) {
    const s = wiz.steps[wiz.step]; if (!p || s.k === 'center') return;
    const ax = Array.from(p.axes), base = wiz.base || ax.map(() => 0);
    const used = Object.values(wiz.map.axes).map((a) => a.i);
    if (['thr', 'yaw', 'pitch', 'roll', 'mode'].includes(s.k)) {
      let bi = -1, bd = 0;
      ax.forEach((v, i) => { if (used.includes(i)) return; const d = v - base[i]; if (Math.abs(d) > Math.abs(bd)) { bd = d; bi = i; } });
      if (s.k === 'mode') {
        const bb = p.buttons.findIndex((b, i) => b.pressed && !(wiz.btnBase || [])[i]);
        if (bb >= 0) { wiz.map.sw.mode = { kind: 'btn', i: bb }; advWiz(); return; }
        if (bi >= 0 && Math.abs(bd) > 0.6) { wiz.map.sw.mode = { kind: 'axis', i: bi, atti: bd > 0 ? 1 : -1 }; advWiz(); }
        return;
      }
      if (!wiz.peak && bi >= 0 && Math.abs(bd) > 0.55) wiz.peak = { i: bi, d: bd, min: Math.min(ax[bi], base[bi]), max: Math.max(ax[bi], base[bi]) };
      if (wiz.peak) {
        const pk = wiz.peak; const v = ax[pk.i]; pk.min = Math.min(pk.min, v); pk.max = Math.max(pk.max, v); if (Math.abs(v - base[pk.i]) > Math.abs(pk.d)) pk.d = v - base[pk.i];
        $('wzSt').textContent = `축 ${pk.i} 감지됨 — 스틱을 놓으세요`;
        if (Math.abs(v - base[pk.i]) < 0.2) {
          const a = { i: pk.i, inv: pk.d < 0 };
          // RC 송신기는 중심·끝값 보정 (스로틀은 가운데 기준)
          if (wiz.map.kind === 'rc') { a.ctr = base[pk.i]; if (pk.d > 0) { a.max = pk.max; a.min = base[pk.i] - (pk.max - base[pk.i]); } else { a.min = pk.min; a.max = base[pk.i] + (base[pk.i] - pk.min); } }
          wiz.map.axes[s.k] = a; advWiz();
        }
      }
    } else {
      const bb = p.buttons.findIndex((b, i) => b.pressed && !(wiz.btnBase || [])[i]);
      if (bb >= 0) { wiz.map.sw[s.k] = { kind: 'btn', i: bb }; advWiz(); return; }
      const ai = ax.findIndex((v, i) => !used.includes(i) && (!wiz.map.sw.mode || wiz.map.sw.mode.i !== i || wiz.map.sw.mode.kind !== 'axis') && Math.abs(v - base[i]) > 0.8);
      if (ai >= 0) { wiz.map.sw[s.k] = { kind: 'axis', i: ai, atti: ax[ai] - base[ai] > 0 ? 1 : -1 }; advWiz(); }
    }
  }
  function advWiz() { wiz.step++; wiz.peak = null; wiz.base = inp.snapshotAxes(); wiz.btnBase = inp.snapshotButtons(); if (wiz.step >= wiz.steps.length) endWiz(); else setTimeout(showWiz, 300); }
  function endWiz() {
    wiz.on = false; const m = wiz.map;
    if (!m.axes.thr || !m.axes.yaw || !m.axes.pitch || !m.axes.roll) { $('rcWiz').innerHTML = '네 개 스틱 축을 모두 감지하지 못했습니다. 다시 시도해 주세요.'; return; }
    m.wizard = true; inp.cfg.maps[m.id] = m; inp.cfg.map = m; inp.save();
    $('rcWiz').innerHTML = '<span class="tag-s">설정 완료!</span> 스틱을 움직여 오른쪽 표시가 맞게 움직이는지 확인하세요.';
    renderMapTable();
  }
  function renderMapTable() {
    const m = inp.cfg.map; if (!m) { $('rcMapTable').innerHTML = ''; return; }
    const nm = { thr: '스로틀', yaw: '러더', pitch: '엘리베이터', roll: '에일러론' };
    $('rcMapTable').innerHTML = '<h4 style="margin:6px 0">현재 매핑</h4>' + Object.keys(nm).map((k) => {
      const a = m.axes[k] || {};
      return `<div class="maprow"><b>${nm[k]}</b><select data-k="${k}">${Array.from({ length: Math.max(8, (inp.pad && inp.pad.axes.length) || 0) }, (_, i) => `<option value="${i}" ${a.i === i ? 'selected' : ''}>축 ${i}</option>`).join('')}</select><label class="row" style="gap:6px"><input type="checkbox" data-inv="${k}" ${a.inv ? 'checked' : ''}> 반전</label><span></span></div>`;
    }).join('') + `<div class="muted" style="font-size:12px;margin-top:6px">비행모드: ${m.sw && m.sw.mode ? (m.sw.mode.kind === 'axis' ? `축 ${m.sw.mode.i}` : `버튼 ${m.sw.mode.i}`) : '없음(G 키)'} · 시동: ${m.sw && m.sw.arm ? `${m.sw.arm.kind === 'axis' ? '축' : '버튼'} ${m.sw.arm.i}` : '없음(Space·스틱)'} · 비상: ${m.sw && m.sw.call ? `${m.sw.call.kind === 'axis' ? '축' : '버튼'} ${m.sw.call.i}` : '없음(E 키)'}</div>`;
    $('rcMapTable').querySelectorAll('select').forEach((s) => s.onchange = () => { m.axes[s.dataset.k] = Object.assign({}, m.axes[s.dataset.k], { i: +s.value, min: undefined, max: undefined, ctr: undefined }); saveMap(m); });
    $('rcMapTable').querySelectorAll('input[data-inv]').forEach((c) => c.onchange = () => { m.axes[c.dataset.inv].inv = c.checked; saveMap(m); });
  }
  function saveMap(m) { if (m.id) inp.cfg.maps[m.id] = m; inp.save(); }

  // ── 평가기준 요약 ──
  function renderCriteria(cls) {
    document.querySelectorAll('#critCls button').forEach((b) => b.classList.toggle('sel', +b.dataset.v === cls));
    const common = `<h4>공동사항 (별도 수치가 없는 모든 기동에 적용)</h4>
      <table><tr><th>항목</th><th>허용 범위</th><th>시뮬레이터 판정</th></tr>
      <tr><td>기체 위치</td><td>규정 위치 ±1m (경로는 좌우·전후 각 1m, 폭 2m)</td><td>허용 폭을 0.8배(±0.8m)로 좁혀 판정. 본체(스키드)가 범위 밖으로 완전히 나가면 U</td></tr>
      <tr><td>기준 고도</td><td>이륙 후 정지 호버링 고도 3~5m 선택, 허용 2.5~5.5m</td><td>이륙 정지 높이로 기준 고도 설정 (3~5m), 이후 ±0.5m</td></tr>
      <tr><td>기체 고도</td><td>스키드 기준 ±0.5m</td><td>대각선 경로는 경로까지 수직 거리 1m</td></tr>
      <tr><td>기수 방향</td><td>±15° (비상조작만 ±45°)</td><td>동일</td></tr>
      <tr><td>기동 흐름</td><td>3초 미만 멈춤 2회 이상 또는 3초 이상 멈춤 1회 → U<br>정지(호버링) 5초 미만 후 다음 기동 → U<br>비상조작 일시정지 3초 이상 → U</td><td>속도 0.25m/s 미만(회전은 5°/s 미만)이 0.35초 이상이면 멈춤 1회</td></tr>
      <tr><td>안전거리</td><td>조종자 중심 반경 14m, 안전라인 전방</td><td>반경 14m 안 진입 시 U</td></tr></table>`;
    const M = cls === 1 ? [
      ['이륙비행', ['H에서 이륙 상승', '정지 호버링 (3~5m 기준 고도 설정)', '이륙 후 점검 (에일러론·엘리베이터·러더)', '정지 호버링', '※ A 지점으로 전진 이동'], '수직 상승, 상승 중 멈춤 없음, 너무 느리거나 빠르지 않게, 기수 전방'],
      ['공중 정지비행(호버링)', ['A에서 기수 전방 정지 호버링', '좌(우)로 90° 회전 → 정지', '우(좌)로 180° 회전 → 정지', '좌(우)로 90° 회전해 기수 전방 → 정지'], '고도·위치 변화 없음, 회전 중 멈춤 없음, 대면비행 금지'],
      ['직진 및 후진 수평비행', ['A → E 40m 수평 전진', 'E 정지 호버링 3초 이상', 'E → A 40m 수평 후진', '정지 호버링'], 'E 지점 전후 5m까지 인정, 속도 일정'],
      ['삼각비행', ['A → B(D) 수평 이동 → 정지', 'A 상공 최고점(기준고도+7.5m)까지 45° 대각선 상승 → 정지', 'D(B)까지 45° 대각선 하강 → 정지', 'A로 수평 이동 → 정지', '※ H로 후진 이동'], '기수 전방, 경로·고도 유지'],
      ['원주비행(러더턴)', ['H 상공 기수 전방 정지 호버링', '기수 좌(우) 90° 회전 → 정지', 'A 중심 반경 7.5m 원주: H → B(D) → C → D(B) → H', 'H 복귀 정지 → 90° 회전해 기수 전방 → 정지'], '각 지점 통과, 기수는 원주 접선(진행 방향), 멈춤 없음'],
      ['비상조작', ['H 상공 기준 고도에서 2m 이상 상승 → 정지', '“비상” 구호 후 즉시 F까지 빠르게 비상 강하', '착지 또는 1m 이내에서 일시정지 후 강하', '착륙 및 시동 종료'], '일반 기동 속도의 1.5배 이상, 스로틀로 상승 금지, 기수 ±45°, 스키드 일부라도 F 안'],
      ['정상접근 및 착륙(자세모드)', ['자세제어 모드 전환', 'F에서 이륙, 기준 고도까지 상승 → 정지', 'H 상공까지 수평 횡이동 → 정지', '강하 → 착륙 및 시동 종료', '※ GPS 전환 후 이륙해 B(D)로 이동'], '모든 동작을 자세 모드로, 중심축 기준 착륙장 안'],
      ['측풍접근 및 착륙', ['B(D)에서 기수 전방 정지', '바람 방향(B 좌측·D 우측)으로 90° 회전 → 정지', '측면 상태로 H 상공까지 직선 이동 → 정지', '강하 → 착륙 및 시동 종료'], '회전 중 멈춤 없음, 기수 유지, 중심축 기준 착륙장 안'],
    ] : [
      ['이륙비행', ['H에서 이륙 상승', '정지 호버링 (3~5m 기준 고도 설정)', '이륙 후 점검 (에일러론·엘리베이터·러더)', '정지 호버링'], '수직 상승, 상승 중 멈춤 없음, 기수 전방'],
      ['직진 및 후진 수평비행', ['H → C 15m 수평 전진', 'C 정지 호버링 3초 이상', 'C → A 7.5m 수평 후진', '정지 호버링'], 'C 지점을 못 미치거나 초과하지 않음'],
      ['삼각비행', ['A → B(D) 수평 이동 → 정지', 'A 상공 최고점(기준고도+7.5m)까지 45° 대각선 상승 → 정지', 'D(B)까지 45° 대각선 하강 → 정지', 'A로 수평 이동 → 정지', '※ H로 후진 이동'], '기수 전방, 경로·고도 유지'],
      ['마름모비행', ['H 상공 기수 전방 정지 호버링', '기수 전방 유지한 채 B → C → D → H (또는 D → C → B → H)', '정지 호버링', '※ 기수 전방으로 B(D)로 이동'], '각 지점을 허용범위 안에서 통과, 멈춤 없음'],
      ['측풍접근 및 착륙', ['B(D)에서 기수 전방 정지', '바람 방향(B 좌측·D 우측)으로 90° 회전 → 정지', '측면 상태로 H 상공까지 직선 이동 → 정지', '강하 → 착륙 및 시동 종료'], '회전 중 멈춤 없음, 중심축 기준 착륙장 안'],
    ];
    $('critBody').innerHTML = `<p class="muted" style="font-size:13px;margin:0">출처: 무인비행장치 조종자 증명 세부평가기준 (무인멀티콥터 ${cls}종, 2025.9.9 개정). 시험장 35m × 80m, 제한 고도 20m, P–H 15m, H–A 7.5m, A–E 40m, B·D는 A 좌우 7.5m, C는 A 앞 7.5m, F는 H 좌우 7.5m, 착륙장 2m × 2m.</p>${common}` +
      M.map(([n, steps, crit], i) => `<h4>${i + 1}. ${n}</h4><ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol><ul><li class="muted">${crit}</li></ul>`).join('') +
      `<h4>그 밖의 평가</h4><ul><li>비행 전 점검 · 기체의 시동 · 이륙 전 점검(시동 및 이륙 5분 이내)</li><li>비행 후 점검 · 비행기록(로그북 기재)</li><li>종합능력: 안전거리 유지, 계획성, 판단력, 규칙의 준수, 조작의 원활성</li><li>구술시험: 기체 / 조종자 / 공역·비행장 / 일반지식·비상절차 / 이륙 중 엔진 고장·이륙 포기, 항목별 1문제</li></ul>`;
  }

  // ── 터치 ──
  function setupTouch() {
    inp.touch.active = true;
    for (const id of ['tsL', 'tsR']) {
      const el = $(id), knob = el.firstElementChild, key = id === 'tsL' ? 'L' : 'R';
      let pid = null;
      const move = (e) => { const r = el.getBoundingClientRect(); const x = U.clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1), y = U.clamp((e.clientY - r.top) / r.height * 2 - 1, -1, 1); inp.touch[key] = { x, y }; knob.style.transform = `translate(${x * 47}px, ${y * 47}px)`; };
      el.addEventListener('pointerdown', (e) => { pid = e.pointerId; el.setPointerCapture(pid); move(e); });
      el.addEventListener('pointermove', (e) => { if (e.pointerId === pid) move(e); });
      const up = (e) => { if (e.pointerId !== pid) return; pid = null; const keepThr = key === (inp.cfg.stickMode === 2 ? 'L' : 'R'); inp.touch[key] = { x: 0, y: keepThr ? inp.touch[key].y * 0 : 0 }; knob.style.transform = ''; };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    }
    $('tBtns').querySelectorAll('button').forEach((b) => b.onclick = () => inp.events.push({ type: b.dataset.ev }));
  }
  function showTouch(v) { if (!inp.touch.active) return; $('tsL').hidden = $('tsR').hidden = $('tBtns').hidden = !v; }

  // ── UI 연결 ──
  function bindUI() {
    document.querySelectorAll('#clsPick .cls-card').forEach((b) => b.onclick = () => { setClass(+b.dataset.cls); renderMenu(); });
    $('btnExam').onclick = () => { if (!leaveOk()) return; gearOpen(false); snd.init(); pickTest(); };
    $('gearBtn').onclick = () => gearOpen($('gearMenu').hidden);
    $('view').addEventListener('pointerdown', () => gearOpen(false));
    $('gmClass').onclick = () => { if (app.kind === 'exam') { hint('시험 중에는 기체를 바꿀 수 없습니다', 3); return; } gearOpen(false); setClass(settings.cls === 1 ? 2 : 1); if (app.state !== 'flight') toMenu(); else if (app.seqRun) runSequence(!!app.demo); else if (app.course) startFlight('free'); else { drone.reset({ x: P.H.x, z: P.H.z }); R.clearTrail(); } hint(DS.PRESETS[settings.cls].label, 3); };
    document.querySelectorAll('#testPick [data-pick]').forEach((b) => b.onclick = () => { setClass(+b.dataset.pick); startExam(); });
    $('ohClose').onclick = () => { $('oralHub').hidden = true; if (app.coursePause) { app.paused = false; app.coursePause = false; } };
    $('btnOralStudy').onclick = () => { if (!leaveOk()) return; gearOpen(false); openOralHub('study'); };
    $('sOralStudy').onclick = () => { $('settingsModal').hidden = true; openOralHub('study'); };
    document.querySelectorAll('[data-stest]').forEach((b) => b.onclick = () => { if (app.kind === 'exam' && app.state === 'flight') return; $('settingsModal').hidden = true; snd.init(); setClass(+b.dataset.stest); startExam(); });
    // 실수로 누르지 않도록 두 번 눌러 종료 (iframe 에서는 confirm 창이 막힐 수 있음)
    $('btnEndExam').onclick = () => {
      if (app.state !== 'flight' || app.kind !== 'exam') return;
      const b = $('btnEndExam');
      if (b.dataset.arm) { delete b.dataset.arm; b.textContent = '시험 종료 · 결과표'; endExam('user'); return; }
      b.dataset.arm = '1'; b.textContent = '한 번 더 누르면 종료'; clearTimeout(app.endArmTo);
      app.endArmTo = setTimeout(() => { delete b.dataset.arm; b.textContent = '시험 종료 · 결과표'; }, 3000);
    };
    $('btnPractice').onclick = () => { snd.init(); openPractice(); };
    $('btnFree').onclick = () => { if (!leaveOk()) return; gearOpen(false); snd.init(); toMenu(); hint('자유 비행 — 시동: Space / 조종기 시동 버튼', 3); };
    $('btnCourse').onclick = () => { if (!leaveOk()) return; gearOpen(false); if (app.state !== 'flight') toMenu(); openCourses('go'); };
    $('btnDemoMenu').onclick = () => { if (!leaveOk()) return; gearOpen(false); if (app.state !== 'flight') toMenu(); openCourses('demo'); };
    $('courseFree').onclick = () => { $('courseModal').hidden = true; app.paused = false; app.coursePause = false; $('pauseModal').hidden = true; if (app.state !== 'flight' || app.course || app.ses) startFlight('free'); hint('자유 비행 — 시동: Space / 조종기 시동 버튼', 3); };
    $('btnAids').onclick = toggleAids;
    $('replayAll').onclick = () => startReplay(-1);
    $('rpPlay').onclick = () => { const rp = app.rp; if (!rp) return; if (rp.t >= rp.t1) rp.t = rp.t0; rp.play = !rp.play; $('rpPlay').textContent = rp.play ? '❚❚' : '▶'; };
    document.querySelectorAll('#rpSpeed button').forEach((b) => b.onclick = () => { if (!app.rp) return; app.rp.speed = +b.dataset.v; document.querySelectorAll('#rpSpeed button').forEach((x) => x.classList.toggle('sel', x === b)); });
    $('rpSeek').oninput = () => { const rp = app.rp; if (!rp) return; rp.t = rp.t0 + (+$('rpSeek').value / 1000) * (rp.t1 - rp.t0); rp.failShown = false; R.setMarker(null); replayApply(true); };
    $('rpJump').onclick = () => { const rp = app.rp; if (!rp || !rp.fail) return; rp.t = Math.max(rp.t0, rp.fail.t - 4); rp.failShown = false; R.setMarker(null); rp.play = true; $('rpPlay').textContent = '❚❚'; };
    $('rpBack').onclick = endReplay;
    $('rpPrev').onclick = () => { const segs = app.rec.segs; let i = app.rp.mi - 1; while (i >= 0 && !segs[i]) i--; if (i >= 0) startReplay(i); };
    $('rpNext').onclick = () => { const segs = app.rec.segs; let i = app.rp.mi + 1; while (i < segs.length && !segs[i]) i++; if (i < segs.length) startReplay(i); };
    document.querySelectorAll('#courseCls button').forEach((b) => b.onclick = () => { setClass(+b.dataset.v); renderCourses(); });
    document.querySelectorAll('#demoSpeed button').forEach((b) => b.onclick = () => { app.timeScale = +b.dataset.v; document.querySelectorAll('#demoSpeed button').forEach((x) => x.classList.toggle('sel', x === b)); });
    $('demoAgain').onclick = () => (app.seqRun ? runSequence(true) : runCourse(app.course, true));
    $('demoTake').onclick = () => (app.seqRun ? runSequence(false) : runCourse(app.course, false));
    $('seqDemo').onclick = () => runSequence(true);
    $('coMin').onclick = () => { const c = $('coach'); c.classList.toggle('min'); $('coMin').textContent = c.classList.contains('min') ? '+' : '−'; try { localStorage.setItem('dps.coachMin', c.classList.contains('min') ? '1' : ''); } catch (e) { /* 무시 */ } };
    try { if (localStorage.getItem('dps.coachMin')) { $('coach').classList.add('min'); $('coMin').textContent = '+'; } } catch (e) { /* 무시 */ }
    $('seqGo').onclick = () => runSequence(false);
    $('btnTour').onclick = () => { if (!leaveOk()) return; gearOpen(false); startTour(); };
    $('btnRc').onclick = () => { gearOpen(false); openRc(); }; $('btnSettings').onclick = () => { gearOpen(false); openSettings(); };
    $('btnCriteria').onclick = () => { gearOpen(false); pauseFor(); renderCriteria(settings.cls); $('criteriaModal').hidden = false; };
    document.querySelectorAll('#critCls button').forEach((b) => b.onclick = () => renderCriteria(+b.dataset.v));
    document.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => { b.closest('.modal').hidden = true; if (b.closest('#candModal') && app.state !== 'flight') { toMenu(); return; } if (app.coursePause) { app.paused = false; app.coursePause = false; } else if (app.paused) $('pauseModal').hidden = false; });
    // 설정
    document.querySelectorAll('#sMode button').forEach((b) => b.onclick = () => { inp.setStickMode(+b.dataset.v); openSettings(); renderMenu(); });
    document.querySelectorAll('#sWind button').forEach((b) => b.onclick = () => { settings.wind = +b.dataset.v; saveSettings(); applyWind(); openSettings(); });
    $('sWindDir').onchange = () => { settings.windDir = $('sWindDir').value; saveSettings(); applyWind(); };
    $('sRef').oninput = () => { settings.ref = +$('sRef').value; $('sRefV').textContent = f1(settings.ref) + ' m'; saveSettings(); };
    $('sNorm').oninput = () => { settings.normal = +$('sNorm').value; $('sNormV').textContent = f1(settings.normal) + ' m/s'; saveSettings(); };
    $('sExpo').oninput = () => { inp.cfg.expo = +$('sExpo').value; $('sExpoV').textContent = U.fmt(inp.cfg.expo, 2); inp.save(); };
    for (const [id, k] of [['sEdu', 'edu'], ['sStep', 'stepBar'], ['sHud', 'hud'], ['sPip', 'pip'], ['sAids', 'aids'], ['sAidsExam', 'aidsExam'], ['sTrail', 'trail'], ['sZoom', 'zoom'], ['sVoice', 'voice'], ['sSound', 'sound'], ['sFull', 'full'], ['sHQ', 'hq']]) $(id).onchange = () => { settings[k] = $(id).checked; saveSettings(); applySettings(); if (k === 'pip') { R.pip = settings.pip; syncPip(); } };
    // 조종기
    document.querySelectorAll('#rcMode button').forEach((b) => b.onclick = () => { inp.setStickMode(+b.dataset.v); segRc(); renderMapTable(); renderMenu(); });
    $('rcAuto').onclick = startWiz;
    $('rcReset').onclick = () => { const p = inp.getPad(); if (p) { delete inp.cfg.maps[p.id]; inp.cfg.map = inp.defaultMap(p); inp.save(); renderMapTable(); } };
    // 구술
    $('oralNext').onclick = nextOral; $('oralSkip').onclick = () => { app.oral = null; $('oralModal').hidden = true; openPreflight(); };
    // 비행 전 점검
    $('preNext').onclick = preNext; $('preBack').onclick = () => { R.applyDefect(null); toMenu(); };
    // HUD
    $('btnCam').onclick = cycleCam; $('btnPip').onclick = togglePip; $('btnPip2').onclick = togglePip;
    $('btnPause2').onclick = () => { if (!app.failOpen) togglePause(); };
    document.querySelectorAll('#modeSeg button').forEach((b) => { b.onclick = () => { if (app.state === 'flight' && !app.paused && !app.failOpen && !app.demo) setMode(b.dataset.mode); }; });
    $('btnZoomIn').onclick = () => R.zoom(1); $('btnZoomOut').onclick = () => R.zoom(-1);
    $('btnReset').onclick = () => { if (!app.paused && !app.failOpen) resetToStart(); };
    document.querySelectorAll('#camSeg button').forEach((b) => b.onclick = () => setCam(+b.dataset.cam));
    $('pPractice').onclick = () => { togglePause(); openCourses(); };
    $('pClass').onclick = () => { togglePause(); setClass(settings.cls === 1 ? 2 : 1); if (app.ses) retryManeuver(); else drone.reset({ x: P.H.x, z: P.H.z }); hint(DS.PRESETS[settings.cls].label, 2.5); };
    document.querySelectorAll('#orbitHelp [data-view]').forEach((b) => b.onclick = () => { const v = b.dataset.view; R.orbit.pitch = v === 'top' ? 1.45 : 0.25; R.orbit.yaw = { front: Math.PI, side: Math.PI / 2, back: 0, top: 0 }[v]; });
    $('candGo').onclick = candGo; $('candName').onkeydown = (e) => { if (e.key === 'Enter') candGo(); };
    $('repDrive').onclick = saveDrive; $('repCsv').onclick = () => app.report && DS.Drive.download(sheetTitle(), reportRows()); $('btnPause').onclick = () => { if (!app.failOpen) togglePause(); };
    // 일시정지
    $('pResume').onclick = togglePause;
    $('pRetry').onclick = () => { togglePause(); retryManeuver(); };
    $('pNext').onclick = () => { togglePause(); nextManeuver(); };
    $('pDemo').onclick = () => { togglePause(); retryManeuver(); startDemo(); };
    $('pSettings').onclick = () => { $('pauseModal').hidden = true; openSettings(); };
    $('pMenu').onclick = () => { app.paused = false; R.applyDefect(null); toMenu(); };
    // 불만족 창
    $('fmBtns').onclick = (e) => {
      const a = e.target.dataset && e.target.dataset.a; if (!a) return;
      closeFail();
      if (a === 'retry') retryManeuver();
      else if (a === 'next') nextManeuver();
      else if (a === 'end') { app.ses.phase = 'done'; finishFlight(); }
      else if (a === 'pick') { openCourses(); }
      else if (a === 'demo') { retryManeuver(); startDemo(); }
    };
    // 비행 후·결과
    $('postDone').onclick = postDone;
    $('repPrint').onclick = () => window.print();
    if (window.claude) $('repPrint').hidden = true; // claude.ai 화면에서는 인쇄 창이 열리지 않음
    $('repAgain').onclick = () => { if (app.kind === 'exam') startExam(); else if (app.kind === 'practice' && app.ses) startFlight('practice', { ids: app.ses.ids, seq: app.ses.ids.length > 1 }); else toMenu(); };
    $('repMenu').onclick = toMenu;
    // HUD 상태에 따라 터치 스틱 표시
    const obs = new MutationObserver(() => showTouch(!$('hud').hidden)); obs.observe($('hud'), { attributes: true });
    snd.voice = settings.voice; snd.on = settings.sound;
  }

  window.addEventListener('DOMContentLoaded', boot);
  DS.app = app;
})(globalThis.DS = globalThis.DS || {});
