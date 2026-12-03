// 채점 로직 자동 검증: node test/run-tests.js
const path = require('path');
for (const f of ['core.js', 'exam.js', 'autopilot.js']) require(path.join(__dirname, '..', 'js', f));
const DS = globalThis.DS;

function fly(cls, opt) {
  opt = opt || {};
  const drone = new DS.Drone(cls);
  const wind = new DS.Wind(); wind.set(opt.wind || 0, opt.windDir || 90, 0.3);
  const ses = new DS.Exam.Session(Object.assign({ cls, mode: opt.mode || 'exam', ids: opt.ids, quickHold: !!opt.quick }, opt.edu ? DS.Exam.EDU : {}));
  const st = ses.startState(0); drone.reset(st);
  if (opt.ids && !st.armed) {} 
  ses.start(drone.snapshot());
  const ap = new DS.Autopilot({ side: opt.side || -1, fault: opt.fault });
  const dt = 1 / 60; let t = 0; const log = [];
  let ev = {};
  while (t < (opt.maxT || 900)) {
    const { inp, act } = ap.control(dt, drone, ses);
    if (act.arm) drone.arm();
    if (act.mode) drone.setMode(act.mode);
    ev = { call: act.call };
    wind.step(dt, drone.rnd);
    drone.step(dt, inp, wind);
    ses.update(dt, drone.snapshot(inp), ev);
    for (const e of ses.drain()) {
      if (e.type === 'result' || e.type === 'maneuver' || e.type === 'done') log.push(`${t.toFixed(1)}s ${e.type} ${e.name || ''} ${e.result || ''} ${e.reason || ''}`);
    }
    if (ses.phase === 'done' || ses.phase === 'failed') break;
    t += dt;
  }
  return { ses, log, t, drone };
}

let fails = 0;
function expect(name, cond, info) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) { fails++; if (info) console.log(info); } }

for (const cls of [1, 2]) for (const side of [-1, 1]) for (const wind of [0, 2]) {
  const r = fly(cls, { side, wind });
  const ok = r.ses.phase === 'done' && r.ses.passed;
  expect(`${cls}종 모범비행 side=${side} wind=${wind} (${r.t.toFixed(0)}s)`, ok, r.log.join('\n') + '\n' + JSON.stringify(r.ses.results.map(x => x && [x.name, x.result, x.reason]), null, 0));
}
// 실수 주입 → U 나와야 함
const faults = [
  ['shortHover', 2, null, '정지 호버링 시간 미달'],
  ['midStop', 2, ['straight2'], '멈춤'],
  ['slowEmerg', 1, ['emergency1'], '속도 부족'],
  ['climbStop', 2, ['takeoff2'], '멈춤'],
];
for (const [fault, cls, ids, want] of faults) {
  const r = fly(cls, { fault, ids, mode: 'practice' });
  const res = r.ses.results.find(x => x && x.result === 'U');
  expect(`실수 '${fault}' → U (${want})`, res && res.reason.includes(want), r.log.join('\n'));
  if (res) console.log('   └ ' + res.name + ': ' + res.reason);
}
// 교육원 기준 (정지호버링 왼쪽·삼각 오른쪽·원주 왼쪽, 이륙 후 점검 순서)
for (const cls of [1, 2]) {
  const r = fly(cls, { edu: true, wind: 1.5 });
  expect(`${cls}종 교육원 기준 모범비행`, r.ses.phase === 'done' && r.ses.passed, r.log.join('\n'));
}
for (const id of ['hover1', 'triangle', 'circle1']) {
  const r = fly(1, { edu: true, ids: [id], mode: 'practice', fault: 'wrongSide' });
  const res = r.ses.results[0];
  expect(`교육원 기준 반대 방향 '${id}' → U`, res && res.result === 'U' && res.reason.includes('교육원 기준'), r.log.join('\n'));
  if (res) console.log('   └ ' + res.reason);
}
// 비행 테스트: 정지 동작만 들어가면 다음 기동 (5초 정지 불필요)
for (const cls of [1, 2]) {
  const r = fly(cls, { side: -1, edu: true, quick: true });
  expect(`${cls}종 비행 테스트(정지 동작만) 모범비행 (${r.t.toFixed(0)}s)`, r.ses.phase === 'done' && r.ses.passed, r.log.join('\n'));
  const q = fly(cls, { side: -1, edu: true, quick: true, fault: 'shortHover' });
  expect(`${cls}종 비행 테스트: 1.5초 정지 후 진행도 S`, q.ses.phase === 'done' && q.ses.passed, q.log.join('\n'));
}
console.log(fails ? `\n${fails}개 실패` : '\n모두 통과');
process.exit(fails ? 1 : 0);
