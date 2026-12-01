/* 결과서 저장: Google Drive 에 스프레드시트로 기록 (claude.ai 아티팩트로 열었을 때)
 * 그 밖의 환경(파일로 열기 등)에서는 CSV 파일로 내려받습니다.
 */
(function (DS) {
  'use strict';
  const SERVER = 'Google Drive';
  const FOLDER = '드론 실기시험 결과서';
  let mcpP = null;

  function mcp() {
    if (!mcpP) mcpP = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('mcp').catch(() => null) : Promise.resolve(null);
    return mcpP;
  }
  const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n');

  async function findFolder(m) {
    const r = await m.callTool(SERVER, 'search_files', { query: `title = '${FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, excludeContentSnippets: true, pageSize: 5 }, { cache: false });
    const files = (r.payload && r.payload.files) || [];
    if (files.length && files[0].id) return files[0].id;
    const c = await m.callTool(SERVER, 'create_file', { title: FOLDER, contentMimeType: 'application/vnd.google-apps.folder' });
    return c.payload && c.payload.id;
  }

  // 오류 코드별 안내 문구
  function explain(e) {
    const c = e && e.code;
    if (c === 'server_not_connected' || c === 'selection_required') return 'claude.ai 설정 → 커넥터에서 Google Drive 를 연결해 주세요.';
    if (c === 'needs_reauth') return 'Google Drive 연결이 만료되었습니다. claude.ai 설정 → 커넥터에서 다시 연결해 주세요.';
    if (c === 'approval_required' || c === 'not_in_manifest' || c === 'consent_required') return 'Google Drive 사용 허용이 필요합니다. 다시 누르면 허용 여부를 묻습니다.';
    if (c === 'blocked_by_policy') return '조직 정책으로 Google Drive 저장이 막혀 있습니다.';
    if (c === 'server_unavailable' || c === 'upstream_error') return 'Google Drive 응답이 없습니다. 파일이 만들어졌을 수 있으니 드라이브의 “' + FOLDER + '” 폴더를 먼저 확인해 주세요.';
    if (c === 'tool_error') return 'Google Drive 가 저장을 거부했습니다: ' + (e.message || '').slice(0, 120);
    return '저장하지 못했습니다 (' + (c || '알 수 없는 오류') + ').';
  }

  // rows: 2차원 배열 → 스프레드시트 1개 생성. 성공 시 {url}
  async function saveSheet(title, rows) {
    const m = await mcp();
    if (!m) return { ok: false, offline: true };
    try {
      const folder = await findFolder(m);
      const r = await m.callTool(SERVER, 'create_file', { title, parentId: folder || undefined, contentMimeType: 'text/csv', textContent: toCSV(rows) });
      const p = r.payload || {};
      const url = typeof p.viewUrl === 'string' && p.viewUrl.startsWith('https://') ? p.viewUrl : (p.id ? 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(p.id) : null);
      return { ok: true, url };
    } catch (e) { return { ok: false, error: explain(e), code: e && e.code }; }
  }

  // 아티팩트 밖: CSV 내려받기 (엑셀·구글시트에서 열기)
  async function download(name, rows) {
    const csv = '﻿' + toCSV(rows);
    try {
      const dl = window.claude && window.claude.use ? await Promise.race([window.claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 1500))]) : null;
      if (dl) { await dl.save({ filename: name + '.csv', data: new Blob([csv], { type: 'text/csv' }) }); return true; }
    } catch (e) { /* 일반 다운로드로 */ }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = name + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return true;
  }

  DS.Drive = { saveSheet, download, available: async () => !!(await mcp()), FOLDER };
})(globalThis.DS = globalThis.DS || {});
