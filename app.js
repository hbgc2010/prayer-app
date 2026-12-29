'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const store = {
  get(k) { try { return localStorage.getItem('cpray_' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('cpray_' + k, v); } catch { /* 저장이 막힌 브라우저 */ } },
};
// 이 브라우저를 구분하는 임의의 값. 로그인 정보가 아니며, "내가 쓴 글"과 "오늘 기도했어요"를 기억하는 데만 씁니다.
let dev = store.get('dev');
if (!/^[a-z0-9]{16,64}$/.test(dev || '')) {
  dev = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  store.set('dev', dev);
}

const CAT_COLORS = { health: '#e0527a', family: '#ff6a13', next: '#6fa300', work: '#079fc6', heart: '#6c4bc4', church: '#2f4fd0', nation: '#d99a00', thanks: '#2fa66a', etc: '#7a82a8' };
const NOTICE = '기도제목은 한 사람의 소중한 이야기입니다. 다른 분의 이름, 병명, 연락처는 본인 동의 없이 올리지 마세요.';
const PAGE = 18;

let data = { settings: {}, cats: {}, requests: [], admin: false, pending: 0, weekPrayers: 0 };
let tab = 'open';
let cat = '';
let shown = PAGE;
let offShown = 10;
let lastView = '';
const viewOf = () => (location.hash === '#official' ? 'official' : location.hash === '#personal' ? 'personal' : 'home');
const PHOTO_ONLY = '(사진으로 올린 기도제목)';
const photoOnly = (r) => !!r.photo && r.text === PHOTO_ONLY;
const photoUrl = (id, w) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;
const picHtml = (r) => (r.photo ? `<button type="button" class="pic" data-act="more" data-id="${esc(r.id)}" aria-label="사진 크게 보기"><img loading="lazy" src="${photoUrl(r.photo, 900)}" alt="올린 사진"><span>눌러서 크게 보기</span></button>` : '');
const openCmts = new Set();
const expanded = new Set();

/* ---------- 서버 통신 ---------- */
const API = ((window.PRAYER_CONFIG || {}).SCRIPT_URL || '').trim();
const toB64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] || '');
  r.onerror = () => no(new Error('파일을 읽지 못했습니다.'));
  r.readAsDataURL(blob);
});
async function api(action, fields) {
  if (!API) throw new Error('config.js에 관리 서버 주소(SCRIPT_URL)를 넣어 주세요. (설정방법.md 참고)');
  const token = store.get('tok') || '';
  let res;
  try {
    if (!fields) {
      res = await fetch(`${API}${API.includes('?') ? '&' : '?'}action=${action}&dev=${dev}&token=${encodeURIComponent(token)}`, { cache: 'no-store' });
    } else {
      const obj = {};
      const entries = fields instanceof FormData ? [...fields.entries()] : Object.entries(fields);
      for (const [k, v] of entries) {
        if (v instanceof Blob) { obj[k] = await toB64(v); obj[k + 'Mime'] = v.type; } else obj[k] = v;
      }
      Object.assign(obj, { action, dev, token });
      res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(obj) });
    }
  } catch { throw new Error('인터넷 연결을 확인해 주세요.'); }
  let json;
  try { json = await res.json(); } catch { throw new Error('서버 응답이 올바르지 않습니다. Apps Script 배포 설정(모든 사용자)을 확인해 주세요.'); }
  if (json.ok === false) throw new Error(json.error || '요청에 실패했습니다.');
  return json;
}
function cacheData() {
  // 다음에 열 때 곧바로 보여 주려고 마지막 내용을 이 기기에 저장 (기도팀 로그인 중에는 저장하지 않음)
  try {
    if (data.admin) { localStorage.removeItem('cpray_cache'); return; }
    let s = JSON.stringify(data);
    if (s.length > 1200000) s = JSON.stringify({ ...data, requests: [] });
    localStorage.setItem('cpray_cache', s);
  } catch { /* 저장 공간이 막힌 브라우저 */ }
}
function finishSplash() {
  document.body.classList.add('ready');
  const sp = $('#splash');
  if (sp) { sp.classList.add('done'); setTimeout(() => sp.remove(), 400); }
}
async function load() {
  data = await api('list');
  cacheData();
  applyTheme();
  render();
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3800);
}

/* ---------- 주간 / 야간 ---------- */
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const mode = store.get('theme') || 'auto';
  let theme = mode;
  if (mode === 'auto') {
    const { autoMode = 'time', dayStart = 7, nightStart = 18 } = data.settings;
    if (autoMode === 'system') theme = darkQuery.matches ? 'night' : 'day';
    else {
      const h = new Date().getHours();
      const isDay = dayStart <= nightStart ? h >= dayStart && h < nightStart : h >= dayStart || h < nightStart;
      theme = isDay ? 'day' : 'night';
    }
  }
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('.theme button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
}
$('.theme').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  store.set('theme', b.dataset.mode);
  applyTheme();
});
darkQuery.addEventListener('change', applyTheme);
setInterval(applyTheme, 60000);

/* ---------- 글꼴 / 화면 설정 ---------- */
const FONTS = { system: '기본 (맑은 고딕)', gothic: '나눔고딕', barun: '나눔바른고딕', squareneo: '나눔스퀘어 네오', squareround: '나눔스퀘어 라운드', myeongjo: '나눔명조' };
function applyFont(over) {
  const s = over || data.settings;
  const f = FONTS[s.font] ? s.font : 'system';
  const t = FONTS[s.titleFont] ? s.titleFont : '';
  const el = document.documentElement;
  if (f === 'system') delete el.dataset.font; else el.dataset.font = f;
  if (t) el.dataset.tfont = t; else delete el.dataset.tfont;
}
const BRAND_SIZES = { m: '보통', l: '크게', xl: '아주 크게' };
function applyBrand(s) {
  const el = document.documentElement;
  const title = String(s.title ?? '').trim();
  el.dataset.brand = BRAND_SIZES[s.brandSize] ? s.brandSize : 'l';
  if (/^#[0-9a-f]{6}$/i.test(s.brandColor || '')) el.style.setProperty('--brand-color', s.brandColor); else el.style.removeProperty('--brand-color');
  $('#appTitle').textContent = title;
  $('#brand b').hidden = !title;
}
$('#lookBtn').addEventListener('click', () => $('#look').showModal());
$('#look').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

/* ---------- 꾸미기 ---------- */
const HOME_STYLES = { outline: '보이기', hidden: '숨기기' };
const SIZES = { normal: '보통', big: '크게', huge: '더 크게' };
const COLORS = { '#dcebff': '하늘', '#e2f3e8': '민트', '#fde7ec': '분홍', '#ece4fa': '라벤더', '#fff0d4': '버터', '#d8f0f2': '아쿠아', '#fbe3d3': '살구', '#e8ebef': '구름' };
/* 전체 색 조합: [이름, 보여 줄 색 4개(주색·짙은 색·연한 면·포인트)] */
const PALETTES = {
  blue: ['기본 파랑', '#0f4c82', '#132332', '#eef4fa', '#8cc2f0'],
  green: ['숲 초록', '#1f6b45', '#14261c', '#eaf4ee', '#9bd4b0'],
  burgundy: ['와인', '#8a2342', '#2a1219', '#f8ecf0', '#f0a9bd'],
  purple: ['라벤더 보라', '#5b3fa0', '#1e1833', '#f1ecfa', '#c5b3ef'],
  teal: ['청록', '#0b6b78', '#0f2326', '#e6f4f5', '#8fd3da'],
  brown: ['따뜻한 갈색', '#a4561a', '#2a1c10', '#fbf0e6', '#f2c08f'],
  slate: ['차분한 회청', '#3c5068', '#1a222c', '#edf0f4', '#aebccd'],
  rose: ['로즈', '#c2456b', '#2b151d', '#fdeef3', '#f4aac1'],
};
function applyPalette(name) {
  if (name && name !== 'blue' && PALETTES[name]) document.documentElement.dataset.palette = name;
  else delete document.documentElement.dataset.palette;
}
const lum = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return r * 0.299 + g * 0.587 + b * 0.114; };
function applyHomeButton(s) {
  const b = $('#homeLink');
  b.textContent = (s.homeLabel || '').trim() || '← 교회 홈페이지';
  b.dataset.style = HOME_STYLES[s.homeStyle] ? s.homeStyle : 'outline';
  b.hidden = b.dataset.style === 'hidden';
}
const DIMS = { none: '없음', low: '약하게', mid: '보통', high: '진하게' };
function applyLook(s, img) {
  const hero = $('#hero');
  const color = /^#[0-9a-f]{6}$/i.test(s.heroColor) ? s.heroColor : '';
  const src = img !== undefined ? img : s.heroImage;
  if (color) hero.style.setProperty('--hero', color); else hero.style.removeProperty('--hero');
  hero.style.setProperty('--img', src ? `url("${src}")` : 'none');
  hero.classList.toggle('hasimg', !!src);
  hero.classList.toggle('light', !src && !!color && lum(color) > 150);
  hero.dataset.dim = DIMS[s.heroDim] ? s.heroDim : 'mid';
}function applyTextSize() {
  const phone = isMobile || matchMedia('(max-width: 760px)').matches;
  const base = data.settings.textSize || 'big';
  // 방문자가 직접 고른 크기가 없으면: 관리자 설정을 따르되, 휴대폰은 최소 '크게'
  const size = SIZES[store.get('text')] ? store.get('text') : (phone && base === 'normal' ? 'big' : base);
  document.documentElement.dataset.text = size;
  document.querySelectorAll('.textsize button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.size === size));
}
$('.textsize').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  store.set('text', b.dataset.size);
  applyTextSize();
});

/* ---------- 홈페이지로 돌아가기 ---------- */
const outsideReferrer = /^https?:/.test(document.referrer) && new URL(document.referrer).origin !== location.origin ? document.referrer : '';
$('#homeLink').addEventListener('click', (e) => {
  if ($('#homeLink').getAttribute('href') !== '#') return;
  e.preventDefault();
  if (!data.owner) {
    if (history.length > 1) history.back();
    else toast('교회 홈페이지 주소가 아직 등록되지 않았습니다.');
    return;
  }
  settingsDialog();
  $('#dlgForm [name=homeUrl]').focus();
  toast('교회 홈페이지 주소를 입력하고 저장해 주세요.');
});

/* ---------- 휴대폰에 앱 설치 ---------- */
const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isMobile = isIOS || /Android/i.test(ua);
const isInstalled = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installPrompt = null;
$('#installBtn').hidden = isInstalled;
$('#installBanner').hidden = isInstalled || !isMobile;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });
addEventListener('appinstalled', () => { $('#installBtn').hidden = true; $('#installBanner').hidden = true; toast('설치했습니다. 홈 화면에서 열어 보세요.'); });
function doInstall() {
  if (installPrompt) { const p = installPrompt; installPrompt = null; p.prompt(); return; }
  const inApp = /KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\//i.test(ua);
  const steps = inApp ? ['지금 화면에서는 설치할 수 없습니다.', '메뉴에서 "다른 브라우저로 열기"를 누르세요.', (isIOS ? 'Safari' : 'Chrome') + '에서 "앱 설치"를 다시 누르세요.']
    : isIOS ? ['화면의 공유 버튼(네모에서 위로 향한 화살표)을 누르세요.', '"홈 화면에 추가"를 누르세요.', '"추가"를 누르면 끝입니다.']
    : !isMobile ? ['Chrome 또는 Edge로 이 주소를 엽니다.', '주소창 오른쪽의 설치 아이콘이나 브라우저 메뉴를 누르세요.', '"앱 설치"를 누르면 끝입니다. 이미 설치했다면 나오지 않습니다.']
    : ['브라우저 메뉴(⋮ 또는 ≡)를 누르세요.', '"앱 설치" 또는 "홈 화면에 추가"를 누르세요.', '"설치"를 누르면 끝입니다.'];
  dialog('앱 설치 방법', `<ol>${steps.map((t) => `<li>${t}</li>`).join('')}</ol>`, '확인', async () => {});
}
$('#installBtn').addEventListener('click', doInstall);
$('#installBtn2').addEventListener('click', doInstall);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- 목록 만들기 ---------- */
const nowSec = () => Math.floor(Date.now() / 1000);
function ago(t) {
  const d = nowSec() - t;
  if (d < 60) return '방금';
  if (d < 3600) return `${Math.floor(d / 60)}분 전`;
  if (d < 86400) return `${Math.floor(d / 3600)}시간 전`;
  if (d < 86400 * 7) return `${Math.floor(d / 86400)}일 전`;
  const x = new Date(t * 1000);
  return `${x.getMonth() + 1}월 ${x.getDate()}일`;
}
const isOpen = (r) => r.state === 'approved' && !r.answered && r.vis === 'public';
const isOfficial = (r) => r.official && isOpen(r);
const officialAll = () => data.requests.map((r, i) => [r, i]).filter(([r]) => r.official && r.state === 'approved' && r.vis === 'public')
  .sort((a, b) => (b[0].created - a[0].created) || (b[1] - a[1])).map((x) => x[0]);
const byNewest = (a, b) => b.created - a.created;
const SORTS = {
  new: byNewest,
  need: (a, b) => a.prayers - b.prayers || byNewest(a, b),
  most: (a, b) => b.prayers - a.prayers || byNewest(a, b),
};
function inTab(r, t) {
  if (t === 'open') return isOpen(r) && !r.official;
  if (t === 'thanks') return r.state === 'approved' && r.answered && r.vis === 'public' && !r.official;
  if (t === 'mine') return r.mine;
  if (t === 'pending') return r.state !== 'approved';
  if (t === 'team') return r.state === 'approved' && r.vis === 'team';
  return false;
}
function tabList() {
  const t = [['open', '기도 중'], ['thanks', '응답·감사'], ['mine', '내 기도제목']];
  if (data.admin) t.push(['pending', '승인 대기'], ['team', '기도팀 전용']);
  return t;
}

function card(r) {
  const color = CAT_COLORS[r.cat] || CAT_COLORS.etc;
  const label = data.cats[r.cat] || '기타';
  const waiting = r.state !== 'approved';
  const tags = [
    r.official ? '<span class="tag official">교회 공동기도</span>' : '',
    r.official && r.week ? `<span class="tag week">${esc(r.week)}</span>` : '',
    `<span class="tag">${esc(label)}</span>`,
    r.vis === 'team' ? '<span class="tag team">기도팀만 보기</span>' : '',
    waiting ? `<span class="tag wait">${data.admin ? (r.state === 'hidden' ? '숨김' : '승인 대기') : '기도팀 확인 중'}</span>` : '',
  ].join('');
  const who = r.official ? `${esc(data.settings.churchName)} 기도팀`
    : r.name ? esc(r.name) + (r.anon ? ' <small>(다른 사람에게는 &lsquo;익명&rsquo;으로 보임)</small>' : '') : '익명';
  const prayBtn = waiting ? '' : `<button type="button" class="prayed" data-act="pray" data-id="${esc(r.id)}" aria-pressed="${r.prayedToday}" ${r.prayedToday ? 'disabled' : ''}>${r.prayedToday ? '오늘 기도했어요' : '기도했어요'}</button>`;
  const count = waiting ? '' : `<p class="count">${r.prayers ? `함께 기도한 횟수 <b>${r.prayers}</b>번 · <b>${r.people}</b>명` : '첫 번째로 기도해 주세요'}</p>`;
  const cmts = openCmts.has(r.id) ? `<div class="cmts"><ul>${r.comments.map((c) => `<li><b>${esc(c.name)}</b>${esc(c.text)}${data.admin ? `<button type="button" data-act="cmtdel" data-id="${esc(r.id)}" data-cid="${esc(c.id)}">삭제</button>` : ''}</li>`).join('') || '<li class="hint">아직 응원 글이 없습니다. 따뜻한 한마디를 남겨 주세요.</li>'}</ul>
    <form data-cmt="${esc(r.id)}"><input type="text" name="name" maxlength="20" placeholder="이름" aria-label="이름" value="${esc(store.get('name') || '')}"><input type="text" name="text" maxlength="100" placeholder="응원 한마디 (100자)" aria-label="응원 한마디" required><button class="btn">남기기</button></form></div>` : '';
  const adminRow = data.admin ? `<div class="admin-row">
    ${waiting ? `<button type="button" class="btn small primary" data-act="approve" data-id="${esc(r.id)}">승인하고 공개</button>` : `<button type="button" class="btn small" data-act="hide" data-id="${esc(r.id)}">숨기기</button>`}
    ${r.vis === 'public' ? `<button type="button" class="btn small" data-act="official" data-id="${esc(r.id)}" data-on="${r.official ? 0 : 1}">${r.official ? '공동기도 해제' : '공동기도로 올리기'}</button>` : ''}
    <button type="button" class="btn small danger" data-act="del" data-id="${esc(r.id)}">삭제</button></div>` : '';
  return `<article class="card" id="r-${esc(r.id)}" style="--c:${color}">
    <div class="meta">${tags}<time>${ago(r.created)}</time></div>
    ${picHtml(r)}${photoOnly(r) ? '' : `<p class="body clamp">${esc(r.text)}</p>
    <button type="button" class="readmore" data-act="more" data-id="${esc(r.id)}" hidden>전체 보기 ▸</button>`}
    <p class="by">— ${who}</p>
    ${r.answered ? `<div class="thanks"><b>응답받았어요, 감사합니다</b>${r.answer ? `<p>${esc(r.answer)}</p>` : ''}</div>` : ''}
    <div class="actions-row">${prayBtn}${waiting ? '' : `<button type="button" class="link" data-act="cmt" data-id="${esc(r.id)}">응원 한마디${r.comments.length ? ` (${r.comments.length})` : ''}</button><button type="button" class="link" data-act="share" data-id="${esc(r.id)}">공유</button>`}<button type="button" class="link spacer" data-act="manage" data-id="${esc(r.id)}">${r.mine || data.admin ? '수정·관리' : '내 글 관리'}</button>${count}</div>
    ${cmts}${adminRow}</article>`;
}

function render() {
  const s = data.settings;
  applyLook(s);
  applyHomeButton(s);
  applyPalette(s.palette);
  applyTextSize();
  applyFont();
  $('#churchName').textContent = s.churchName;
  applyBrand(s);
  document.title = `${s.churchName} ${s.title || ''}`.trim();
  $('#greeting').textContent = s.greeting;
  $('#footer').textContent = `${s.churchName} ${s.title || ''}`.trim();
  $('#notice').textContent = s.notice || NOTICE;
  $('#verse').hidden = !s.verse;
  $('#verseText').textContent = s.verse || '';
  $('#verseRef').textContent = s.verseRef || '';
  const now = new Date();
  $('#eyebrow').textContent = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일 ${'일월화수목금토'[now.getDay()]}요일 · 오늘도 기도의 자리로`;

  const home = $('#homeLink');
  home.href = s.homeUrl || outsideReferrer || '#';
  $('#adminbar').hidden = !data.admin;
  $('#adminBtn').hidden = data.admin;
  $('#managersBtn').hidden = $('#settingsBtn').hidden = !data.owner;
  $('#myPwBtn').hidden = data.owner;
  $('#pendingBtn').innerHTML = `승인 대기${data.pending ? `<span class="badge-n">${data.pending}</span>` : ''}`;

  const openCount = data.requests.filter(isOpen).length;
  $('#stats').innerHTML = `기도 중인 제목 <b>${openCount}</b>개 · 이번 주 <b>${data.weekPrayers}</b>번 함께 기도했어요`;

  // 처음 화면의 폴더 두 개
  const offs = officialAll();
  $('#fOffCount').textContent = offs.length;
  $('#fOffSub').textContent = offs.length && offs[0].week ? `가장 최근: ${offs[0].week}` : '교회 전체가 함께 드리는 기도';
  $('#fPerCount').textContent = data.requests.filter((r) => inTab(r, 'open')).length;
  $('#offAdd').hidden = !data.admin;

  if (!tabList().some(([k]) => k === tab)) tab = 'open';
  $('#tabs').innerHTML = tabList().map(([k, name]) => {
    const n = data.requests.filter((r) => inTab(r, k)).length;
    return `<button type="button" role="tab" data-tab="${k}" aria-pressed="${k === tab}">${name}<small>${n}</small></button>`;
  }).join('');

  const inThis = data.requests.filter((r) => inTab(r, tab));
  const counts = {};
  inThis.forEach((r) => { counts[r.cat] = (counts[r.cat] || 0) + 1; });
  if (cat && !counts[cat]) cat = '';
  $('#chips').innerHTML = `<button type="button" data-cat="" aria-pressed="${cat === ''}">전체 ${inThis.length}</button>` +
    Object.entries(data.cats).filter(([k]) => counts[k]).map(([k, v]) => `<button type="button" data-cat="${k}" aria-pressed="${cat === k}"><i style="--c:${CAT_COLORS[k]}"></i>${esc(v)} ${counts[k]}</button>`).join('');

  const list = inThis.filter((r) => !cat || r.cat === cat).sort(tab === 'thanks' ? (a, b) => (b.answeredAt || 0) - (a.answeredAt || 0) : SORTS[$('#sort').value] || byNewest);
  $('#list').innerHTML = list.slice(0, shown).map(card).join('') || `<div class="empty-msg">${emptyText()}</div>`;
  $('#moreBtn').hidden = list.length <= shown;
  $('#sort').hidden = tab === 'thanks';
  renderOfficialList();
  showView();
}
function renderOfficialList() {
  const offs = officialAll();
  $('#officialList').innerHTML = offs.slice(0, offShown).map(card).join('') || '<div class="empty-msg">아직 올라온 교회 공동 기도제목이 없습니다.</div>';
  $('#offMoreBtn').hidden = offs.length <= offShown;
}
function showView() {
  const v = viewOf();
  $('#home').hidden = v !== 'home';
  $('#viewOfficial').hidden = v !== 'official';
  $('#viewPersonal').hidden = v !== 'personal';
  if (v !== lastView) { lastView = v; window.scrollTo(0, 0); }
}
addEventListener('hashchange', () => render());
function emptyText() {
  if (tab === 'thanks') return '아직 응답 소식이 없습니다. 기도의 열매를 나눠 주세요.';
  if (tab === 'mine') return '이 기기에서 올린 기도제목이 여기에 모입니다.';
  if (tab === 'pending') return '확인할 기도제목이 없습니다.';
  if (tab === 'team') return '기도팀만 보는 기도제목이 없습니다.';
  return '아직 올라온 기도제목이 없습니다.<br>첫 기도제목을 나눠 주세요.';
}

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  tab = b.dataset.tab; cat = ''; shown = PAGE;
  render();
});
$('#chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  cat = b.dataset.cat; shown = PAGE;
  render();
});
$('#sort').addEventListener('change', () => { shown = PAGE; render(); });
$('#moreBtn').addEventListener('click', () => { shown += PAGE; render(); });
$('#offMoreBtn').addEventListener('click', () => { offShown += 10; render(); });

/* ---------- 카드 안의 버튼 ---------- */
const find = (id) => data.requests.find((r) => r.id === id);
async function doPray(r, button) {
  if (r.prayedToday) return;
  const before = { p: r.prayers, n: r.people };
  r.prayedToday = true; r.prayers++; r.people++; data.weekPrayers++;
  render();
  document.querySelector(`#r-${CSS.escape(r.id)} .prayed`)?.classList.add('pop');
  try {
    const res = await api('pray', { id: r.id });
    r.prayers = res.prayers; r.people = res.people;
    render();
  } catch (err) {
    r.prayedToday = false; r.prayers = before.p; r.people = before.n; data.weekPrayers--;
    render();
    toast(err.message);
  }
}
async function adminDo(action, fields, msg) {
  try { await api(action, fields); await load(); if (msg) toast(msg); } catch (err) { toast(err.message); }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || !b.dataset.id) return;
  const r = find(b.dataset.id);
  if (!r) return;
  const act = b.dataset.act;
  if (act === 'pray') doPray(r);
  else if (act === 'more') readDialog(r);
  else if (act === 'cmt') { openCmts.has(r.id) ? openCmts.delete(r.id) : openCmts.add(r.id); render(); }
  else if (act === 'share') shareRequest(r);
  else if (act === 'manage') manageDialog(r);
  else if (act === 'approve') adminDo('req_status', { id: r.id, status: 'approved' }, '공개했습니다.');
  else if (act === 'hide') adminDo('req_status', { id: r.id, status: 'hidden' }, '숨겼습니다. 글쓴이에게는 "확인 중"으로 보입니다.');
  else if (act === 'official') adminDo('req_official', { id: r.id, on: b.dataset.on }, b.dataset.on === '1' ? '교회 공동 기도제목으로 올렸습니다.' : '공동 기도제목에서 내렸습니다.');
  else if (act === 'del') { if (confirm('이 기도제목을 삭제합니다. 되돌릴 수 없습니다.')) adminDo('req_delete', { id: r.id }, '삭제했습니다.'); }
  else if (act === 'cmtdel') { if (confirm('이 응원 글을 삭제할까요?')) adminDo('comment_delete', { id: r.id, cid: b.dataset.cid }); }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-cmt]');
  if (!f) return;
  e.preventDefault();
  const fd = new FormData(f);
  store.set('name', String(fd.get('name') || '').trim());
  const btn = f.querySelector('button');
  btn.disabled = true;
  try {
    await api('comment_add', { id: f.dataset.cmt, name: fd.get('name'), text: fd.get('text') });
    openCmts.add(f.dataset.cmt);
    await load();
    toast('응원을 남겼습니다.');
  } catch (err) { toast(err.message); btn.disabled = false; }
});

async function shareRequest(r) {
  const url = `${location.origin}${location.pathname}?r=${r.id}`;
  const text = `[${data.settings.churchName} ${data.settings.title}] 함께 기도해 주세요.`;
  try {
    if (navigator.share) { await navigator.share({ title: text, url }); return; }
    await navigator.clipboard.writeText(url);
    toast('주소를 복사했습니다. 카카오톡 등에 붙여 넣어 주세요.');
  } catch (err) {
    if (err?.name === 'AbortError') return;
    dialog('주소 복사', `<label>아래 주소를 복사해 주세요<input type="text" value="${esc(url)}" readonly onfocus="this.select()"></label>`, '확인', async () => {});
  }
}

/* ---------- 대화창 ---------- */
function dialog(title, body, okLabel, onOk, extra = '', wide = false) {
  const form = $('#dlgForm');
  $('#dlg').classList.toggle('wide', !!wide);
  form.innerHTML = `<h3>${title}</h3>${body}<p class="err" id="dlgErr" role="alert"></p><div class="actions">${extra}<button type="button" class="btn ghost" id="dlgCancel">닫기</button>${okLabel ? `<button class="btn primary" id="dlgOk">${okLabel}</button>` : ''}</div>`;
  $('#dlgCancel').onclick = () => $('#dlg').close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!onOk) return;
    $('#dlgOk').disabled = true;
    $('#dlgErr').textContent = '';
    try {
      if ((await onOk(new FormData(form))) !== false) $('#dlg').close();
    } catch (err) {
      $('#dlgErr').textContent = err.message;
    }
    if ($('#dlgOk')) $('#dlgOk').disabled = false;
  };
  if (!$('#dlg').open) $('#dlg').showModal();
}
const field = (label, name, type = 'text', value = '', extra = '') =>
  `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
const catOptions = (sel) => Object.entries(data.cats).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
const counter = () => {
  const ta = $('#dlgForm textarea[name=text]'), c = $('#dlgForm .counter');
  if (!ta || !c) return;
  const upd = () => { c.textContent = `${ta.value.length} / ${ta.maxLength}`; };
  ta.addEventListener('input', upd); upd();
};

/* ---------- 긴 글 읽기 · 주간 표시 ---------- */
let olderOpen = false;
document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('older')) olderOpen = e.target.open; }, true);
function readDialog(r) {
  const who = r.official ? `${esc(data.settings.churchName)} 기도팀` : r.name ? esc(r.name) : '익명';
  const head = r.official ? `교회 공동 기도제목${r.week ? ' · ' + esc(r.week) : ''}` : esc(data.cats[r.cat] || '기타');
  const pray = r.state === 'approved' ? `<button type="button" class="btn primary left" data-act="pray" data-id="${esc(r.id)}" ${r.prayedToday ? 'disabled' : ''}>${r.prayedToday ? '오늘 기도했어요' : '기도했어요'}</button>` : '';
  dialog(head, `<div class="reader">${r.photo ? `<img class="bigpic" src="${photoUrl(r.photo, 1600)}" alt="올린 사진">` : ''}${photoOnly(r) ? '' : `<p class="body">${esc(r.text)}</p>`}<p class="by">— ${who}</p></div>`, '', null, pray, true);
}
function fit() {
  document.querySelectorAll('.card .body.clamp').forEach((p) => {
    const b = p.nextElementSibling;
    if (b && b.classList.contains('readmore')) b.hidden = !(p.scrollHeight > p.clientHeight + 2);
  });
}
new MutationObserver(() => requestAnimationFrame(fit)).observe(document.querySelector('main'), { childList: true, subtree: true });
addEventListener('resize', () => requestAnimationFrame(fit));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
const weekChoices = () => {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay());   // 이번 주 주일(일요일) 기준
  const inMonth = Math.ceil(d.getDate() / 7);
  const doy = Math.round((d - new Date(d.getFullYear(), 0, 1)) / 86400000) + 1;
  return [`${d.getMonth() + 1}월 ${inMonth}주차`, `${d.getFullYear()}년 제${Math.ceil(doy / 7)}주`];
};
const weekField = (val, preset) => {
  const ch = weekChoices();
  return `<label>주간 표시 (선택)<input type="text" name="week" maxlength="30" value="${esc(preset ? ch[0] : val)}" placeholder="예: ${ch[0]}"></label>
    <div class="weekquick" role="group" aria-label="주간 빠른 입력">${ch.map((x) => `<button type="button" class="btn small" data-week="${esc(x)}">${esc(x)}</button>`).join('')}<button type="button" class="btn small ghost" data-week="">표시 안 함</button></div>`;
};
const weekQuick = () => {
  const inp = $('#dlgForm [name=week]');
  if (!inp) return;
  $('#dlgForm').querySelectorAll('[data-week]').forEach((b) => { b.onclick = () => { inp.value = b.dataset.week; inp.focus(); }; });
};

/* ---------- 기도제목 나누기 ---------- */
function photoChooser() {
  return `<div class="howto"><p class="howhead">어떻게 올리시겠어요?</p>
    <div class="how3">
      <button type="button" class="how" id="howText"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg><b>글로 쓰기</b></button>
      <label class="how"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><b>사진 찍기</b><input type="file" accept="image/*" capture="environment" id="camIn"></label>
      <label class="how"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M5 18l5-5 4 4 2-2 3 3"/></svg><b>사진첩에서 고르기</b><input type="file" accept="image/*" id="galIn"></label>
    </div>
    <div class="photoprev" id="photoPrev" hidden><img alt="올릴 사진 미리보기"><div><b>이 사진을 올립니다</b><button type="button" class="btn small" id="photoDel">사진 빼기</button></div></div>
    <p class="hint">손글씨로 적은 기도제목을 사진으로 찍어 올려도 됩니다.</p></div>`;
}
function photoSetup() {
  const st = { blob: null };
  const prev = $('#photoPrev');
  const pick = async (file) => {
    if (!file) return;
    try { st.blob = await shrinkImage(file, 1400, 0.82); } catch (err) { $('#dlgErr').textContent = err.message; return; }
    $('#dlgErr').textContent = '';
    prev.querySelector('img').src = URL.createObjectURL(st.blob);
    prev.hidden = false;
    $('#dlgForm [name=text]').placeholder = '사진만 올려도 됩니다. 덧붙일 말이 있으면 적어 주세요.';
  };
  ['#camIn', '#galIn'].forEach((s) => { $(s).onchange = (e) => { pick(e.target.files[0]); e.target.value = ''; }; });
  $('#photoDel').onclick = () => { st.blob = null; prev.hidden = true; };
  $('#howText').onclick = () => $('#dlgForm [name=text]').focus();
  return st;
}
function submitDialog(official = false) {
  let st = { blob: null };
  const body = official
    ? `<p class="hint">교회 전체가 함께 기도할 제목을 올립니다. &lsquo;교회 공동 기도제목&rsquo; 폴더에 들어갑니다.</p>${photoChooser()}
       <label>분류<select name="cat">${catOptions('church')}</select></label>
       ${weekField('', true)}`
    : `<p class="hint">가까운 이야기일수록 조심스럽게 적어 주세요. ${data.settings.requireApproval ? '기도팀이 확인한 뒤 공개됩니다.' : '올리면 바로 공개됩니다.'}</p>${photoChooser()}` +
      field('이름 (또는 별명)', 'name', 'text', store.get('name') || '', 'maxlength="20" placeholder="예: 김은혜 집사" autocomplete="off"') +
      '<label><input type="checkbox" name="anon" value="1"> 다른 사람에게는 &lsquo;익명&rsquo;으로 보이게 (기도팀은 이름을 볼 수 있습니다)</label>' +
      `<label>분류<select name="cat">${catOptions('family')}</select></label>`;
  dialog(official ? '공동 기도제목 올리기' : '내 기도제목 올리기',
    body + `<label>기도제목 <span class="counter"></span><textarea name="text" maxlength="${official ? 1500 : 500}" placeholder="${official ? '예: 다음 주 청년부 수련회를 위해 / 교회를 위한 공동기도문 (최대 1500자)' : '무엇을 위해 기도해 드릴까요?'}"></textarea></label>` +
    (official ? '' : `<label>공개 범위<select name="vis"><option value="public">모두에게 공개</option><option value="team">기도팀만 보기 (조용히 기도받고 싶어요)</option></select></label>
      ${field('수정용 PIN (숫자 4~8자리)', 'pin', 'text', '', 'required inputmode="numeric" pattern="\\d{4,8}" maxlength="8" autocomplete="off" placeholder="예: 1234"')}
      <p class="hint">나중에 고치거나 &lsquo;응답받았어요&rsquo;를 표시할 때 씁니다. 이 기기에서는 다시 묻지 않으니, 다른 기기를 위해 기억해 두세요.</p>
      <div class="hp" aria-hidden="true"><label>웹사이트<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>`),
    '올리기',
    async (f) => {
      const text = String(f.get('text') || '').trim();
      if (!st.blob && text.length < 5) throw new Error('기도제목을 글로 적거나, 사진을 올려 주세요.');
      if (!official) store.set('name', String(f.get('name') || '').trim());
      const fields = { ...Object.fromEntries(f.entries()), ...(official ? { official: 1 } : {}) };
      if (st.blob) fields.photo = st.blob;
      const res = await api('submit', fields);
      await load();
      tab = res.state === 'approved' && !official ? 'open' : official ? 'open' : 'mine';
      shown = PAGE; offShown = 10; cat = '';
      location.hash = official ? 'official' : 'personal';
      render();
      toast(official ? '공동 기도제목을 올렸습니다.' : res.state === 'approved' ? '기도제목을 올렸습니다. 함께 기도하겠습니다.' : '올렸습니다. 기도팀이 확인한 뒤 공개됩니다.');
    });
  counter(); weekQuick();
  st = photoSetup();
}
$('#shareBtn').addEventListener('click', () => submitDialog(false));
$('#shareBtn2').addEventListener('click', () => submitDialog(false));
$('#offAdd').addEventListener('click', () => submitDialog(true));

/* ---------- 내 글 / 기도팀: 수정·응답·삭제 ---------- */
function manageDialog(r) {
  const needPin = !r.mine && !data.admin;
  const pinSaved = store.get('pin_' + r.id) || '';
  const withPin = (o) => (needPin ? { ...o, pin: $('#dlgForm [name=pin]').value } : o);
  dialog('기도제목 수정·관리',
    (needPin ? field('수정용 PIN', 'pin', 'text', pinSaved, 'required inputmode="numeric" maxlength="8" autocomplete="off"') + '<p class="hint">올릴 때 정한 숫자입니다. 글을 올린 기기에서는 묻지 않습니다.</p>' : '') +
    field('이름 (또는 별명)', 'name', 'text', r.name, 'maxlength="20"') +
    (r.official ? '' : `<label><input type="checkbox" name="anon" value="1" ${r.anon ? 'checked' : ''}> 다른 사람에게는 &lsquo;익명&rsquo;으로 보이게</label>`) +
    (r.official ? weekField(r.week || '', false) : '') +
    `<label>분류<select name="cat">${catOptions(r.cat)}</select></label>
     <label>기도제목 <span class="counter"></span><textarea name="text" required minlength="5" maxlength="${r.official ? 1500 : 500}">${esc(r.text)}</textarea></label>
     <label>공개 범위<select name="vis"><option value="public" ${r.vis === 'public' ? 'selected' : ''}>모두에게 공개</option><option value="team" ${r.vis === 'team' ? 'selected' : ''}>기도팀만 보기</option></select></label>
     ${data.settings.requireApproval && !data.admin ? '<p class="hint">내용을 바꾸면 기도팀이 다시 확인한 뒤 공개됩니다.</p>' : ''}
     <label>응답·감사 나눔 (선택)<textarea name="answer" maxlength="300" placeholder="기도가 응답되었다면 감사의 말을 남겨 주세요.">${esc(r.answer)}</textarea></label>`,
    '수정 저장',
    async (f) => {
      const o = withPin({ id: r.id, name: f.get('name'), anon: f.get('anon') || '', cat: f.get('cat'), text: f.get('text'), vis: f.get('vis'), ...(r.official ? { week: f.get('week') || '' } : {}) });
      await api('req_edit', o);
      if (needPin) store.set('pin_' + r.id, o.pin);
      await load();
      toast('저장했습니다.');
    },
    `<span class="left"><button type="button" class="btn danger" id="mDel">삭제</button></span><button type="button" class="btn" id="mAns">${r.answered ? '응답 내용 저장' : '응답받았어요'}</button>${r.answered ? '<button type="button" class="btn" id="mUndo">다시 기도 중으로</button>' : ''}`);
  counter();
  const run = async (action, fields, msg) => {
    try {
      const o = withPin({ id: r.id, ...fields });
      await api(action, o);
      if (needPin) store.set('pin_' + r.id, o.pin);
      $('#dlg').close();
      await load();
      toast(msg);
    } catch (err) { $('#dlgErr').textContent = err.message; }
  };
  $('#mAns').onclick = () => run('req_answer', { on: 1, answer: $('#dlgForm [name=answer]').value }, '감사합니다! 응답·감사 목록으로 옮겼습니다.');
  $('#mUndo')?.addEventListener('click', () => run('req_answer', { on: 0 }, '다시 기도 중으로 옮겼습니다.'));
  $('#mDel').onclick = () => { if (confirm('이 기도제목을 삭제합니다. 되돌릴 수 없습니다.')) run('req_delete', {}, '삭제했습니다.'); };
}

/* ---------- 함께 기도하기 (기도회 모드) ---------- */
let queue = [];
let qi = 0;
let prayedNow = 0;
const weekOf = (r) => {
  const w = String(r.week || '').replace(/\s+/g, '');
  if (w) return 'w:' + w;
  const d = new Date(r.created * 1000); d.setDate(d.getDate() - d.getDay());
  return `d:${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
function openPrayMode() {
  // 교회 공동 기도제목은 가장 최근 주간에 올린 것만 (지난 주간 것은 함께 기도하기에서 빼기)
  const latest = officialAll().find((r) => !r.answered);
  const pool = data.requests.filter((r) => r.state === 'approved' && !r.answered && (!r.official || (latest && weekOf(r) === weekOf(latest))));
  // 공동 기도제목 먼저, 그다음 기도를 덜 받은 순서
  queue = pool.sort((a, b) => (b.official - a.official) || (a.prayers - b.prayers) || (Math.random() - .5));
  qi = 0; prayedNow = 0;
  $('#pray').hidden = false;
  document.body.style.overflow = 'hidden';
  showPray();
}
function closePrayMode() {
  $('#pray').hidden = true;
  document.body.style.overflow = '';
  render();
}
function showPray() {
  const stage = $('#prayStage');
  if (!queue.length || qi >= queue.length) {
    $('#prayCount').textContent = '';
    stage.innerHTML = `<div class="pray-card pray-end"><h2>${queue.length ? '오늘의 기도를 마쳤습니다' : '기도할 제목이 아직 없습니다'}</h2>
      <p>${queue.length ? `${prayedNow}개의 기도제목을 위해 함께 기도했습니다.<br>수고하셨습니다. 하나님께서 들으십니다.` : '기도제목을 나누면 함께 기도할 수 있습니다.'}</p>
      <button class="btn glow" id="prayDone">${queue.length ? '마치기' : '닫기'}</button></div>`;
    $('#prayDone').onclick = closePrayMode;
    return;
  }
  const r = queue[qi];
  $('#prayCount').textContent = `${qi + 1} / ${queue.length}`;
  stage.innerHTML = `<div class="bar-progress"><i style="width:${(qi / queue.length) * 100}%"></i></div>
    <div class="pray-card"><span class="tag ${r.official ? 'official' : ''}">${r.official ? '교회 공동기도' + (r.week ? ' · ' + esc(r.week) : '') : esc(data.cats[r.cat] || '기타')}</span>
    ${r.photo ? `<img class="praypic" src="${photoUrl(r.photo, 1000)}" alt="올린 사진">` : ''}${photoOnly(r) ? '' : `<p class="body">${esc(r.text)}</p>`}<p class="by">— ${r.official ? esc(data.settings.churchName) + ' 기도팀' : esc(r.name || '익명')}</p></div>
    <p class="pray-guide">잠시 눈을 감고, 이 제목을 위해 마음을 모아 기도해 주세요.</p>
    <div class="pray-btns"><button class="btn glow" id="prayDo">${r.prayedToday ? '다음 기도제목으로' : '기도했어요'}</button><button class="btn light" id="praySkip">건너뛰기</button></div>`;
  $('#prayDo').onclick = async () => {
    prayedNow++;
    if (!r.prayedToday) {
      r.prayedToday = true; r.prayers++; r.people++; data.weekPrayers++;
      api('pray', { id: r.id }).then((res) => { r.prayers = res.prayers; r.people = res.people; }).catch(() => {});
    }
    qi++; showPray();
  };
  $('#praySkip').onclick = () => { qi++; showPray(); };
}
$('#prayBtn').addEventListener('click', openPrayMode);
$('#prayClose').addEventListener('click', closePrayMode);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#pray').hidden) closePrayMode(); });

/* ---------- 관리자 ---------- */
$('#adminBtn').addEventListener('click', () => {
  const setup = data.needsSetup;
  dialog(setup ? '관리자 비밀번호 만들기' : '기도팀 로그인',
    (setup ? '<p class="hint">처음 한 번만 만듭니다. 8자 이상으로 정하고 잘 보관해 주세요.</p>' : '') +
    (setup ? '' : field('이름', 'name', 'text', '', 'maxlength="20" autocomplete="username"') + '<p class="hint">최고 관리자는 이름을 비워 두세요.</p>') +
    field('비밀번호', 'password', 'password', '', 'required autofocus autocomplete="current-password"') +
    (setup ? field('비밀번호 다시 입력', 'again', 'password', '', 'required') : ''),
    setup ? '만들기' : '로그인',
    async (f) => {
      if (setup && f.get('password') !== f.get('again')) throw new Error('두 비밀번호가 서로 다릅니다.');
      const res = await api('login', { name: f.get('name') || '', password: f.get('password') });
      store.set('tok', res.token);
      await load();
      toast('관리자로 로그인했습니다.');
    });
});

async function shrinkImage(file, max = 1800, q = 0.85) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('사진을 읽지 못했습니다. 다른 사진을 골라 주세요.'); }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('사진을 읽지 못했습니다.'))), 'image/jpeg', q));
}
function settingsDialog() {
  const s = data.settings;
  const opts = (map, sel) => Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
  dialog('설정',
    field('교회 이름', 'churchName', 'text', s.churchName, 'required') +
    `<fieldset><legend>로고 옆 글씨</legend>
       <label>글씨 내용 (비우면 표시하지 않음)<input type="text" name="title" value="${esc(s.title)}" maxlength="20"></label>
       <label>글씨 크기<select name="brandSize">${opts(BRAND_SIZES, s.brandSize || 'l')}</select></label>
       <label>글씨 색 <input type="color" name="brandColor" value="${esc(s.brandColor || PALETTES[s.palette || 'blue'][1])}"></label>
       <label class="chk"><input type="checkbox" name="brandAuto" value="1" ${s.brandColor ? '' : 'checked'}> 앱 전체 색 조합에 맞추기</label>
       <p class="hint">글꼴은 아래 &lsquo;제목 글꼴&rsquo;을 따릅니다. 모든 화면에 똑같이 적용됩니다.</p></fieldset>` +
    field('첫 화면 문구', 'greeting', 'text', s.greeting, 'maxlength="80"') +
    `<label>이번 주 말씀 (선택)<textarea name="verse" maxlength="300" placeholder="본문 내용을 직접 입력해 주세요">${esc(s.verse)}</textarea></label>` +
    field('말씀 출처', 'verseRef', 'text', s.verseRef, 'maxlength="40" placeholder="예: 빌립보서 4:6-7"') +
    `<label>맨 아래 안내문 (비우면 기본 안내)<textarea name="notice" maxlength="300">${esc(s.notice)}</textarea></label>
     <label><input type="checkbox" name="requireApproval" value="1" ${s.requireApproval ? 'checked' : ''}> 기도팀이 확인한 뒤에 공개 (권장)</label>
     <p class="hint">끄면 올리는 즉시 모두에게 보입니다. 부적절한 글은 나중에 &lsquo;숨기기&rsquo;로 내릴 수 있습니다.</p>` +
    field('교회 홈페이지 주소 (돌아가기 버튼)', 'homeUrl', 'text', s.homeUrl, 'inputmode="url" placeholder="예: www.교회주소.com"') +
    field('홈페이지 버튼 글자', 'homeLabel', 'text', s.homeLabel || '← 교회 홈페이지', 'maxlength="16"') +
    `<label>홈페이지 버튼<select name="homeStyle">${opts(HOME_STYLES, s.homeStyle || 'outline')}</select></label>
     <fieldset><legend>전체 색 조합</legend>
       <input type="hidden" name="palette" value="${esc(s.palette || 'blue')}">
       <div class="pals">${Object.entries(PALETTES).map(([k, p]) => `<button type="button" class="pal" data-pal="${k}" aria-pressed="${k === (s.palette || 'blue')}"><i>${p.slice(1).map((c) => `<b style="background:${c}"></b>`).join('')}</i>${p[0]}</button>`).join('')}</div>
       <p class="hint">버튼, 제목 줄, 바닥글, 기도했어요 버튼 등 앱 전체의 색이 한 번에 바뀝니다.</p></fieldset>
     <fieldset><legend>첫 화면 사진</legend>
       <label>사진 올리기 (가로로 넓은 사진이 좋습니다)<input type="file" name="heroFile" accept="image/jpeg,image/png,image/webp"></label>
       ${s.heroImage ? '<label class="chk"><input type="checkbox" name="heroClear" value="1"> 올려 둔 사진 지우기</label>' : ''}
       <label>사진 위 어둡게 (글씨가 잘 보이도록)<select name="heroDim">${opts(DIMS, s.heroDim || 'mid')}</select></label>
       <p class="hint">사진이 없으면 아래 색이 바탕이 됩니다. 사진은 올릴 때 자동으로 줄여서 저장합니다.</p></fieldset>
     <fieldset><legend>첫 화면 색</legend><div class="swatches">${Object.entries(COLORS).map(([c, n]) => `<button type="button" data-color="${c}" style="background:${c}" title="${n}" aria-label="${n}"></button>`).join('')}</div>
       <label>직접 고르기 <input type="color" name="heroColor" value="${esc(s.heroColor || PALETTES[s.palette || 'blue'][1])}"></label>
       <label class="chk"><input type="checkbox" name="heroAuto" value="1" ${s.heroColor ? '' : 'checked'}> 앱 전체 색 조합에 맞추기</label></fieldset>
     <fieldset><legend>글꼴</legend>
       <label>본문 글꼴<select name="font">${opts(FONTS, s.font || 'system')}</select></label>
       <label>제목 글꼴<select name="titleFont">${opts({ same: '본문과 같게', ...FONTS }, s.titleFont || 'same')}</select></label>
       <p class="hint">방문자가 &lsquo;화면 설정&rsquo;에서 직접 고른 글꼴이 있으면 그 글꼴이 먼저 보입니다.</p>
       <label>처음 글씨 크기<select name="textSize">${opts(SIZES, s.textSize || 'normal')}</select></label></fieldset>     <label>자동 모드 기준<select name="autoMode">${opts({ time: '시간', system: '방문자 기기 설정' }, s.autoMode)}</select></label>` +
    field('주간 시작 (시)', 'dayStart', 'number', s.dayStart, 'min="0" max="23"') +
    field('야간 시작 (시)', 'nightStart', 'number', s.nightStart, 'min="0" max="23"') +
    '<p class="hint">최고 관리자 비밀번호는 Apps Script 코드 맨 위(ADMIN_PASSWORD)에서 바꿉니다.</p>',
    '저장',
    async (f) => {
      const file = f.get('heroFile'); const clearImg = f.get('heroClear');
      f.delete('heroFile'); f.delete('heroClear');
      const body = Object.fromEntries(f);
      if (body.heroAuto) body.heroColor = '';
      delete body.heroAuto;
      if (body.brandAuto) body.brandColor = '';
      delete body.brandAuto;
      body.homeUrl = body.homeUrl.trim();
      if (body.homeUrl && !/^https?:\/\//i.test(body.homeUrl)) body.homeUrl = 'https://' + body.homeUrl;
      body.requireApproval = f.get('requireApproval') ? '1' : '';
      await api('settings', body);
      if (clearImg) await api('hero_image_clear', {});
      else if (file && file.size) {
        const fd = new FormData();
        fd.append('image', await shrinkImage(file), 'hero.jpg');
        await api('hero_image', fd);
      }
      await load();
      toast('설정을 저장했습니다.');
    });
  const form = $('#dlgForm');
  let pimg;
  const cur = () => { const o = Object.fromEntries(new FormData(form)); delete o.heroFile; if (o.heroAuto) o.heroColor = ''; if (o.brandAuto) o.brandColor = ''; return o; };
  const preview = () => applyLook(cur(), pimg);
  form.querySelectorAll('[name=heroDim],[name=heroColor]').forEach((el) => { el.oninput = preview; });
  form.querySelector('[name=heroFile]').onchange = (e) => { const f = e.target.files[0]; pimg = f ? URL.createObjectURL(f) : undefined; preview(); };
  const brandPreview = () => applyBrand(cur());
  form.querySelectorAll('[name=title],[name=brandSize],[name=brandColor],[name=brandAuto]').forEach((el) => { el.oninput = brandPreview; el.onchange = brandPreview; });
  form.querySelector('[name=brandColor]').addEventListener('input', () => { form.querySelector('[name=brandAuto]').checked = false; brandPreview(); });
  const fontPreview = () => applyFont(cur());
  form.querySelectorAll('[name=font],[name=titleFont]').forEach((el) => { el.oninput = fontPreview; });
  form.querySelectorAll('[data-color]').forEach((b) => { b.onclick = () => { form.querySelector('[name=heroColor]').value = b.dataset.color; form.querySelector('[name=heroAuto]').checked = false; preview(); }; });
  form.querySelector('[name=heroColor]').addEventListener('input', () => { form.querySelector('[name=heroAuto]').checked = false; });
  form.querySelector('[name=heroAuto]').onchange = preview;
  form.querySelectorAll('[data-pal]').forEach((b) => {
    b.onclick = () => {
      form.querySelector('[name=palette]').value = b.dataset.pal;
      form.querySelectorAll('[data-pal]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      applyPalette(b.dataset.pal);
    };
  });
  form.querySelectorAll('[name=homeLabel],[name=homeStyle]').forEach((el) => { el.oninput = () => applyHomeButton(Object.fromEntries(new FormData(form))); });
  $('#dlg').addEventListener('close', () => { applyLook(data.settings); applyHomeButton(data.settings); applyFont(); applyBrand(data.settings); applyPalette(data.settings.palette); }, { once: true });
}
function passwordDialog() {
  dialog('비밀번호 바꾸기',
    field('현재 비밀번호', 'current', 'password', '', 'required') +
    field('새 비밀번호 (8자 이상)', 'password', 'password', '', 'required minlength="8"'),
    '바꾸기',
    async (f) => {
      const res = await api('password', Object.fromEntries(f));
      store.set('tok', res.token); data.csrf = res.token;
      toast('비밀번호를 바꿨습니다.');
    });
}
function managersDialog() {
  const rows = data.managers.map((m) =>
    `<li><b>${esc(m.name)}</b><button type="button" class="btn" data-reset="${esc(m.id)}">비밀번호 다시 정하기</button><button type="button" class="btn danger" data-remove="${esc(m.id)}">삭제</button></li>`).join('');
  dialog('기도팀 추가',
    '<p class="hint">기도팀은 기도제목 승인·숨기기·삭제, 응원 글 정리, 공동 기도제목 올리기를 할 수 있습니다. 설정과 기도팀 추가는 최고 관리자만 합니다.</p>' +
    (rows ? `<ul class="people">${rows}</ul>` : '') +
    field('새 기도팀원 이름', 'name', 'text', '', 'required maxlength="20" autocomplete="off"') +
    field('비밀번호 (8자 이상)', 'password', 'password', '', 'required minlength="8" autocomplete="new-password"'),
    '추가',
    async (f) => {
      await api('manager_save', { name: f.get('name'), password: f.get('password') });
      await load();
      managersDialog();
      toast('기도팀원을 추가했습니다.');
      return false;
    });
  $('#dlgForm').querySelectorAll('[data-remove]').forEach((b) => {
    b.onclick = async () => {
      const m = data.managers.find((x) => x.id === b.dataset.remove);
      if (!confirm(`"${m.name}" 기도팀원을 삭제합니다.`)) return;
      try { await api('manager_delete', { id: m.id }); await load(); managersDialog(); toast('삭제했습니다.'); } catch (err) { $('#dlgErr').textContent = err.message; }
    };
  });
  $('#dlgForm').querySelectorAll('[data-reset]').forEach((b) => {
    b.onclick = () => {
      const m = data.managers.find((x) => x.id === b.dataset.reset);
      dialog(`${esc(m.name)} 비밀번호 다시 정하기`,
        field('새 비밀번호 (8자 이상)', 'password', 'password', '', 'required minlength="8" autocomplete="new-password"'),
        '저장',
        async (f) => { await api('manager_save', { id: m.id, password: f.get('password') }); toast('비밀번호를 바꿨습니다.'); });
    };
  });
}

/* 주보·단체방에 붙여 넣을 글 */
function bulletinDialog() {
  const s = data.settings;
  const d = new Date();
  const open = data.requests.filter(isOpen).sort(byNewest);
  const line = (r) => `- (${data.cats[r.cat] || '기타'}) ${r.text.replace(/\s*\n\s*/g, ' ')}${r.official ? '' : ` — ${r.anon || !r.name ? '익명' : r.name}`}`;
  const official = open.filter((r) => r.official);
  const members = open.filter((r) => !r.official);
  const txt = [`[${s.churchName} ${s.title}] ${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`,
    s.verse ? `\n"${s.verse}" ${s.verseRef ? `(${s.verseRef})` : ''}` : '',
    official.length ? '\n■ 교회 공동 기도제목' + (official[0].week ? ` (${official[0].week})` : '') + '\n' + official.map((r) => `- ${r.text.replace(/\s*\n\s*/g, ' ')}`).join('\n') : '',
    members.length ? '\n■ 성도 기도제목\n' + members.map(line).join('\n') : '',
  ].filter(Boolean).join('\n');
  dialog('주보용 목록', `<p class="hint">공개된 &lsquo;기도 중&rsquo; 제목만 담았습니다. 기도팀 전용과 익명 이름은 들어가지 않습니다. 필요한 부분만 고쳐 쓰세요.</p><textarea class="paste" name="paste">${esc(txt)}</textarea>`, '복사', async (f) => {
    const t = $('#dlgForm [name=paste]');
    try { await navigator.clipboard.writeText(t.value); toast('복사했습니다.'); } catch { t.select(); document.execCommand('copy'); toast('복사했습니다.'); }
  });
}

$('#adminbar').addEventListener('click', async (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (act === 'official') submitDialog(true);
  if (act === 'pending') { tab = 'pending'; cat = ''; shown = PAGE; if (viewOf() === 'personal') render(); else location.hash = 'personal'; }
  if (act === 'bulletin') bulletinDialog();
  if (act === 'settings') settingsDialog();
  if (act === 'managers') managersDialog();
  if (act === 'my-password') passwordDialog();
  if (act === 'logout') {
    try { store.set('tok', ''); data.csrf = null; await load(); toast('로그아웃했습니다.'); } catch (err) { toast(err.message); }
  }
});

/* ---------- 시작: 지난번 내용을 먼저 보여 주고(있으면), 뒤에서 새로 받아 옵니다 ---------- */
try {
  const cached = JSON.parse(localStorage.getItem('cpray_cache') || 'null');
  if (cached && cached.settings && cached.settings.churchName && !cached.admin) { data = cached; applyTheme(); render(); finishSplash(); }
} catch { /* 저장된 내용이 깨졌으면 무시 */ }
/* 공유받은 링크(?r=)로 오면 그 기도제목으로 */
load().then(() => {
  const id = new URLSearchParams(location.search).get('r');
  const r = id && find(id);
  if (!r) return;
  tab = isOfficial(r) || inTab(r, 'open') ? 'open' : inTab(r, 'thanks') ? 'thanks' : r.mine ? 'mine' : 'open';
  cat = ''; shown = 9999; offShown = 9999;
  location.hash = r.official ? 'official' : 'personal';
  render();
  const el = document.getElementById('r-' + r.id);
  if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); }
}).catch((err) => {
  $('#home').insertAdjacentHTML('afterbegin', `<div class="empty-msg">${esc(err.message)}</div>`);
  showView();
}).finally(finishSplash);

/* 머리글: 스크롤하면 얇은 그림자 */
addEventListener('scroll', () => document.querySelector('.bar').classList.toggle('scrolled', scrollY > 4), { passive: true });
