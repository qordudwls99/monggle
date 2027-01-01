// 읽기 저장소: 스케줄은 달 단위로 모아 두고(ensure → day 는 바로 읽기), 나머지는 부를 때마다 새로 읽어요.
// 뷰·열·조건은 운영 staff.html 그대로 (.ui-design/v2-plan/staff-inventory.md §1.2). 쓰기 뒤에는 invalidate….
{
  const A = window.App;
  const coll = new Intl.Collator('ko');
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ymOf = ds => String(ds).slice(0, 7);
  const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(y, m, 0).getDate())}`; };
  const monthsIn = (from, to) => {
    const out = [], last = ymOf(to);
    let [y, m] = ymOf(from).split('-').map(Number);
    for (let i = 0; i < 240; i++) {
      const ym = `${y}-${pad(m)}`; out.push(ym);
      if (ym >= last) break;
      if (++m > 12) { m = 1; y++; }
    }
    return out;
  };
  const canEdit = wp => A.canEdit(wp);
  // 게스트 먼저, 그다음 이름 (가나다)
  const byGuestFirst = (a, b) => ((b.guest ? 1 : 0) - (a.guest ? 1 : 0)) || coll.compare(a.name || '', b.name || '') || (Number(a.staffId) || 0) - (Number(b.staffId) || 0);
  let lastFail = 0;
  const failToast = () => { const t = Date.now(); if (t - lastFail < 3000) return; lastFail = t; A.toast('불러오지 못했어요. 당겨서 새로고침해 주세요', true); };

  // ── 같은 이름 (supabase-v2-same-name.sql) ──
  // 볼 수 있는 사람 가운데 이름이 같은 사람만 와요: 번호 → {hint 매장이나 가입일, since 가입일, avatar}. 없으면 빈 채라 화면이 예전 그대로예요
  // 읽어 온 이름을 여기서 「하나(마츠리)」로 바꿔 둬서, 이름을 쓰는 모든 자리와 글이 저절로 구분돼요. 매장 칸 안에서만 cell(이름 그대로)과 mark(한 칸에 둘일 때 가입일)를 써요
  let twins = new Map(), labels = new Map(), twinP = null, twinKey = null;
  function loadTwins() {
    const s = A.session, key = s ? s.pin : '';
    if (twinP && twinKey === key) return twinP;
    twinKey = key; const p = twinP = (async () => {
      const r = s && String(s.pin || '').startsWith('tk_') ? await A.supa.rpc('same_names').then(x => x, e => ({ error: e })) : {};
      if (twinP !== p) return;
      twins = new Map((!r.error && r.data || []).map(x => [Number(x.id), { hint: x.hint, since: x.since, avatar: x.avatar_url || null }])); labels = new Map();
    })();
    return p;
  }
  const nameOf = (id, name) => {
    const t = id == null ? null : twins.get(Number(id)); if (!t || !name) return name;
    const l = `${name}(${t.hint})`; labels.set(l, { ...t, name }); return l;
  };
  // ── 프로필 사진 (supabase-v2-photos.sql) ── 내가 볼 수 있는 팀 사람의 번호 → 주소. 직원 목록 함수는 사진을 주지 않아서 따로 읽어요
  // 메이트유에서 사진을 바꾸면 10분 안에 DB 가 바뀌어요. 열어 둔 화면은 돌아왔을 때 다시 읽고, 이미 그려 둔 자리까지 새 주소로 바꿔요. 함수가 없는 DB 면 근무표에 딸려 오는 사진만
  let photos = new Map(), photoP = null, photoKey = null, photoAt = 0;
  function loadPhotos({ fresh = false } = {}) {
    const s = A.session, key = s ? s.pin : ''; if (photoP && photoKey === key && !fresh) return photoP;
    if (photoKey !== key) photos = new Map(); photoKey = key; photoAt = Date.now();
    const p = photoP = (async () => {
      const r = s && String(s.pin || '').startsWith('tk_') ? await A.supa.rpc('staff_photos').then(x => x, e => ({ error: e })) : {};
      if (photoP !== p) return; if (r.error || !Array.isArray(r.data)) { photoAt = 0; return; }
      // 있다가 빠진 사람은 사진이 없어진 것(null). 답에 본인이 없으면 (팀 없는 종합 관리자, 팀을 기다리는 사람) 본인 것은 건드리지 않아요
      const was = photos, my = Number(s.id), next = new Map(r.data.map(x => [Number(x.id), x.avatar_url])), mine = next.has(my);
      was.forEach((u, id) => { if (!next.has(id)) next.set(id, id === my ? u : null); }); photos = next;
      if (was.size) next.forEach((u, id) => { if ((was.get(id) || null) !== u) MoePhoto.put(id, u); });
      if (mine && A.session === s && next.get(my) !== (s.avatar || null)) A.auth.update({ avatar: next.get(my) });
    })();
    return p;
  }
  const loadPeople = () => Promise.all([loadTwins(), loadPhotos()]);             // 이름을 그리기 전에 읽어 둘 것
  // 모르는 사람은 undefined, 사진이 없어진 사람은 null
  const photoOf = id => photos.get(Number(id));
  // 본인이 방금 바꾸거나 지운 사진: 바로 바꿔 놓고 다시 읽어요 (A.auth.update 가 불러요)
  function myPhoto(url) {
    const id = A.session && Number(A.session.id); url = url || null; if (!id || (photos.has(id) && photos.get(id) === url)) return;
    photos.set(id, url); MoePhoto.put(id, url); if (photoP) loadPhotos({ fresh: true });
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && A.session && photoP && Date.now() - photoAt > 600000) loadPhotos({ fresh: true }); });

  const named = x => { x.cell = x.name; x.name = nameOf(x.staffId, x.name); return x; };

  // ── 모양 맞추기 ──
  // Shift: empty = 직원도 게스트도 없는 줄 (빈 자리 / 부족). status 'seeking_sub' = 대타 구하는 중
  // gname = 명단에 없는 이름으로 넣은 줄. guest = 손님 페이지에 '게스트'로 보이는지 (표시를 끄면 gname 이어도 false)
  // showGuest: DB 에 show_guest 칸이 있을 때만 true/false, 없으면 null (supabase-v2-guest-label.sql 적용 전)
  const showGuestOf = r => { if (!('show_guest' in r)) return null; A.guestLabel = true; return r.show_guest !== false; };
  // start_time 칸이 있을 때만 A.shiftTime (supabase-v2-shift-time.sql 적용 전엔 근무 시간 바꾸기를 숨겨요)
  const shiftTimeOf = r => { if ('start_time' in r) A.shiftTime = true; return r; };
  const toShift = r => {
    const guestName = r.guest_name || null;
    const empty = r.staff_id == null && !guestName;
    return named({
      gname: !empty && r.staff_id == null, showGuest: showGuestOf(r),
      id: r.id, date: r.work_date, wp: r.workplace,
      name: empty ? '' : (r.display_name || r.staff_name || guestName || ''),
      staffId: r.staff_id ?? null,
      guest: !empty && (r.is_guest != null ? !!r.is_guest : r.staff_id == null),
      insta: r.staff_instagram || null, avatar: r.staff_avatar || null,
      start: r.start_time || '', end: r.end_time || '', memo: r.memo || '',
      status: r.status || 'confirmed', empty,
    });
  };
  // Night: short = 이름 '부족' + 직원 없음 (자리 표시)
  const toNight = r => {
    const short = r.member_name === '부족' && r.staff_id == null;
    return named({
      gname: !short && r.staff_id == null, showGuest: showGuestOf(r),
      id: r.id, date: r.work_date, wp: r.workplace, name: r.member_name || '',
      staffId: r.staff_id ?? null, guest: !short && (r.is_guest != null ? !!r.is_guest : r.staff_id == null),
      insta: r.instagram || null, avatar: r.avatar || null, short,
      start: shiftTimeOf(r).start_time || '', end: r.end_time || '',
    });
  };
  const toSwap = r => ({
    id: r.id, shiftId: r.shift_id, status: r.status, reason: r.reason || '', createdAt: r.created_at,
    requesterId: r.requester_id, requesterName: nameOf(r.requester_id, r.requester_name || ''),
    takerId: r.taker_id ?? null, takerName: nameOf(r.taker_id, r.taker_name || ''),
    date: r.work_date, wp: r.workplace, start: r.start_time || '', end: r.end_time || '',
  });

  // ── 상태(공개·제출) ──
  let statusMap = new Map(), statusP = null;
  // 달의 공개 · 제출은 팀마다 (team_month_view). 팀이 없는 DB 는 예전처럼 하나 (schedule_status_view, 팀 0)
  const mk = (team, ym) => `${team || 0}|${ym}`;
  // ── 제출 단위 (supabase-v2-periods.sql) ── 팀마다 한 달이거나 N주. 열쇠 하나로 다뤄요: '2027-02' 는 그 달, '2027-01-15' 는 그날 시작하는 기간
  // 규칙이 없는 팀은 목록이 비어서 모든 셈이 달 그대로예요. 없는 DB 여도 같아요
  let periods = new Map(), unitLive = false;                                    // 팀 → [{starts, ends, opens, due, published, submit_open, sent}] 첫날 순
  const plus = (ds, n) => { const d = A.parse(ds); d.setDate(d.getDate() + n); return ymd(d); };
  const isP = k => String(k).length === 10, listOf = (team = A.teamId()) => periods.get(team) || [], periodOf = (k, team) => listOf(team).find(p => p.starts === k) || null;
  const periodAt = (ds, team) => listOf(team).find(p => p.starts <= ds && ds <= p.ends) || null;
  const range = (a, b) => { const out = []; for (let d = a; d <= b; d = plus(d, 1)) out.push(d); return out; };
  // 달이면 기간이 아닌 날만 (첫 기간이 달의 가운데에서 시작하면 그 앞쪽이 남아요)
  const unitDays = (k, team) => { if (isP(k)) { const p = periodOf(k, team); return range(k, p ? p.ends : plus(k, 13)); } const all = range(k + '-01', monthEnd(k)); return listOf(team).length ? all.filter(d => !periodAt(d, team)) : all; };
  const sl = ds => `${+ds.slice(5, 7)}/${+ds.slice(8)}`, md = ds => `${+ds.slice(5, 7)}월 ${+ds.slice(8)}일`, whole = (k, team) => !isP(k) && unitDays(k, team).length === +monthEnd(k).slice(8);
  const spanName = (a, b, long) => long ? `${md(a)} ~ ${b.slice(0, 7) === a.slice(0, 7) ? `${+b.slice(8)}일` : md(b)}` : `${sl(a)}~${sl(b)}`;
  const unitName = (k, team, long) => { if (whole(k, team)) return `${+k.slice(5)}월`; const d = unitDays(k, team); return d.length ? spanName(d[0], d[d.length - 1], long) : `${+k.slice(5)}월`; };
  const unitOf = (ds, team) => { const p = periodAt(ds, team); if (p) return p.starts; const l = listOf(team), z = l[l.length - 1]; return z && ds > z.ends && z.ends > plus(A.today(), 69) ? null : ymOf(ds); };   // 14주 뒤까지만 받아 와요. 그 뒤는 아직 몰라요
  const unitShift = (k, n, team) => { const d = unitDays(k, team), to = unitOf(n > 0 ? plus(d.length ? d[d.length - 1] : monthEnd(k), 1) : plus(d.length ? d[0] : k + '-01', -1), team); return to || k; };
  // 다음에 준비할 것: 달은 다음 달, 기간은 다음 기간. 첫 기간 앞에 남은 며칠은 아무도 받지 않는 날이라 건너뛰어요
  const unitNext = team => { if (!listOf(team).length) return A.ymShift(ymOf(A.today()), 1); let k = unitShift(unitOf(A.today(), team) || ymOf(A.today()), 1, team); if (!isP(k) && !whole(k, team)) k = unitShift(k, 1, team); return k; };
  const ymsOf = k => isP(k) ? monthsIn(k, unitDays(k).pop()) : [k];
  // 시작했는데 아직 공개하지 않은 기간
  const unitLate = team => { const p = periodAt(A.today(), team); return p && !p.published ? p : null; };
  A.unit = { isP, list: listOf, at: periodAt, of: periodOf, days: unitDays, name: unitName, span: spanName, shift: unitShift, next: unitNext, late: unitLate, yms: ymsOf, md, plus, live: () => unitLive };
  // 답과 야간 문항은 달로 읽어 와요. 그 단위의 것만
  const inUnit = (k, nq, team) => { const ds = new Set(unitDays(k, team)), ids = new Set(nq.filter(n => ds.has(n.date || n.work_date)).map(n => 'n:' + n.id)); return q => q[0] === 'd' ? ds.has(q.slice(2)) : ids.has(q); };
  function loadStatus({ cached = false } = {}) {
    if (cached && statusP) return statusP;
    const p = statusP = (async () => {
      await loadStores();
      const { data, error } = await A.supa.from(A.teamsLive ? 'team_month_view' : 'schedule_status_view').select('*');
      if (error) { if (statusP === p) statusP = null; failToast(); return false; }
      const pv = A.teamsLive ? await A.supa.from('submit_period_view').select('*').then(x => x, e => ({ error: e })) : { data: [] }, gone = pv.error && /42P01|PGRST205/.test(String(pv.error.code || ''));
      if (pv.error && !gone) { if (statusP === p) statusP = null; failToast(); return false; }   // 잠깐 못 읽은 것을 한 달 팀으로 보지 않게
      const pm = new Map(); (pv.data || []).slice().sort((a, b) => a.starts.localeCompare(b.starts)).forEach(r => pm.set(r.team_id, [...(pm.get(r.team_id) || []), { ...r, sent: r.my_sent_at }]));
      pm.forEach((l, t) => l.forEach(r => { if (r.published && !(periodOf(r.starts, t) || {}).published) { months.delete(ymOf(r.starts)); months.delete(ymOf(r.ends)); } }));   // 공개되기 전에 읽어 둔 달
      periods = pm; unitLive = A.teamsLive && !gone;
      const next = new Map((data || []).map(r => [mk(r.team_id, r.ym), { published: r.published !== false, submit_open: !!r.submit_open }]));
      // 공개 전에 읽어 둔 달은 비어 있을 수 있어요 (서버가 관리자에게만 줘요). 그 사이 공개됐으면 다시 읽어요
      statusMap.forEach((v, k) => { if (!v.published && (next.get(k) || { published: true }).published) months.delete(k.split('|')[1]); });
      statusMap = next;
      return true;
    })();
    return p;
  }
  // 줄이 없는 달 = 팀 기본값 (본점팀은 공개, 새 팀은 공개 전) + 제출 닫힘. team 을 안 주면 지금 보는 팀
  const status = (ym, team = A.teamId()) => { if (isP(ym)) { const p = periodOf(ym, team) || {}; return { published: !!p.published, submit_open: !!p.submit_open, until: p.due || null }; } return { ...(statusMap.get(mk(team, ym)) || { published: A.monthDefault(team), submit_open: false }) }; };
  // wp 를 주면 그 매장의 팀으로 (내 근무 · 대타처럼 두 팀이 섞이는 곳)
  const isDraft = (ds, wp) => { const t = typeof wp === 'string' ? A.teamOf(wp) : A.teamId(), p = periodAt(ds, t); return (p ? p.published : status(ymOf(ds), t).published) === false; };
  const openMonths = () => [...statusMap].filter(([k, v]) => v.submit_open && k.startsWith(mk(A.teamId(), ''))).map(([k]) => k.split('|')[1]).sort();

  // ── 직원 목록 (관리자는 admin_staff_directory, 실패하면 공개 목록) ──
  // maxAge: 받은 지 이만큼(ms) 지났으면 다시 받아요. 메이트유로 새로 가입한 직원이 열어 둔 화면에도 뜨게 (2026-11-19)
  // staff() 는 지금 보는 팀 사람만 (고르기 · 관리 목록). everyone() 은 내가 볼 수 있는 모두. 퇴사한 사람은 gone() 에만
  let staff = [], dirP = null, dirAt = 0;
  const inTeam = s => !A.teamsLive || !Array.isArray(s.teams) || s.teams.some(t => t.id === A.teamId());
  const roleIn = (s, team = A.teamId()) => { const t = (s.teams || []).find(x => x.id === team); return t ? t.role : null; };
  // 근무를 내야 하는지 (팀마다). submits 는 정한 값, rest 는 쉬는 중, block 은 로그인 막힘: 서버가 셈해서 줘요 (supabase-v2-submits.sql). 없는 DB 면 모두 내야 하는 사람
  const teamIn = (s, team) => (s.teams || []).find(x => x.id === (team || A.teamId())) || {};
  const submits = (s, team) => teamIn(s, team).submits !== false, resting = (s, team) => submits(s, team) && teamIn(s, team).rest === true;
  const quiet = (s, team) => !submits(s, team) || resting(s, team);              // 고르기 목록에서 빼는 사람. 이름을 치면 나와요
  // 낼 사람(all) · 낸 사람(done) · 안 낸 사람(missing) · 쉬는 중(rest) · 로그인 막힘(block). 숫자와 이름이 나오는 곳은 모두 이것만 써요. 꺼졌거나 쉬는 중이어도 그 달에 냈으면 낼 사람이에요
  function asked(people, sent, team) {
    const has = p => sent.has(Number(p.id)), block = p => submits(p, team) && !!teamIn(p, team).block, all = people.filter(p => has(p) || !(quiet(p, team) || block(p)));
    return { all, done: all.filter(has), missing: all.filter(p => !has(p)), rest: people.filter(p => !has(p) && resting(p, team)), block: people.filter(p => !has(p) && block(p)) };
  }
  const hasSubmits = () => staff.some(s => (s.teams || []).some(t => typeof t.submits === 'boolean'));
  function directory({ fresh = false, maxAge = 0 } = {}) {
    if (fresh || (maxAge && dirAt && Date.now() - dirAt > maxAge)) dirP = twinP = null;
    if (dirP) return dirP;
    const p = dirP = (async () => {
      await loadStores();
      const s = A.session;
      // 가입일 · 마지막 로그인 · 파트너+ 해제는 따로 와요 (supabase-v2-staff-info.sql). 없는 DB 면 그 칸만 안 보여요
      let r = null, more = null;
      if (s && A.anyAdmin()) [r, more] = await Promise.all(['admin_staff_directory', 'admin_staff_info'].map(f => A.api.direct(f, { p_admin_id: s.id, p_pin: s.pin })));
      if (!r || r.error) r = await A.api.direct('staff_directory');
      if (r.error) { if (dirP === p) dirP = null; failToast(); return staff; }
      await loadPeople();
      const info = new Map((more && more.data || []).map(x => [x.id, x]));
      staff = (r.data || []).map(x => ({ ...info.get(x.id), ...x, raw: x.name, name: nameOf(x.id, x.name) }))   // raw: 구분 글이 안 붙은 이름 (견주기 · 바꾸기)
        .sort((a, b) => ((b.is_admin ? 1 : 0) - (a.is_admin ? 1 : 0)) || coll.compare(a.name || '', b.name || '') || a.id - b.id);
      // 팀이 하나도 없고 기다리는 중도 아니면 퇴사한 사람 (supabase-v2-leave.sql 의 _left 와 같아요). 종합 관리자에게만 와요
      const off = A.teamsLive ? staff.filter(x => Array.isArray(x.teams) && !x.teams.length && !x.is_admin) : [];
      if (off.length) { const w = await A.api.direct('admin_waiting', { p_admin_id: s.id, p_pin: s.pin }); if (!w.error) { const ids = new Set((w.data || []).map(x => x.id)); off.forEach(x => { x.left = !ids.has(x.id); }); } }
      dirAt = Date.now();
      return staff;
    })();
    return p;
  }

  // 관리자가 열어 둔 화면으로 돌아왔을 때 1분이 지났으면 직원 목록을 다시 받아요
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && A.session && A.anyAdmin() && dirAt && Date.now() - dirAt > 60000) directory({ fresh: true });
  });

  // ── 팀과 매장 (team_view, store_view) ── 내 팀 것만 와요. 로그인한 사람이 바뀌면 다시 읽어요
  let storesP = null, storesKey = null;
  function loadStores() {
    const s = A.session, key = s ? s.pin : '';
    if (storesP && storesKey === key) return storesP;
    storesKey = key;
    const p = storesP = (async () => {
      let r, t, wk, gs = []; try { [r, t, wk, gs] = await Promise.all([A.supa.from('store_view').select('*').order('sort'), A.supa.from('team_view').select('*').order('id'), A.supa.from('week_store_view').select('*'), s ? guestRead('store_view', 'select=*&order=sort').catch(() => []) : []]); } catch (e) { r = { error: e }; }
      const missing = x => !!(x && x.error) && /42P01|PGRST205/.test(String(x.error.code || ''));
      if (storesP !== p) return storesP;
      A.weekStores = new Set((wk && Array.isArray(wk.data) ? wk.data : []).map(x => x.workplace));   // 요일표를 쓰는 매장
      if (!r.error && t && !t.error) { A.setTeams(t.data || []); A.setStores(r.data || [], true, gs); return true; }   // 팀이 없는 사람은 둘 다 비어요
      if (r.error ? !missing(r) : !missing(t)) { storesP = null; return false; }   // 잠깐 못 읽은 것이면 지금 팀과 매장을 그대로 두고 다음에 다시 읽어요
      A.setTeams(null);
      if (r.error || !(r.data || []).length) {
        A.setStores(null);                                                      // 뷰가 아직 없는 DB 면 원래 세 매장
        return false;
      }
      A.setStores(r.data, true);
      return true;
    })();
    return p;
  }

  // ── 다른 팀 매장 (보기만) ── 토큰 없이, 본점 주소의 손님으로 읽어요. 그래서 공개한 달만, 「본점 주소에도 보이기」가 켜진 팀만 와요.
  // 손님 화면이 쓰는 칸만 받고, 빈 자리와 「부족」 줄은 받지 않아요. 근무 번호를 안 받으니 이 줄로는 아무것도 부를 수 없어요
  async function guestRead(view, query) {
    const k = A.CONFIG.SUPABASE_ANON_KEY, r = await fetch(`${A.CONFIG.SUPABASE_URL}/rest/v1/${view}?${query}`, { headers: { apikey: k, authorization: `Bearer ${k}` } });
    if (!r.ok) throw new Error(`${view} ${r.status}`);
    return r.json();
  }
  const lookMonths = new Map();   // '팀|ym' -> {p, data}
  async function loadLook(ym, wps) {
    const range = (v, cols, more = '') => guestRead(v, `select=${cols}&work_date=gte.${ym}-01&work_date=lte.${monthEnd(ym)}&workplace=in.(${encodeURIComponent(wps.map(w => `"${w}"`).join(','))})${more}`);
    const [sh, cl, rs, ni, ev, nm, tm, pd] = await Promise.all([
      range('shift_view', 'work_date,workplace,staff_id,display_name,guest_name,is_guest,staff_instagram,staff_avatar', '&or=(staff_id.not.is.null,guest_name.not.is.null)'),
      range('closure_view', 'work_date,workplace'), range('rest_day_view', 'work_date,workplace'), range('night_view', 'work_date,workplace,hours'), range('day_event_view', 'work_date,workplace,event'),
      range('night_member_view', 'work_date,workplace,staff_id,member_name,is_guest,instagram,avatar', `&or=(staff_id.not.is.null,member_name.neq.${encodeURIComponent('부족')})`),
      guestRead('team_month_view', `select=team_id,published&ym=eq.${ym}`), guestRead('submit_period_view', `select=team_id,starts,ends,published&starts=lte.${monthEnd(ym)}&ends=gte.${ym}-01`).catch(() => []),
    ]);
    const key = r => r.work_date + '|' + r.workplace, group = l => { const m = new Map(); l.forEach(([k, v]) => m.set(k, [...(m.get(k) || []), v])); return m; };
    const who = (r, name, insta, avatar) => [key(r), { id: null, date: r.work_date, wp: r.workplace, name: name || '', staffId: r.staff_id ?? null, guest: !!r.is_guest, insta: insta || null, avatar: avatar || null, start: '', end: '', status: 'confirmed' }];
    return { shifts: group(sh.map(r => who(r, r.display_name, r.staff_instagram, r.staff_avatar))), members: group(nm.map(r => who(r, r.member_name, r.instagram, r.avatar))),
      closed: new Set([...cl, ...rs].map(key)), nights: new Map(ni.map(r => [key(r), r.hours])), events: new Map(ev.map(r => [key(r), r.event])), drafts: new Set(tm.filter(r => r.published === false).map(r => r.team_id)), pd };
  }
  // 못 읽어도 내 팀 화면은 그대로 나와요. 읽은 매장만 look() 이 돌려줘요
  async function ensureLook(from, to = from) {
    const wps = A.lookStores(); if (!wps.length) return;
    await Promise.all(monthsIn(from, to).map(ym => {
      const k = `${A.teamId()}|${ym}`; let e = lookMonths.get(k);
      if (!e) { e = { data: null }; lookMonths.set(k, e); e.p = loadLook(ym, wps).then(d => { e.data = d; }, err => { console.warn('store: other team failed', ym, err && err.message); if (lookMonths.get(k) === e) lookMonths.delete(k); }); }
      return e.p;
    }));
  }
  function look(ds, wp) {
    const d = (lookMonths.get(`${A.teamId()}|${ymOf(ds)}`) || {}).data, key = ds + '|' + wp; if (!d) return null;
    const base = { ds, wp, look: true, closed: false, event: null, shifts: [], slots: [], night: null, draft: (p => p ? !p.published : d.drafts.has(A.teamOf(wp)))(d.pd.find(r => r.team_id === A.teamOf(wp) && r.starts <= ds && ds <= r.ends)), short: false };
    if (base.draft) return base;
    if (d.closed.has(key)) return { ...base, closed: true };
    return { ...base, event: d.events.get(key) || null, shifts: (d.shifts.get(key) || []).slice().sort(byGuestFirst), night: d.nights.has(key) ? { hours: d.nights.get(key), members: (d.members.get(key) || []).slice().sort(byGuestFirst) } : null };
  }

  // ── 달 단위 스케줄 ──
  const months = new Map();   // ym -> {p, data}
  const NIGHT_HOURS = '주간 16:00~23:00 · 야간 23:00~익일 05:00';   // 운영 기본값 (11-views.js DEFAULT_HOURS 와 같아요)
  async function restRows(from, to) {
    let r; try { r = await A.supa.from('rest_day_view').select('*').gte('work_date', from).lte('work_date', to); } catch (e) { r = { error: e }; }
    return r.error ? [] : r.data || [];
  }
  // 그 달의 쉬는 요일: 'YYYY-MM-DD|매장' (희망 제출 · 야간 일정처럼 공개 전 달을 다루는 화면용)
  const restDays = async ym => new Set((await restRows(isP(ym) ? ym : `${ym}-01`, isP(ym) ? unitDays(ym).pop() : monthEnd(ym))).map(r => r.work_date + '|' + r.workplace));
  // 셈한 빈자리: DB 에는 없는 줄이에요. 직원이 신청하면 그때 생겨요 (apply_open_slot)
  const openSlot = (ds, wp, i) => ({ id: `v|${ds}|${wp}|${i}`, date: ds, wp, name: '', staffId: null, empty: true, virtual: true, guest: false, start: '', end: '', status: 'confirmed', applicants: [] });
  const openNight = (ds, wp, i) => ({ id: `vn|${ds}|${wp}|${i}`, date: ds, wp, name: '부족', staffId: null, short: true, virtual: true, guest: false });
  const fill = (n, f) => Array.from({ length: Math.max(0, n) }, (_, i) => f(i));
  async function loadMonth(ym) {
    await loadPeople();
    const from = `${ym}-01`, to = monthEnd(ym);
    const range = v => A.supa.from(v).select('*').gte('work_date', from).lte('work_date', to);
    const res = await Promise.all([
      range('shift_view').order('work_date').order('workplace').order('start_time'),
      range('closure_view'), range('night_view'), range('day_event_view'),
      range('night_member_view'), range('application_view'),
    ]);
    const bad = res.find(r => r.error);
    if (bad) throw bad.error;
    const [sh, cl, ni, ev, nm, ap] = res.map(r => r.data || []);
    const d = { shifts: new Map(), closed: new Set(), nights: new Map(), nightAuto: new Set(), events: new Map(), members: new Map(), apps: new Map(), shorts: new Set(), rest: new Set(), plans: new Map() };
    // 부족 상태 (supabase-v2-day-short.sql): 로그인한 직원만 읽어요. 함수가 아직 없으면 A.dayShort 가 꺼진 채라 버튼도 숨겨요
    const s = A.session;
    if (s && String(s.pin || '').startsWith('tk_')) {
      let r; try { r = await A.supa.rpc('staff_day_shorts', { p_staff_id: s.id, p_pin: s.pin, p_from: from, p_to: to }); } catch (e) { r = { error: e }; }
      if (!r.error) { A.dayShort = true; (r.data || []).forEach(x => d.shorts.add(x.work_date + '|' + x.workplace)); }
    }
    // 쉬는 요일과 요일별 기본 인원 (supabase-v2-store-week.sql). 없는 DB 면 빈 채로 둬요
    const [rs, pl] = await Promise.all([restRows(from, to), s && String(s.pin || '').startsWith('tk_') ? A.supa.rpc('staff_day_plan', { p_staff_id: s.id, p_pin: s.pin, p_from: from, p_to: to }).then(r => r, () => ({})) : {}]);
    rs.forEach(r => d.rest.add(r.work_date + '|' + r.workplace));
    (!pl.error && Array.isArray(pl.data) ? pl.data : []).forEach(r => d.plans.set(r.work_date + '|' + r.workplace, r));
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    const key = r => r.work_date + '|' + r.workplace;
    sh.forEach(r => push(d.shifts, key(r), toShift(r)));
    cl.forEach(r => d.closed.add(key(r)));
    ni.forEach(r => d.nights.set(key(r), r.hours));
    // 야간 문항이 있는 날은 아직 안 열었어도 기본 시간으로 야간이 있는 날로 봐요 (2026-11-30 사장님: 데이터대로 보여 주기).
    // auto 표시가 있는 야간은 DB 에는 아직 없어서, 멤버를 넣을 때 A.night.ensureOn 이 실제로 열어요. 손님 페이지는 열린 뒤에 보여요
    let nq; try { nq = await range('submission_night_view'); } catch (e) { nq = { error: e }; }
    if (!nq.error) (nq.data || []).forEach(r => { if (r.work_date && r.workplace && !d.nights.has(key(r))) { d.nights.set(key(r), NIGHT_HOURS); d.nightAuto.add(key(r)); } });
    ev.forEach(r => { if (r.event) d.events.set(key(r), r.event); });
    nm.forEach(r => push(d.members, key(r), toNight(r)));
    ap.forEach(r => push(d.apps, r.shift_id, { appId: r.id, staffId: r.applicant_id, name: nameOf(r.applicant_id, r.applicant_name || '') }));
    return d;
  }
  // from~to 의 달을 모두 읽어 둬요 (+ 공개 상태, 직원 목록). 다 되면 true, 하나라도 실패하면 false
  async function ensure(from, to = from) {
    if (from > to) [from, to] = [to, from];
    // 공개 상태를 먼저. 같이 읽으면 막 공개된 달을 loadStatus 가 지우면서 방금 읽던 것까지 버려요
    const okStatus = await loadStatus({ cached: true });
    const jobs = monthsIn(from, to).map(ym => {
      let e = months.get(ym);
      if (!e) {
        e = { p: null, data: null };
        months.set(ym, e);
        const mine = e;
        e.p = loadMonth(ym).then(
          d => { if (months.get(ym) === mine) mine.data = d; return true; },
          err => { console.warn('store: month load failed', ym, err && err.message); if (months.get(ym) === mine) months.delete(ym); failToast(); return false; });
      }
      return e.p;
    });
    jobs.push(directory());
    const r = await Promise.all(jobs);
    return okStatus !== false && r.every(x => x !== false);
  }
  // 첫 기간보다 앞이고 그 달의 앞쪽에 근무가 하나도 없으면 아직 열지 않은 팀이에요. 기본 인원만큼 빈자리로 세면 연 적 없는 날이 모두 빨갛게 떠요 (주 단위 팀만)
  function notYet(ds, wp, d) {
    const t = A.teamOf(wp), l = listOf(t); if (!l.length || ds >= l[0].starts) return false;
    d.began = d.began || {}; if (d.began[t] == null) { const mine = k => { const [x, w] = k.split('|'); return x < l[0].starts && A.teamOf(w) === t; }; d.began[t] = [...d.shifts].some(([k, v]) => mine(k) && v.some(s => !s.empty)) || [...d.members].some(([k, v]) => mine(k) && v.some(m => !m.short)); }
    return !d.began[t];
  }
  // 바로 읽기 (ensure 뒤). 관리자가 아니면 공개 전 달은 비워서 줘요 (draft:true 만 남김).
  function day(ds, wp) {
    const key = ds + '|' + wp, e = months.get(ymOf(ds)), d = e && e.data;
    const draft = isDraft(ds, wp);
    const blank = { ds, wp, closed: false, event: null, shifts: [], slots: [], night: null, draft, short: false };
    if (!d || (draft && !canEdit(wp))) return blank;
    if (d.closed.has(key)) return { ...blank, closed: true };
    if (d.rest.has(key)) return { ...blank, closed: true, rest: true };
    const plan = !notYet(ds, wp, d) && d.plans.get(key) || {}, dayNeed = plan.day_need ?? null, nightNeed = plan.night_need ?? null, live = ds >= A.today();
    const all = d.shifts.get(key) || [];
    const shifts = all.filter(s => !s.empty).sort(byGuestFirst);
    let slots = all.filter(s => s.empty).map(s => ({ ...s, applicants: (d.apps.get(s.id) || []).slice() }));
    // 기본 인원보다 모자란 만큼 빈자리. 손으로 올린 빈자리는 먼저 세고, 신청 때문에 생긴 줄(auto_ids)은 모자란 수 안에서만 세요
    if (dayNeed != null) {
      const made = new Set(plan.auto_ids || []), hand = slots.filter(s => !made.has(s.id)), people = new Set(shifts.map(s => s.staffId ?? 'g:' + s.name)).size, gap = live ? Math.max(0, dayNeed - people - hand.length) : 0;   // 한 사람이 두 줄이면 한 명
      const auto = slots.filter(s => made.has(s.id)).sort((a, b) => b.applicants.length - a.applicants.length).slice(0, gap);
      slots = [...hand, ...auto, ...fill(gap - auto.length, i => openSlot(ds, wp, i))];
    }
    // 야간 인원이 있는 날은 아직 안 열었어도 야간이 있는 날로 봐요 (야간 문항이 있는 날과 같아요)
    const byPlan = !d.nights.has(key) && live && nightNeed > 0, hours = byPlan ? NIGHT_HOURS : d.nights.get(key);
    const members = (d.members.get(key) || []).slice().sort((a, b) => ((a.short ? 1 : 0) - (b.short ? 1 : 0)) || byGuestFirst(a, b));
    const night = hours ? {
      hours, auto: byPlan || d.nightAuto.has(key),
      members: nightNeed != null && live ? [...members, ...fill(nightNeed - members.length, i => openNight(ds, wp, i))] : members,
    } : null;
    if (twins.size) { const l = [...shifts, ...members], n = {}; l.forEach(p => { if (twins.has(Number(p.staffId))) (n[p.cell] = n[p.cell] || new Set()).add(p.staffId); }); l.forEach(p => { p.mark = n[p.cell] && n[p.cell].size > 1 && twins.has(Number(p.staffId)) ? twins.get(Number(p.staffId)).since : ''; }); }
    return { ds, wp, closed: false, event: d.events.get(key) || null, shifts, slots, night, draft, short: d.shorts.has(key),
      dayNeed, nightNeed, dayBase: plan.day_base ?? null, nightBase: plan.night_base ?? null };
  }
  function invalidate(from, to = from) {
    if (from > to) [from, to] = [to, from];
    monthsIn(from, to).forEach(ym => months.delete(ym));
  }
  function invalidateAll() { months.clear(); lookMonths.clear(); statusP = null; dirP = null; twinP = null; storesP = null; }

  // ── 화면별 읽기 (캐시 없음) ──
  // 대타: {status:'open'|'completed'|…, requesterId, shiftId, since(ISO), limit}. open 은 근무일 순, 그 밖은 최근 글 순
  async function swaps({ status: st, requesterId, shiftId, since, limit } = {}) {
    let q = A.supa.from('swap_view').select('*');
    if (st) q = q.eq('status', st);
    if (requesterId != null) q = q.eq('requester_id', requesterId);
    if (shiftId != null) q = q.eq('shift_id', shiftId);
    if (since) q = q.gte('created_at', since);
    q = st === 'open' ? q.order('work_date').order('start_time') : q.order('created_at', { ascending: false });
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) { failToast(); return Object.assign([], { failed: true }); }
    return (data || []).map(toSwap);
  }
  // 댓글: {요청 id: [댓글…]} (오래된 순)
  async function comments(ids = []) {
    const out = {};
    ids = [...new Set(ids)].filter(x => x != null);
    if (!ids.length) return out;
    const { data, error } = await A.supa.from('swap_comment_view').select('*').in('request_id', ids).order('created_at');
    if (error) { failToast(); return out; }
    (data || []).forEach(r => (out[r.request_id] = out[r.request_id] || []).push({
      id: r.id, requestId: r.request_id, authorId: r.author_id, authorName: nameOf(r.author_id, r.author_name || ''),
      avatar: r.avatar || null, body: r.body || '', createdAt: r.created_at,
    }));
    return out;
  }
  // 내 근무: 오늘부터, 주간(Shift, night:false) + 야간(Night, night:true), 공개된 달만, 날짜 순
  async function myShifts() {
    const s = A.session;
    if (!s) return [];
    const today = ymd(new Date());
    const [sh, nm, st] = await Promise.all([
      A.supa.from('shift_view').select('*').eq('staff_id', s.id).gte('work_date', today).order('work_date').order('start_time'),
      A.supa.from('night_member_view').select('*').eq('staff_id', s.id).gte('work_date', today).order('work_date'),
      loadStatus({ cached: true }),
    ]);
    if (sh.error || nm.error || st === false) { failToast(); return []; }   // 공개 상태를 모르면 공개 전 달이 섞일 수 있어요
    return [
      ...(sh.data || []).map(r => ({ ...toShift(r), night: false })),
      ...(nm.data || []).map(r => ({ ...toNight(r), night: true })),
    ].filter(x => !isDraft(x.date, x.wp))
      .sort((a, b) => a.date.localeCompare(b.date) || ((a.night ? 1 : 0) - (b.night ? 1 : 0)) || String(a.start || '').localeCompare(String(b.start || '')));
  }
  // 내 제출: {qkey: choice} ('d:YYYY-MM-DD' → '메이드'…, 'n:<id>' → '가능'|'불가능')
  async function submission(ym) {
    if (isP(ym)) { const [l, nq] = await Promise.all([Promise.all(ymsOf(ym).map(submission)), nightQuestions(ym)]), ok = inUnit(ym, nq); return Object.fromEntries(Object.entries(Object.assign({}, ...l)).filter(([q]) => ok(q))); }
    const s = A.session;
    if (!s) return {};
    const r = await A.api.direct('my_submission', { p_staff_id: s.id, p_pin: s.pin, p_ym: ym, ...A.teamArg() });
    const map = {};
    if (r.error) { if (A.session) A.toast(r.text, true); return map; }
    (Array.isArray(r.data) ? r.data : []).forEach(a => { if (a && a.qkey) map[a.qkey] = a.choice; });
    return map;
  }
  // 야간 문항: 날짜 → sort → id 순
  async function nightQuestions(ym) {
    if (isP(ym)) { const l = await Promise.all(ymsOf(ym).map(nightQuestions)), ds = new Set(unitDays(ym)); return Object.assign(l.flat().filter(n => ds.has(n.date)), { failed: l.some(x => x.failed) }); }
    const { data, error } = await A.supa.from('submission_night_view').select('*').eq('ym', ym);
    if (error) { failToast(); return Object.assign([], { failed: true }); }
    return (data || []).filter(n => A.inCurrent(n.workplace)).map(n => ({ id: n.id, ym: n.ym, label: n.label || '', sort: n.sort, wp: n.workplace, date: n.work_date, hours: n.hours || '' }))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.sort - b.sort) || (a.id - b.id));
  }
  // 모두의 제출 답 (관리자 화면용; 뷰는 공개)
  async function answers(ym) {
    if (isP(ym)) { const [l, nq] = await Promise.all([Promise.all(ymsOf(ym).map(answers)), nightQuestions(ym)]), ok = inUnit(ym, nq); return l.flat().filter(a => ok(a.qkey)); }
    // 서버는 한 번에 1,000줄까지만 줘요. 사람 번호 순으로 이어 읽고, 끝에 걸린 사람은 버렸다가 다음 번에 통째로 읽어요.
    // 줄 수로 자르면 읽는 사이 누가 다시 제출할 때 (지우고 새로 넣어요) 자리가 밀려 빠지거나 두 번 와요
    const rows = [];
    for (let from = 0; ;) {
      const { data, error } = await A.supa.from('submission_answer_view').select('*').eq('ym', ym).gte('staff_id', from).order('staff_id').order('qkey').limit(1000);
      const last = !error && data.length === 1000 ? data[999].staff_id : null;
      if (error || last === from) { failToast(); return []; }
      rows.push(...data.filter(a => a.staff_id !== last));
      if (last === null) break;
      from = last;
    }
    return rows.filter(a => !A.teamsLive || a.team_id === A.teamId()).map(a => ({ staffId: a.staff_id, staffName: nameOf(a.staff_id, a.staff_name || ''), ym: a.ym, qkey: a.qkey, choice: a.choice }));
  }

  // 같은 날 다른 팀 근무가 있는 사람 (관리자만). 어디인지는 서버도 주지 않아요. 달 단위로 1분 기억
  const busyC = {};
  async function busy(ds) {
    if (!A.teamsLive || !A.isAdmin()) return new Set();
    const ym = ymOf(ds), k = `${A.teamId()}|${ym}`, s = A.session;
    if (!busyC[k] || Date.now() - busyC[k].at > 60000) busyC[k] = { at: Date.now(), p: A.api.direct('admin_busy', { p_admin_id: s.id, p_pin: s.pin, p_team: A.teamId(), p_from: `${ym}-01`, p_to: monthEnd(ym) }).then(r => r.error ? [] : r.data || []) };
    return new Set((await busyC[k].p).filter(x => x.work_date === ds).map(x => Number(x.staff_id)));
  }

  A.store = {
    ensure, day, ensureLook, look, isDraft, status, hasMonth: ym => statusMap.has(mk(A.teamId(), ym)), loadStatus, loadStores, openMonths, directory, staff: () => staff.filter(inTeam), everyone: () => staff.filter(s => !s.left), gone: () => staff.filter(s => s.left), roleIn, submits, resting, quiet, asked, hasSubmits, busy, photoOf, myPhoto,
    loadPeople, nameOf, isTwin: id => twins.has(Number(id)), twinOf: label => labels.get(label) || null,
    invalidate, invalidateAll, swaps, comments, myShifts, submission, nightQuestions, answers, restDays,
  };
}
