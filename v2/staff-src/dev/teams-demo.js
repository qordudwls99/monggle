// 지어낸 두 팀으로 관리 화면을 눌러 보는 개발용 서버 (개발 빌드에만 들어가요). ?demo=teams 일 때만 켜져요.
// 운영 DB 를 전혀 부르지 않아요. 이름 · 매장 · 달이 모두 지어낸 것이고, 고친 것은 새로고침하면 처음으로 돌아가요.
//   &as=super 최종 관리자 · home 본점 팀 관리자 · new 새 팀 관리자 · crew 본점 직원   &teams=5 팀이 늘었을 때   &need=0 본점에 기본 인원이 없을 때
//   &off=1 관리만 하는 관리자: 대표 · 다솜 · 한결(본점), 새벽(새 팀)은 낸 것도 근무도 없고 근무 제출이 꺼져 있어요. 본점의 열한 명은 쉬는 중, 둘은 로그인 막힘. &as=off 한결로 보기
//   &photo=<주소 앞부분> 사람마다 사진: <앞부분>/ok|slow|once|dead/<번호>.svg (정상 · 느림 · 처음 한 번 실패 · 없어진 사진)
//   &db=now 새로 더할 서버 함수가 아직 없을 때   &db=noteam 팀 나누기 전의 DB (as=super 로)   &fail=<함수> 그 함수만 실패   &slow=<ms> 느린 서버   &bar=0 역할 바꾸기 줄 숨김
// 팀 관리자는 자기 팀 줄만 받아요 (supabase-v2-teams.sql 의 _req_scope 와 같은 규칙). window.__db 로 들여다봐요
{
  const A = window.App, q = new URLSearchParams(location.search);
  if (q.get('demo') === 'teams') {
    // ── 시계: 2027년 3월 18일 목요일 13:20 ──
    const RealDate = Date, shift = new RealDate(2027, 2, +(q.get('day') || 18), 13, 20).getTime() - RealDate.now();
    window.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); } static now() { return RealDate.now() + shift; } };
    const pad = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const TODAY = iso(new Date());
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, pick = a => a[Math.floor(rnd() * a.length)];
    const daysOf = ym => { const [y, m] = ym.split('-').map(Number); return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${ym}-${pad(i + 1)}`); };
    const dow = ds => new Date(ds + 'T00:00:00').getDay();

    // ── 사람 · 팀 · 매장 ──
    const NAMES = '가람 가온 가을 강별 겨울 고은 고요 구슬 그루 그린 나래 나린 나봄 노을 누리 늘봄 늘찬 다경 다나 다담 다래 다빈 다솔 다솜 다온 다원 단비 달래 도담 도란 도래 두나 두리 든솔 라온 로운 마루 마음 맑음 모란 무늬 물결 미르 미리 바다 바람 반디 벼리 별하 보늬 보담 보람 보미 봄비 봄이 빛나 사랑 산들 새론 새롬 새봄 새벽 새솔 샛별 서리 세찬 소라 소망 소미 솔비 솔찬 송이 수련 슬기 시내 시원 아름 아람 아라 여울 연두 열매 예솔 예슬 온새 우리 우솔 으뜸 은별 은솔 이든 이랑 이루 이슬 잔디 정다 조은 주리 지음 찬솔 참별 초롱 초원 토리 푸름 하늘 하람 하얀 한결 한들 한빛 한솔 해나 해든 해솔 햇살 호수 희나 힘찬'.split(' ');
    const teams = [{ id: 1, name: '본점팀', is_home: true, slug: null, title: null, og_text: null, og_image: null, icon_url: null, on_home: false, month_default_public: true },
      { id: 2, name: '별빛팀', is_home: false, slug: 'demo', title: '별빛 출근표', og_text: null, og_image: null, icon_url: null, on_home: true, month_default_public: false }];
    const stores = [['데빌', 'devil', '3층', '#26211f', true, 1], ['메이드', 'maid', '2층', '#d94079', false, 1], ['마츠리', 'matsuri', '1층', '#e0452e', false, 1], ['별빛', 'demo-star', null, '#1f7a80', true, 2]]
      .map(([name, code, floor, color, night, team_id], i) => ({ name, code, floor, sort: i * 10, color, instagram: null, logo_url: null, night, hidden: false, team_id }));
    if (q.get('stores') === '2') stores.push({ name: '달빛', code: 'demo-two', floor: null, sort: 45, color: '#6b5b95', instagram: null, logo_url: null, night: false, hidden: false, team_id: 2 });
    // 요일별 기본 인원: dow 일0 … 토6 → [주간, 야간]. null 은 쉬는 요일
    const week = { 달빛: [[4], null, null, null, null, [4], [5]], 별빛: [[7], null, null, null, [6], [7], [8, 6]],
      ...(q.get('need') === '0' ? {} : { 데빌: [[6], null, null, [5], [5], [6, 4], [7, 5]], 메이드: [[7], null, [5], null, [5], [6], [7]], 마츠리: [[5], null, [4], [4], null, [5], [5]] }) };
    if (q.get('nights') === '3') { week.별빛[5] = [7, 5]; week.별빛[0] = [7, 4]; } else if (q.get('nights') === '0') week.별빛[6] = [8];
    if (q.get('unit')) week.별빛[1] = [5];                                        // 둘째 팀: 월 목 금 토 일
    const staff = [], members = [];
    const addStaff = (name, team, role = 'staff', o = {}) => { const s = { id: staff.length + 1, name, is_admin: false, has_pin: true, locked: false, pin_temp: false, mateyou: rnd() < .3, instagram: null, avatar_url: null, waiting: false, ...o }; staff.push(s); if (team) members.push({ team_id: team, staff_id: s.id, role }); return s; };
    addStaff('대표', 1, 'staff', { is_admin: true, mateyou: true });
    const pool = NAMES.slice();
    addStaff('가온', 1, 'admin', { mateyou: true }); addStaff('다솜', 1, 'admin', { mateyou: true }); addStaff('한결', 1, 'admin');
    ['가온', '다솜', '한결'].forEach(n => pool.splice(pool.indexOf(n), 1));
    const newbies = ['은별', '새벽', '하늘', '바다', '여울', '초롱', '이든', '아라', '샛별', '연두', '토리', '해솔'];
    newbies.forEach(n => pool.splice(pool.indexOf(n), 1));
    pool.slice(0, 101).forEach((n, i) => addStaff(n, 1, 'staff', { has_pin: i % 11 !== 5, locked: i === 23 || i === 71 }));
    newbies.forEach((n, i) => addStaff(n, 2, i < 2 ? 'admin' : 'staff', { mateyou: i % 3 !== 1 }));
    [['가핀만', {}], ['가메이트유만', { has_pin: false, mateyou: true }], ['가둘다', { mateyou: true }], ['가둘다없음', { has_pin: false }], ['가잠김', { locked: true }], ['가해제', { mateyou: true, pp_off: true }], ['가해제핀없음', { has_pin: false, mateyou: true, pp_off: true }]].forEach(([n, o]) => q.get('login') === '1' && addStaff(n, 2, 'staff', { has_pin: true, mateyou: false, ...o }));   // &login=1 로그인 방법 일곱 경우
    const both = staff.find(s => s.name === pool[4]); members.push({ team_id: 2, staff_id: both.id, role: 'staff' });       // 두 팀에서 일하는 사람 하나
    addStaff('봄날', null, 'staff', { waiting: true, mateyou: true }); addStaff('소나기', null, 'staff', { waiting: true, mateyou: true });
    const extra = Math.max(0, (+q.get('teams') || 2) - 2);
    for (let i = 0; i < extra; i++) {
      const id = 3 + i, nm = ['달빛', '햇빛', '눈빛', '물빛', '불빛', '금빛'][i % 6], color = ['#6b5b95', '#b8651b', '#3c6ca8', '#2f7d5b', '#a33b3b', '#7a6a2f'][i % 6];
      teams.push({ id, name: nm + '팀', is_home: false, slug: 'demo' + id, title: nm, og_text: null, og_image: null, icon_url: null, on_home: false, month_default_public: false });
      stores.push({ name: nm, code: 'demo-' + id, floor: null, sort: 100 + i, color, instagram: null, logo_url: null, night: false, hidden: i > 1, team_id: id });
      week[nm] = [[4], null, [3], [3], [3], [4], [5]];
      for (let k = 0; k < 9; k++) addStaff(nm[0] + pick(['솔', '비', '결', '온', '들', '새', '담', '린', '별', '빈']) + (k + 1), id, k ? 'staff' : 'admin');
    }
    const teamOf = wp => (stores.find(s => s.name === wp) || {}).team_id;
    const inTeam = (sid, t) => members.some(m => m.staff_id === sid && m.team_id === t);
    const nameOf = id => (staff.find(s => s.id === id) || {}).name || null;

    // ── 달 ──
    const MONTHS = ['2027-02', '2027-03', '2027-04'], team_months = [];
    teams.forEach(t => MONTHS.forEach(ym => team_months.push({ team_id: t.id, ym, published: ym < '2027-04' && !(t.id > 3 && ym === '2027-03' && t.id % 2), submit_open: ym === '2027-04' && t.id === 1, submit_until: ym === '2027-04' && t.id === 1 ? '2027-03-20' : null })));
    const shifts = [], nightDays = [], nightMembers = [], nightQ = [], answers = [], apps = [], swaps = [], comments = [], closures = [], events = [], shorts = new Set(), dayPlans = new Map(), openOnly = new Set(), log = [];
    let nid = 5000; const next = () => ++nid;
    const HRS = '주간 16:00~23:00 · 야간 23:00~익일 05:00';
    const openDow = (wp, d) => { const w = week[wp]; if (w) return w[d]; return { 데빌: [[6], null, null, [5], [5], [6, 4], [7, 5]], 메이드: [[7], null, [5], null, [5], [6], [7]], 마츠리: [[5], null, [4], [4], null, [5], [5]] }[wp][d]; };
    const addShift = (ds, wp, sid, o = {}) => { const r = { id: next(), work_date: ds, workplace: wp, staff_id: sid, guest_name: null, start_time: '', end_time: '', status: 'confirmed', memo: null, show_guest: true, ...o }; shifts.push(r); return r; };
    const addNm = (ds, wp, sid, name = null) => { const r = { id: next(), work_date: ds, workplace: wp, staff_id: sid, member_name: name, show_guest: true, start_time: '', end_time: '' }; nightMembers.push(r); return r; };
    teams.forEach(t => {
      const mine = stores.filter(s => s.team_id === t.id), ppl = members.filter(m => m.team_id === t.id && !staff.find(s => s.id === m.staff_id).is_admin).map(m => m.staff_id);
      const taste = Object.fromEntries(ppl.map(id => [id, { main: pick(mine).name, any: rnd() * .3, off: new Set([0, 1, 2, 3, 4, 5, 6].filter(() => rnd() < (t.id === 1 ? .55 : .16))), skip: rnd() < .15, night: rnd() < .5 }]));
      MONTHS.forEach(ym => {
        const next_ = ym === '2027-04', days = daysOf(ym);
        // 야간 문항
        mine.filter(s => s.night).forEach(s => days.forEach(ds => { const w = openDow(s.name, dow(ds)); if (w && w[1]) nightQ.push({ id: next(), ym, label: `${+ds.slice(5, 7)}/${+ds.slice(8)} ${s.name} 야간 23:00-05:00`, sort: +ds.slice(8), workplace: s.name, work_date: ds, hours: '23:00-05:00' }); }));
        // 희망
        const sent = ppl.filter(() => !next_ || rnd() < (t.id === 1 ? .6 : t.id === 2 ? .97 : .7));
        sent.forEach(id => { const T = taste[id];
          days.forEach(ds => {
            const d = dow(ds), open = mine.filter(s => openDow(s.name, d)); if (!open.length) return;
            let c = T.off.has(d) ? '출근불가능' : rnd() < .1 ? '출근불가능' : rnd() < T.any || !open.some(s => s.name === T.main) ? (mine.length > 1 ? '상관없음' : mine[0].name) : T.main;
            if (rnd() < .07) return;
            answers.push({ staff_id: id, ym, qkey: 'd:' + ds, choice: c, team_id: t.id });
          });
          nightQ.filter(n => n.ym === ym && teamOf(n.workplace) === t.id).forEach(n => { if (T.night || rnd() < .15) answers.push({ staff_id: id, ym, qkey: 'n:' + n.id, choice: rnd() < (t.id === 1 ? .35 : .75) ? '가능' : '불가능', team_id: t.id }); });
        });
        // 짜 놓은 근무: 지난달과 이번 달은 거의 다, 다음 달은 앞쪽만
        const load = {}, until = next_ ? (t.id === 1 ? '2027-04-08' : '2027-04-18') : '9999';
        days.filter(ds => ds <= until).forEach(ds => { const d = dow(ds), used = new Set();
          mine.forEach(s => { const w = openDow(s.name, d); if (!w) return;
            const cand = answers.filter(a => a.team_id === t.id && a.qkey === 'd:' + ds && (a.choice === s.name || a.choice === '상관없음') && !used.has(a.staff_id)).sort((a, b) => (load[a.staff_id] || 0) - (load[b.staff_id] || 0) || a.staff_id * 7 % 13 - b.staff_id * 7 % 13);
            const miss = next_ ? (rnd() < .4 ? 1 : 0) : ds === TODAY ? (s.name === '메이드' ? 0 : 1) : ds > TODAY && rnd() < (t.id === 1 ? .22 : .3) ? 1 : 0;
            cand.slice(0, Math.max(0, w[0] - miss)).forEach(a => { used.add(a.staff_id); load[a.staff_id] = (load[a.staff_id] || 0) + 1; addShift(ds, s.name, a.staff_id); });
            if (w[1] && !next_) {
              nightDays.push({ work_date: ds, workplace: s.name, hours: HRS });
              const nq = nightQ.find(n => n.work_date === ds && n.workplace === s.name), nc = answers.filter(a => a.qkey === 'n:' + (nq || {}).id && a.choice === '가능');
              nc.slice(0, w[1] - (ds > TODAY && rnd() < .5 ? 1 : 0)).forEach(a => addNm(ds, s.name, a.staff_id));
            }
          });
        });
      });
    });
    // 손으로 올린 빈자리와 신청, 대타, 이벤트, 게스트
    const slot = addShift(TODAY, '데빌', null); apps.push({ id: next(), shift_id: slot.id, applicant_id: 9, status: 'open' });
    const slot2 = addShift('2027-03-20', '메이드', null); [14, 22].forEach(a => apps.push({ id: next(), shift_id: slot2.id, applicant_id: a, status: 'open' }));
    const slot3 = addShift('2027-03-21', '별빛', null); apps.push({ id: next(), shift_id: slot3.id, applicant_id: staff.find(s => s.name === '연두').id, status: 'open' });
    const swapFor = (ds, wp, reason, hrs, words = []) => { const s = shifts.find(x => x.work_date === ds && x.workplace === wp && x.staff_id && x.status === 'confirmed'); if (!s) return; s.status = 'seeking_sub'; const id = next(); swaps.push({ id, shift_id: s.id, status: 'open', reason, created_at: new Date(Date.now() - hrs * 36e5).toISOString(), requester_id: s.staff_id, taker_id: null }); words.forEach(([a, b], i) => comments.push({ id: next(), request_id: id, author_id: a, body: b, created_at: new Date(Date.now() - (hrs - 1 - i) * 36e5).toISOString() })); };
    swapFor(TODAY, '메이드', '병원 예약', 3); swapFor('2027-03-20', '데빌', '가족 행사', 20, [[12, '시간 바꿀 수 있어요?']]); swapFor('2027-03-23', '마츠리', '', 40); swapFor('2027-03-20', '별빛', '시험', 6);
    events.push({ work_date: '2027-03-20', workplace: '메이드', event: '봄 소풍' }, { work_date: '2027-04-03', workplace: '데빌', event: '벚꽃 밤' }, { work_date: '2027-04-10', workplace: '별빛', event: '첫 돌' });
    addShift('2027-03-20', '메이드', null, { guest_name: '손님하나' });
    // &two=1 같은 날 두 매장: 겹친 날 둘, 시간을 나눠 적은 날 하나, 두 팀에서 일하는 사람이 다른 팀과 겹친 날 하나
    if (q.get('two') === '1') { const put = (ds, a, b, st = ['', '']) => { const s = shifts.find(x => x.work_date === ds && x.workplace === a && x.staff_id && x.status === 'confirmed' && !shifts.some(y => y !== x && y.work_date === ds && y.staff_id === x.staff_id)); if (s) { s.start_time = st[0]; addShift(ds, b, s.staff_id, { start_time: st[1] }); } };
      put('2027-03-23', '메이드', '마츠리'); put('2027-03-27', '데빌', '메이드'); put('2027-03-26', '메이드', '마츠리', ['13:00', '18:00']);
      const ds = '2027-03-24'; [...shifts].filter(x => x.work_date === ds && x.staff_id === both.id).forEach(x => shifts.splice(shifts.indexOf(x), 1)); addShift(ds, '메이드', both.id); addShift(ds, '별빛', both.id); }
    const say = (sid, t, text, minsAgo) => log.push({ id: next(), at: new Date(Date.now() - minsAgo * 6e4).toISOString(), staff_id: sid, team_id: t, text });
    say(2, 1, '3월 20일 데빌 야간에 ' + nameOf(18) + '님 넣음', 1600); say(3, 1, '4월 희망 받기 시작', 9000); say(2, 1, nameOf(30) + '님 이름 바꿈', 3000);
    say(staff.find(s => s.name === '은별').id, 2, '4월 희망 마감', 1500); say(staff.find(s => s.name === '새벽').id, 2, '4월 3일 별빛에 토리님 넣음', 95);

    // &off=1 관리만 하는 사람들. 다른 자료가 흔들리지 않게 다 만든 뒤에 그 사람들 것만 빼요
    if (q.get('off') === '1') { const ids = new Set(['대표', '다솜', '한결', '새벽'].map(n => staff.find(s => s.name === n).id)), cut = (arr, k) => { for (let i = arr.length - 1; i >= 0; i--) if (ids.has(arr[i][k])) arr.splice(i, 1); };
      cut(answers, 'staff_id'); cut(nightMembers, 'staff_id'); shifts.forEach(s => { if (ids.has(s.staff_id)) s.staff_id = ppl0(s); }); members.forEach(m => { if (ids.has(m.staff_id)) m.submits = false; });
      // 쉬는 중: 8주 동안 낸 것도 근무도 없는 사람. 막힘: 파트너+ 해제와 PIN 없음 (낸 것이 없는 사람 가운데)
      const miss = members.filter(m => m.team_id === 1 && m.submits !== false && !answers.some(a => a.staff_id === m.staff_id && a.ym === '2027-04')), zz = miss.slice(4, 15);
      ids.clear(); zz.forEach(m => { ids.add(m.staff_id); m.rest = true; }); cut(answers, 'staff_id'); cut(nightMembers, 'staff_id'); shifts.forEach(s => { if (ids.has(s.staff_id)) s.staff_id = ppl0(s); });
      miss.slice(15, 17).forEach((m, i) => { m.block = true; Object.assign(staff.find(s => s.id === m.staff_id), i ? { has_pin: false, mateyou: false } : { mateyou: true, pp_off: true }); }); }
    function ppl0(s) { const used = new Set(shifts.filter(x => x.work_date === s.work_date).map(x => x.staff_id)), t = teamOf(s.workplace), a = answers.find(x => x.team_id === t && x.qkey === 'd:' + s.work_date && !used.has(x.staff_id) && x.choice !== '출근불가능'); return a ? a.staff_id : null; }

    // &unit=2w 둘째 팀은 2주씩 (3/26 금 ~ 4/8 을 받는 중, &day=15 면 마감 4일 전) · &unit=m 같은 자료로 4월을 달로 · &unit=first 처음 바꾼 때: 근무가 아직 없고 첫 기간이 달의 가운데에서 시작
    //   &nights=3 야간이 금 토 일 · &nights=0 야간이 없는 팀
    //   &sentby=이름,이름 낸 사람 · 규칙은 supabase-v2-periods.sql 과 같아요: 14일 전에 열리고 7일 전 마감, 공개하면 닫힘, 줄이 없으면 공개 전
    const UNIT = q.get('unit'), rules = [], pstate = new Map(), sends = [], plusD = (ds, n) => { const d = new Date(ds + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
    const periodsOf = t => { const o = []; rules.filter(r => r.team_id === t).forEach(r => { for (let a = r.starts; a <= (r.ends || '9999') && a <= plusD(TODAY, 98); a = plusD(a, r.weeks * 7)) { const e = plusD(a, r.weeks * 7 - 1), s = pstate.get(t + '|' + a) || {}, opens = plusD(a, -r.weeks * 7); o.push({ team_id: t, starts: a, ends: r.ends && e > r.ends ? r.ends : e, published: !!s.published, opens, due: s.until || plusD(a, -r.due_before), submit_open: s.open != null ? s.open && TODAY <= e : TODAY >= opens && TODAY < a }); } }); return o; };
    const pset = (t, a, o) => { const k = t + '|' + a, p = periodsOf(t).find(x => x.starts === a); if (!p) err2('기간을 찾을 수 없습니다'); pstate.set(k, { ...pstate.get(k), ...o }); return p; }, err2 = m => { throw new Error('P0001: ' + m); };
    if (UNIT) { const nm = n => staff.find(s => s.name === n).id, sentBy = new Set((q.get('sentby') || '은별,하늘,바다,샛별,연두,초롱').split(',').filter(Boolean).map(nm)), from = UNIT === 'm' ? '2027-04-01' : UNIT === 'first' ? '2027-03-26' : '2027-03-26';
      const cut2 = (arr, f) => { for (let i = arr.length - 1; i >= 0; i--) if (f(arr[i])) arr.splice(i, 1); }, dayOfA = a => a.qkey[0] === 'd' ? a.qkey.slice(2) : (nightQ.find(n => 'n:' + n.id === a.qkey) || {}).work_date, off = UNIT === 'first' ? '2027-01-01' : from;
      cut2(shifts, s => teamOf(s.workplace) === 2 && s.work_date >= off); cut2(nightMembers, s => teamOf(s.workplace) === 2 && s.work_date >= off); cut2(nightDays, s => teamOf(s.workplace) === 2 && s.work_date >= off); cut2(swaps, w => !shifts.some(s => s.id === w.shift_id)); cut2(apps, a => !shifts.some(s => s.id === a.shift_id)); cut2(answers, a => a.team_id === 2 && (dayOfA(a) >= '2027-04-09' && UNIT !== 'm' || dayOfA(a) >= from && !sentBy.has(a.staff_id)));
      if (UNIT === 'm') Object.assign(team_months.find(m => m.team_id === 2 && m.ym === '2027-04'), { submit_open: true, submit_until: '2027-03-19' });
      else { rules.push({ team_id: 2, starts: UNIT === 'first' ? from : '2027-02-12', ends: null, weeks: 2, due_before: 7 }); ['2027-02-12', '2027-02-26', '2027-03-12'].forEach(a => pstate.set('2|' + a, { published: true })); (UNIT === 'first' ? [] : [...sentBy]).forEach(id => sends.push({ team_id: 2, starts: from, staff_id: id, sent_at: new Date().toISOString() })); } }
    // ── 누구로 볼지 ──
    const as = q.get('as') || 'super', ME = staff.find(s => s.name === (as === 'new' ? '은별' : as === 'home' ? '가온' : as === 'crew' ? '구슬' : as === 'crew2' ? (q.get('who') || '토리') : as === 'off' ? '한결' : '대표'));
    localStorage.setItem('shift_session', JSON.stringify({ id: ME.id, name: ME.name, is_admin: ME.is_admin, avatar: null, pin: 'tk_demo', pin_temp: false }));
    localStorage.setItem('guide:' + ME.id, JSON.stringify(['pointer', 'submit'])); localStorage.setItem('install_dismiss', '1'); localStorage.setItem('push_ask_dismiss', '1');
    if (!q.has('keep')) { localStorage.removeItem('team:' + ME.id); localStorage.removeItem('adm:' + ME.id); }
    const canEdit = t => ME.is_admin || members.some(m => m.staff_id === ME.id && m.team_id === t && m.role === 'admin');
    const sees = t => ME.is_admin || inTeam(ME.id, t);
    const pub = (t, ds) => { const p = periodsOf(t).find(x => x.starts <= ds && ds <= x.ends); if (p) return p.published; const m = team_months.find(x => x.team_id === t && x.ym === ds.slice(0, 7)); return m ? m.published : (teams.find(x => x.id === t) || {}).month_default_public; };
    const mon = r => canEdit(teamOf(r.workplace)) || (sees(teamOf(r.workplace)) && pub(teamOf(r.workplace), r.work_date));

    const photoNow = window.__photo = {}, photoOf = id => id in photoNow ? photoNow[id] : q.get('photo') && id ? `${q.get('photo')}/${['ok', 'slow', 'once', 'dead'][id % 4]}/${id}.svg` : null;

    // ── 뷰 ──
    const VIEWS = {
      store_view: () => stores.filter(s => sees(s.team_id)).map(s => ({ ...s, can_edit: canEdit(s.team_id) })),
      team_view: () => teams.filter(t => sees(t.id)).map(t => ({ id: t.id, name: t.name, title: t.title, slug: t.slug, is_home: t.is_home, month_default_public: t.month_default_public, role: (members.find(m => m.team_id === t.id && m.staff_id === ME.id) || {}).role || null, can_edit: canEdit(t.id), ...(q.get('db') === 'now' ? {} : { submits: (members.find(m => m.team_id === t.id && m.staff_id === ME.id) || {}).submits ?? (inTeam(ME.id, t.id) ? true : null) }) })),
submit_period_view: () => teams.filter(t => sees(t.id)).flatMap(t => periodsOf(t.id)).map(p => ({ ...p, my_sent_at: (sends.find(x => x.team_id === p.team_id && x.starts === p.starts && x.staff_id === ME.id) || {}).sent_at || null })), submit_send_view: () => sends.filter(x => canEdit(x.team_id)), submit_rule_view: () => rules.filter(x => canEdit(x.team_id)),
      team_month_view: () => team_months.filter(m => sees(m.team_id)),
      shift_view: () => shifts.filter(mon).map(s => ({ ...s, staff_name: nameOf(s.staff_id), display_name: nameOf(s.staff_id) || s.guest_name, is_guest: !s.staff_id && !!s.guest_name && s.show_guest, staff_instagram: null, staff_avatar: photoOf(s.staff_id) })),
      closure_view: () => closures.filter(mon), day_event_view: () => events.filter(mon), night_view: () => nightDays.filter(mon),
      night_member_view: () => nightMembers.filter(mon).map(n => ({ ...n, member_name: nameOf(n.staff_id) || n.member_name, avatar: photoOf(n.staff_id), instagram: null, is_guest: !n.staff_id && n.show_guest })),
      application_view: () => apps.filter(a => a.status === 'open').map(a => { const s = shifts.find(x => x.id === a.shift_id); return s && mon(s) ? { id: a.id, shift_id: a.shift_id, applicant_id: a.applicant_id, applicant_name: nameOf(a.applicant_id), work_date: s.work_date, workplace: s.workplace } : null; }).filter(Boolean),
      swap_view: () => swaps.map(w => { const s = shifts.find(x => x.id === w.shift_id); return s && sees(teamOf(s.workplace)) ? { ...w, requester_name: nameOf(w.requester_id), taker_name: nameOf(w.taker_id), work_date: s.work_date, workplace: s.workplace, start_time: s.start_time, end_time: s.end_time } : null; }).filter(Boolean),
      swap_comment_view: () => comments.map(c => ({ ...c, author_name: nameOf(c.author_id), avatar: photoOf(c.author_id) })),
      submission_night_view: () => nightQ.filter(n => sees(teamOf(n.workplace))),
      submission_answer_view: () => answers.filter(a => canEdit(a.team_id) && inTeam(a.staff_id, a.team_id)).map(a => ({ ...a, staff_name: nameOf(a.staff_id) })),
      // 요일별 기본 인원 (supabase-v2-store-week.sql): 쉬는 요일이라도 근무가 있거나 그날만 열면 쉬는 날이 아니에요
      rest_day_view: () => { const o = []; MONTHS.forEach(ym => daysOf(ym).forEach(ds => stores.forEach(st => { if (week[st.name] && !week[st.name][dow(ds)] && sees(st.team_id) && !openOnly.has(ds + '|' + st.name) && !shifts.some(x => x.work_date === ds && x.workplace === st.name)) o.push({ work_date: ds, workplace: st.name }); }))); return o; },
      week_store_view: () => stores.filter(st => week[st.name] && sees(st.team_id)).map(st => ({ workplace: st.name })),
    };
    const DELAY = +q.get('slow') || 0, later = v => new Promise(r => setTimeout(r, DELAY, v));
    const query = rows => { let lim = 0, rg = null; const ord = []; const o = {
      select: () => o, eq: (k, v) => { rows = rows.filter(r => r[k] === v); return o; }, gte: (k, v) => { rows = rows.filter(r => r[k] >= v); return o; }, lte: (k, v) => { rows = rows.filter(r => r[k] <= v); return o; }, in: (k, v) => { rows = rows.filter(r => v.includes(r[k])); return o; },
      order: (k, x = {}) => { ord.push([k, x.ascending === false ? -1 : 1]); return o; }, limit: n => { lim = n; return o; }, range: (a, b) => { rg = [a, b]; return o; },
      then: (a, b) => later().then(() => { rows = rows.map(r => ({ ...r })).sort((x, y) => { for (const [k, s] of ord) { if (x[k] < y[k]) return -s; if (x[k] > y[k]) return s; } return 0; }); return { data: (rg ? rows.slice(rg[0], rg[1] + 1) : lim ? rows.slice(0, lim) : rows).slice(0, 1000), error: null, status: 200 }; }).then(a, b) }; return o; };
    if (q.get('db') === 'noteam') { delete VIEWS.team_view; delete VIEWS.team_month_view; const sv = VIEWS.store_view; VIEWS.store_view = () => sv().filter(s => s.team_id === 1).map(({ team_id, can_edit, ...s }) => s); VIEWS.schedule_status_view = () => team_months.filter(m => m.team_id === 1); VIEWS.submission_answer_view = (f => () => f().filter(a => a.team_id === 1).map(({ team_id, ...a }) => a))(VIEWS.submission_answer_view); }
    if (q.get('db') === 'noperiod') ['submit_period_view', 'submit_send_view', 'submit_rule_view'].forEach(v => delete VIEWS[v]);   // supabase-v2-periods.sql 이 아직 없을 때
    A.supa.from = t => VIEWS[t] ? query(VIEWS[t]()) : { select: () => { const e = { error: { code: 'PGRST205', message: 'no view ' + t }, data: null }; const p = Promise.resolve(e); ['eq', 'gte', 'lte', 'order', 'in', 'limit'].forEach(k => { p[k] = () => p; }); return p; } };

    // 다른 팀 매장 보기(02-store.js 의 guestRead)는 fetch 로 바로 읽어요. 여기서 막아 지어낸 손님 자료로 답해요. 운영으로는 아무것도 나가지 않아요
    const realFetch = window.fetch.bind(window), shown = wp => { const x = stores.find(y => y.name === wp), t = x && teams.find(y => y.id === x.team_id); return !!x && !x.hidden && (t.is_home || t.on_home); };
    window.fetch = (input, init) => { const url = String((input && input.url) || input); if (!url.startsWith(A.CONFIG.SUPABASE_URL)) return realFetch(input, init);
      const u = new URL(url), v = u.pathname.split('/').pop(), P = u.searchParams, all = k => P.getAll(k), inn = (P.get('workplace') || '').startsWith('in.(') ? P.get('workplace').slice(4, -1).split(',').map(x => x.replace(/"/g, '')) : null;
      const rows = { store_view: () => stores.filter(x => shown(x.name)).map(x => ({ ...x, can_edit: false })), team_month_view: () => team_months.filter(m => stores.some(x => x.team_id === m.team_id && shown(x.name))).map(({ submit_until, ...m }) => m), closure_view: () => closures, rest_day_view: () => VIEWS.rest_day_view(), day_event_view: () => events, night_view: () => nightDays,
        shift_view: () => shifts.filter(x => x.staff_id || x.guest_name).map(x => ({ work_date: x.work_date, workplace: x.workplace, staff_id: x.staff_id, display_name: nameOf(x.staff_id) || x.guest_name, guest_name: x.guest_name, is_guest: !x.staff_id && x.show_guest })), night_member_view: () => nightMembers.filter(x => x.staff_id || x.member_name !== '부족').map(x => ({ work_date: x.work_date, workplace: x.workplace, staff_id: x.staff_id, member_name: nameOf(x.staff_id) || x.member_name, is_guest: !x.staff_id })) }[v];
      let l = rows ? rows() : []; if (v !== 'store_view' && v !== 'team_month_view') l = l.filter(r => shown(r.workplace) && pub(teamOf(r.workplace), r.work_date)); if (inn) l = l.filter(r => inn.includes(r.workplace)); all('work_date').forEach(f => { const [op, d] = f.split('.'); l = l.filter(r => op === 'gte' ? r.work_date >= d : r.work_date <= d); }); if (P.get('ym')) l = l.filter(r => r.ym === P.get('ym').slice(3));
      return later().then(() => new Response(JSON.stringify(l), { status: rows ? 200 : 404, headers: { 'content-type': 'application/json' } })); };

    // ── 함수 ──
    const err = m => { throw new Error('P0001: ' + m); };
    const needStore = wp => { if (!teamOf(wp) || !canEdit(teamOf(wp))) err('매장을 찾을 수 없습니다'); };
    const needTeam = t => { if (!teams.some(x => x.id === t) || !canEdit(t)) err('팀을 찾을 수 없습니다'); return t; };
    const needSuper = () => { if (!ME.is_admin) err('관리자만 가능합니다'); };
    const needWorks = (id, wp) => { if (id != null && !inTeam(id, teamOf(wp))) err('직원을 찾을 수 없습니다'); };
    const needPerson = id => { const s = staff.find(x => x.id === id), ts = members.filter(m => m.staff_id === id); if (ME.is_admin) return s || err('직원을 찾을 수 없습니다'); if (!s || !ts.some(m => canEdit(m.team_id))) err('직원을 찾을 수 없습니다'); if (ts.length > 1 || s.is_admin || (ts[0].role === 'admin' && id !== ME.id)) err('종합 관리자에게 문의해 주세요'); return s; };
    const shiftOf = id => { const s = shifts.find(x => x.id === id); if (!s || !canEdit(teamOf(s.workplace))) err('근무를 찾을 수 없습니다'); return s; };
    const drop = (arr, f) => { for (let i = arr.length - 1; i >= 0; i--) if (f(arr[i])) arr.splice(i, 1); };
    const note = (t, text) => log.push({ id: next(), at: new Date().toISOString(), staff_id: ME.id, team_id: t, text });
    const md = ds => `${+ds.slice(5, 7)}월 ${+ds.slice(8)}일`;
    const once = (ds, wp, sid) => { if (sid && shifts.some(x => x.work_date === ds && x.workplace === wp && x.staff_id === sid)) err('이미 이 날 이 매장에 근무가 있어요'); };
    const PINS = () => String(100000 + Math.floor(rnd() * 899999));
    const setMonth = (t, ym, o) => { let m = team_months.find(x => x.team_id === t && x.ym === ym); if (!m) { m = { team_id: t, ym, published: false, submit_open: false, submit_until: null }; team_months.push(m); } Object.assign(m, o); };
    const setAsn = (ds, sid, wp, t) => { if (!inTeam(sid, t)) err('직원을 찾을 수 없습니다'); const was = shifts.find(x => x.work_date === ds && x.staff_id === sid && teamOf(x.workplace) === t); drop(shifts, x => x.work_date === ds && x.staff_id === sid && teamOf(x.workplace) === t); if (wp) addShift(ds, wp, sid); note(t, wp ? `${md(ds)} ${wp}에 ${nameOf(sid)}님 넣음` : `${md(ds)} ${was ? was.workplace : ''}에서 ${nameOf(sid)}님 뺌`); };
    const removed = [];                                                          // 관리자가 뺀 사람 (team_removed)
    const FN = {
      admin_staff_info: () => { const at = (d, h) => new Date(Date.now() - d * 864e5 - h * 36e5).toISOString(), age = s => s.name === '가메이트유만' ? 0 : s.name === '가둘다' ? 3 : s.name === '가핀만' ? 500 : 20 + s.id * 7 % 260; if (q.get('info') === '0') err('없는 함수'); return staff.filter(s => !s.waiting && (ME.is_admin || members.some(m => m.staff_id === s.id && canEdit(m.team_id)))).map(s => ({ id: s.id, joined_at: at(age(s), 1), login_at: s.has_pin === false && !s.mateyou ? null : at(Math.min(age(s), s.id % 9), 1), pp_off: !!s.pp_off })); },
      admin_staff_directory: () => staff.filter(s => ME.is_admin || members.some(m => m.staff_id === s.id && canEdit(m.team_id))).map(s => ({ id: s.id, name: s.name, is_admin: s.is_admin, has_pin: s.has_pin, locked: s.locked, pin_temp: s.pin_temp, mateyou: s.mateyou, teams: members.filter(m => m.staff_id === s.id && canEdit(m.team_id)).map(m => ({ id: m.team_id, role: m.role, ...(q.get('db') === 'now' ? {} : { submits: m.submits !== false, rest: !!m.rest && !answers.some(a => a.staff_id === m.staff_id) && !shifts.some(x => x.staff_id === m.staff_id), block: !!m.block }) })) })),
      staff_photos: () => q.get('photo') ? staff.filter(s => members.some(m => m.staff_id === s.id && sees(m.team_id))).map(s => ({ id: s.id, avatar_url: photoOf(s.id) })) : [],
      staff_directory: () => staff.filter(s => members.some(m => m.staff_id === s.id && sees(m.team_id))).map(s => ({ id: s.id, name: s.name, is_admin: s.is_admin })),
      staff_day_shorts: a => [...shorts].map(k => ({ work_date: k.split('|')[0], workplace: k.split('|')[1] })).filter(r => r.work_date >= a.p_from && r.work_date <= a.p_to && sees(teamOf(r.workplace))),
      my_profile: () => ({ name: ME.name, instagram: '', avatar_url: null, is_admin: ME.is_admin, mateyou: { name: ME.name, pp: true, avatar: null } }),
      my_notifications: () => as === 'off' ? [{ id: 1, kind: 'submission_reminder', title: '시프트 제출 알림', body: '2027년 4월 시프트를 아직 제출하지 않았어요', link: { tab: 'submit', ym: '2027-04', team: 1 }, created_at: new Date(Date.now() - 36e5).toISOString(), read_at: null }] : [], mark_my_notifications_read: () => 0, my_submission: a => UNIT ? answers.filter(x => x.staff_id === ME.id && x.ym === a.p_ym && x.team_id === (a.p_team || 2)).map(x => ({ qkey: x.qkey, choice: x.choice })) : [], staff_signout: () => null,
      admin_removed: a => { needTeam(a.p_team); return removed.filter(r => r.team_id === a.p_team).map(r => ({ id: r.staff_id, name: nameOf(r.staff_id) })); },
      admin_restore_member: a => { needTeam(a.p_team); if (!removed.some(r => r.team_id === a.p_team && r.staff_id === a.p_staff_id)) err('직원을 찾을 수 없습니다'); drop(removed, r => r.team_id === a.p_team && r.staff_id === a.p_staff_id); members.push({ team_id: a.p_team, staff_id: a.p_staff_id, role: 'staff' }); },
      my_team_choices: () => ({ via: true, ask: false, more: false, teams: members.filter(m => m.staff_id === ME.id).map(m => ({ id: m.team_id, mine: true, name: teams.find(t => t.id === m.team_id).name, stores: [] })) }),
      admin_waiting: () => staff.filter(s => s.waiting).map(s => ({ id: s.id, name: s.name })),
      admin_busy: a => { needTeam(a.p_team); const o = []; [...shifts, ...nightMembers].forEach(x => { if (x.staff_id && x.work_date >= a.p_from && x.work_date <= a.p_to && teamOf(x.workplace) !== a.p_team && inTeam(x.staff_id, a.p_team)) o.push({ staff_id: x.staff_id, work_date: x.work_date }); }); return o; },
      admin_teams: () => { needSuper(); return teams.map(t => ({ ...t, members: members.filter(m => m.team_id === t.id).length, admins: members.filter(m => m.team_id === t.id && m.role === 'admin').length, stores: stores.filter(s => s.team_id === t.id).map(s => s.name) })); },
      admin_set_assignment: a => { if (a.p_workplace) needStore(a.p_workplace); setAsn(a.p_date, a.p_staff_id, a.p_workplace, a.p_workplace ? teamOf(a.p_workplace) : needTeam(a.p_team)); },
      admin_assign_from_submission: a => { needStore(a.p_workplace); let n = 0; a.p_staff_ids.forEach(id => { needWorks(id, a.p_workplace); if (!shifts.some(x => x.work_date === a.p_date && x.workplace === a.p_workplace && x.staff_id === id)) { addShift(a.p_date, a.p_workplace, id); n++; note(teamOf(a.p_workplace), `${md(a.p_date)} ${a.p_workplace}에 ${nameOf(id)}님 넣음`); } }); return n; },
      admin_add_shift: a => { needStore(a.p_workplace); needWorks(a.p_assignee, a.p_workplace); once(a.p_work_date, a.p_workplace, a.p_assignee); addShift(a.p_work_date, a.p_workplace, a.p_assignee ?? null, { guest_name: a.p_guest || null, start_time: a.p_start, end_time: a.p_end }); note(teamOf(a.p_workplace), `${md(a.p_work_date)} ${a.p_workplace}에 ${a.p_assignee ? nameOf(a.p_assignee) + '님' : a.p_guest || '빈자리'} 넣음`); },
      admin_update_shift: a => { const s = shiftOf(a.p_shift_id); needWorks(a.p_assignee, s.workplace); if (a.p_assignee !== s.staff_id) once(s.work_date, s.workplace, a.p_assignee); Object.assign(s, { status: s.staff_id && s.staff_id === a.p_assignee ? s.status : 'confirmed', staff_id: a.p_assignee ?? null, guest_name: a.p_guest || null, start_time: a.p_start, end_time: a.p_end }); note(teamOf(s.workplace), `${md(s.work_date)} ${s.workplace} ${nameOf(s.staff_id) || s.guest_name || '빈자리'}로 바꿈`); },
      admin_delete_shift: a => { const s = shiftOf(a.p_shift_id); drop(shifts, x => x === s); note(teamOf(s.workplace), `${md(s.work_date)} ${s.workplace}에서 ${nameOf(s.staff_id) || s.guest_name || '빈자리'} 뺌`); },
      admin_move_shift: a => { const s = shiftOf(a.p_shift_id); needStore(a.p_workplace); s.workplace = a.p_workplace; },
      admin_set_night: a => { needStore(a.p_workplace); drop(nightDays, n => n.work_date === a.p_date && n.workplace === a.p_workplace); if (a.p_on) nightDays.push({ work_date: a.p_date, workplace: a.p_workplace, hours: a.p_hours || HRS }); else drop(nightMembers, n => n.work_date === a.p_date && n.workplace === a.p_workplace); },
      admin_add_night_member: a => { needStore(a.p_workplace); needWorks(a.p_staff_id, a.p_workplace); if (a.p_staff_id && nightMembers.some(n => n.work_date === a.p_date && n.workplace === a.p_workplace && n.staff_id === a.p_staff_id)) err('이미 이 날 야간에 있어요'); addNm(a.p_date, a.p_workplace, a.p_staff_id ?? null, a.p_name); note(teamOf(a.p_workplace), `${md(a.p_date)} ${a.p_workplace} 야간에 ${nameOf(a.p_staff_id) ? nameOf(a.p_staff_id) + '님' : a.p_name} 넣음`); },
      admin_remove_night_member: a => { const n = nightMembers.find(x => x.id === a.p_id); if (!n || !canEdit(teamOf(n.workplace))) err('찾을 수 없습니다'); drop(nightMembers, x => x === n); note(teamOf(n.workplace), `${md(n.work_date)} ${n.workplace} 야간에서 ${nameOf(n.staff_id) || n.member_name} 뺌`); },
      admin_set_day_off: a => { needStore(a.p_workplace); drop(closures, c => c.work_date === a.p_date && c.workplace === a.p_workplace); const k = a.p_date + '|' + a.p_workplace; openOnly.delete(k); if (a.p_off) closures.push({ work_date: a.p_date, workplace: a.p_workplace }); else openOnly.add(k); note(teamOf(a.p_workplace), `${md(a.p_date)} ${a.p_workplace} ${a.p_off ? '휴무로' : '휴무 풀기'}`); },
      admin_set_day_event: a => { needStore(a.p_workplace); drop(events, c => c.work_date === a.p_date && c.workplace === a.p_workplace); if (a.p_event) events.push({ work_date: a.p_date, workplace: a.p_workplace, event: a.p_event }); },
      admin_set_day_short: a => { needStore(a.p_workplace); shorts[a.p_on ? 'add' : 'delete'](a.p_date + '|' + a.p_workplace); },
      admin_set_guest_label: a => { needStore(a.p_workplace); [...shifts, ...nightMembers].forEach(x => { if (x.work_date === a.p_date && x.workplace === a.p_workplace && (x.guest_name || x.member_name) === a.p_name) x.show_guest = a.p_show; }); return 1; },
      admin_add_night_q: a => { needStore(a.p_workplace); if (!nightQ.some(n => n.workplace === a.p_workplace && n.work_date === a.p_work_date)) nightQ.push({ id: next(), ym: a.p_ym, label: a.p_label, sort: +a.p_work_date.slice(8), workplace: a.p_workplace, work_date: a.p_work_date, hours: a.p_hours }); },
      admin_del_night_q: a => { const n = nightQ.find(x => x.id === a.p_id); if (!n || !canEdit(teamOf(n.workplace))) err('찾을 수 없습니다'); drop(nightQ, x => x === n); drop(answers, x => x.qkey === 'n:' + n.id); },
      admin_approve_application: a => { const p = apps.find(x => x.id === a.p_app_id), s = p && shifts.find(x => x.id === p.shift_id); if (!s || !canEdit(teamOf(s.workplace))) err('신청을 찾을 수 없습니다'); once(s.work_date, s.workplace, p.applicant_id); s.staff_id = p.applicant_id; apps.forEach(x => { if (x.shift_id === s.id) x.status = x === p ? 'approved' : 'rejected'; }); note(teamOf(s.workplace), `${md(s.work_date)} ${s.workplace} ${nameOf(p.applicant_id)}님 신청 수락`); },
      admin_reject_application: a => { const p = apps.find(x => x.id === a.p_app_id), s = p && shifts.find(x => x.id === p.shift_id); if (!s || !canEdit(teamOf(s.workplace))) err('신청을 찾을 수 없습니다'); p.status = 'rejected'; note(teamOf(s.workplace), `${md(s.work_date)} ${s.workplace} ${nameOf(p.applicant_id)}님 신청 거절`); },
      cancel_sub: a => { const w = swaps.find(x => x.id === a.p_request_id); w.status = 'cancelled'; const s = shifts.find(x => x.id === w.shift_id); if (s) s.status = 'confirmed'; },
      accept_sub: a => { const w = swaps.find(x => x.id === a.p_request_id), s = shifts.find(x => x.id === w.shift_id); once(s.work_date, s.workplace, ME.id); w.status = 'completed'; w.taker_id = ME.id; s.staff_id = ME.id; s.status = 'confirmed'; },
      delete_swap_comment: a => { drop(comments, c => c.id === a.p_id); }, add_swap_comment: a => { comments.push({ id: next(), request_id: a.p_request_id, author_id: ME.id, body: a.p_body, created_at: new Date().toISOString() }); return nid; },
      admin_set_published: a => { setMonth(needTeam(a.p_team), a.p_ym, { published: a.p_pub }); note(a.p_team, `${+a.p_ym.slice(5)}월 근무표 ${a.p_pub ? '공개' : '비공개로'}`); },
      admin_set_submit_open: a => { setMonth(needTeam(a.p_team), a.p_ym, { submit_open: a.p_open }); note(a.p_team, `${+a.p_ym.slice(5)}월 희망 ${a.p_open ? '받기 시작' : '마감'}`); },
      admin_remind_submission: a => { needTeam(a.p_team); const d = new Set(answers.filter(x => x.ym === a.p_ym && x.team_id === a.p_team).map(x => x.staff_id)); return members.filter(m => m.team_id === a.p_team && m.submits !== false && !m.rest && !m.block && !d.has(m.staff_id)).length; },
      admin_set_submits: a => { needTeam(a.p_team); if (a.p_staff_ids.some(i => !inTeam(i, a.p_team))) err('직원을 찾을 수 없습니다'); const l = members.filter(m => m.team_id === a.p_team && a.p_staff_ids.includes(m.staff_id) && (m.submits !== false) !== a.p_on); l.forEach(m => { m.submits = a.p_on; }); note(a.p_team, `${l.length}명 근무 제출 ${a.p_on ? '켬' : '끔'}`); return l.length; },
      admin_remind_mateyou_link: a => { needTeam(a.p_team); return members.filter(m => { const s = staff.find(x => x.id === m.staff_id); return m.team_id === a.p_team && !s.mateyou && s.has_pin && s.id !== ME.id && !m.rest; }).length; },
      admin_add_staff: a => { needTeam(a.p_team); if (staff.some(s => s.name === a.p_name)) err('쓸 수 없는 이름이에요'); addStaff(a.p_name, a.p_team, 'staff', { has_pin: !!a.p_new_pin, mateyou: false }); note(a.p_team, `${a.p_name}님 추가`); },
      admin_leave_staff: a => { needSuper(); const s = staff.find(x => x.id === a.p_target_id), from = a.p_keep_today ? iso(new Date(new Date(TODAY + 'T00:00:00').getTime() + 864e5)) : TODAY; if (!s) err('직원을 찾을 수 없습니다'); if (s.is_admin) err('종합 관리자 권한을 먼저 내려 주세요');
        shifts.forEach(x => { if (x.staff_id === s.id && x.work_date >= from) x.staff_id = null; }); drop(nightMembers, x => x.staff_id === s.id && x.work_date >= from); members.filter(m => m.staff_id === s.id).forEach(m => { removed.push({ team_id: m.team_id, staff_id: s.id }); note(m.team_id, `${s.name}님 퇴사 처리`); }); drop(members, m => m.staff_id === s.id); s.waiting = false; },
      admin_delete_staff: a => { needSuper(); if ([...shifts, ...nightMembers].some(x => x.staff_id === a.p_target_id)) err('근무 기록이 있어 지울 수 없어요'); drop(members, m => m.staff_id === a.p_target_id); drop(removed, m => m.staff_id === a.p_target_id); drop(staff, s => s.id === a.p_target_id); },
      admin_rename_staff: a => { needPerson(a.p_target_id).name = a.p_name; }, admin_set_instagram: a => { needPerson(a.p_target_id).instagram = a.p_insta; },
      admin_set_pin: a => { needPerson(a.p_target_id).has_pin = true; }, admin_reset_pin: a => { const s = needPerson(a.p_target_id); s.has_pin = true; s.pin_temp = true; s.locked = false; return PINS(); },
      admin_unlock_staff: a => { const s = needPerson(a.p_target_id); s.locked = false; members.filter(m => m.staff_id === s.id).forEach(m => note(m.team_id, `${s.name}님 잠금 풀기`)); },
      admin_set_role: a => { needSuper(); staff.find(s => s.id === a.p_target_id).is_admin = a.p_is_admin; return null; },
      admin_set_default_pin: () => { needSuper(); let n = 0; staff.forEach(s => { if (!s.has_pin) { s.has_pin = true; s.pin_temp = true; n++; } }); return n; },
      admin_set_member: a => { needTeam(a.p_team); const s = staff.find(x => x.id === a.p_target_id), m = members.find(x => x.team_id === a.p_team && x.staff_id === a.p_target_id); if (!s) err('직원을 찾을 수 없습니다'); if (!ME.is_admin) { if (!m && !s.waiting) err('직원을 찾을 수 없습니다'); if (a.p_role === 'admin' || (m && m.role === 'admin') || s.is_admin) err('종합 관리자에게 문의해 주세요'); }
        if (a.p_role === 'none') { shifts.forEach(x => { if (x.staff_id === s.id && teamOf(x.workplace) === a.p_team && (a.p_keep_today ? x.work_date > TODAY : x.work_date >= TODAY)) x.staff_id = null; }); drop(nightMembers, x => x.staff_id === s.id && teamOf(x.workplace) === a.p_team && (a.p_keep_today ? x.work_date > TODAY : x.work_date >= TODAY)); drop(members, x => x === m); removed.push({ team_id: a.p_team, staff_id: s.id }); note(a.p_team, `${s.name}님 팀에서 뺌`); return null; }
        if (m) m.role = a.p_role; else members.push({ team_id: a.p_team, staff_id: s.id, role: a.p_role }); drop(removed, r => r.team_id === a.p_team && r.staff_id === s.id); s.waiting = false; note(a.p_team, `${s.name}님 ${m ? (a.p_role === 'admin' ? '관리자로' : '직원으로') : '팀에 넣음'}`); return null; },
      admin_update_team: a => { needSuper(); Object.assign(teams.find(t => t.id === a.p_team), a.p_patch); },
      admin_set_store_team: a => { needSuper(); if (shifts.some(s => s.workplace === a.p_name)) err('근무나 제출이 있는 매장은 팀을 바꿀 수 없어요'); Object.assign(stores.find(s => s.name === a.p_name), { team_id: a.p_team, hidden: true }); },
      admin_set_store_hidden: a => { needStore(a.p_name); stores.find(s => s.name === a.p_name).hidden = a.p_hidden; note(teamOf(a.p_name), `${a.p_name} ${a.p_hidden ? '가림' : '보임'}`); },
      admin_update_store: a => { needStore(a.p_name); Object.assign(stores.find(s => s.name === a.p_name), a.p_patch); note(teamOf(a.p_name), `${a.p_name} 정보 고침`); },
      staff_day_plan: a => { const o = []; MONTHS.forEach(ym => daysOf(ym).forEach(ds => { if (ds < a.p_from || ds > a.p_to) return; stores.forEach(st => { const w = week[st.name], base = w && w[dow(ds)], pl = dayPlans.get(ds + '|' + st.name) || []; if (!canEdit(st.team_id) && !(sees(st.team_id) && pub(st.team_id, ds))) return; const db = base ? base[0] : null, nb = base ? base[1] ?? null : null; if (db != null || nb != null || pl.length) o.push({ work_date: ds, workplace: st.name, day_need: pl[0] ?? db, night_need: pl[1] ?? nb, day_base: db, night_base: nb, auto_ids: [] }); }); })); return o; },
      admin_store_week: a => { needStore(a.p_name); const w = week[a.p_name]; return { days: [1, 2, 3, 4, 5, 6, 0].map((d, i) => ({ dow: i + 1, open: w ? !!w[d] : true, day: w && w[d] ? w[d][0] : null, night: w && w[d] ? w[d][1] ?? null : null })), shifts: 0, nights: 0, hopes: 0 }; },
      admin_set_store_week: a => { needStore(a.p_name); const w = []; a.p_days.forEach(d => { w[d.dow % 7] = d.open ? [d.day ?? 0, ...(d.night ? [d.night] : [])] : null; }); week[a.p_name] = w; note(teamOf(a.p_name), `${a.p_name} 기본 인원 바꿈`); },
      admin_set_day_plan: a => { needStore(a.p_workplace); const k = a.p_date + '|' + a.p_workplace; if (a.p_day == null && a.p_night == null) dayPlans.delete(k); else dayPlans.set(k, [a.p_day, a.p_night]); },
    };
    // 새로 더할 서버 함수 (design.md). &db=now 면 없는 함수로 답해요
    // 되돌리는 줄까지 돌려줘요 (supabase-v2-admin.sql 의 admin_set_assignments 와 같은 모양)
    const trash = new Map(), inTeamRow = (r, t) => { if (!r || teamOf(r.workplace) !== t) err('근무를 찾을 수 없습니다'); return r; };
    const putRows = (t, rows) => { const undo = [], ids = []; let n = 0; const gone = () => err('그 사이 바뀌어서 되돌리지 못했어요'), first = r => r.w || r.on ? 0 : r.free || r.nfree || r.back ? 1 : r.swap ? 2 : r.nclose ? 4 : 3;
      rows.slice().sort((a, b) => first(a) - first(b)).forEach(r => { const day = shifts.filter(x => x.work_date === r.d && x.staff_id === r.s && teamOf(x.workplace) === t), bin = (k, x) => { trash.set(k + x.id, x); const a = k === 'd' ? shifts : nightMembers; drop(a, y => y === x); undo.push({ back: x.id, k, d: r.d }); }; n++;
        if (r.move) { const x = shifts.find(y => y.id === r.move); if (!x || x.staff_id !== r.s || x.workplace !== r.at) gone(); x.workplace = r.w; x.status = 'confirmed'; }
        else if (r.drop) { const x = shifts.find(y => y.id === r.drop); if (!x || x.staff_id !== r.s || x.workplace !== r.at) gone(); bin('d', x); }
        else if (r.ndrop) { const x = nightMembers.find(y => y.id === r.ndrop); if (!x || x.staff_id !== r.s) gone(); bin('n', x); }
        else if (r.free) { const x = inTeamRow(shifts.find(y => y.id === r.free), t); if (x.staff_id !== r.s) gone(); x.staff_id = null; swaps.forEach(w => { if (w.shift_id === x.id && w.status === 'open') w.status = 'cancelled'; }); apps.forEach(a => { if (a.shift_id === x.id && a.applicant_id === r.s && a.status === 'approved') a.status = 'open'; }); }
        else if (r.nfree) { const x = inTeamRow(nightMembers.find(y => y.id === r.nfree), t); if (x.staff_id !== r.s) gone(); x.staff_id = null; x.member_name = '부족'; }
        else if (r.back) { const x = inTeamRow(trash.get(r.k + r.back), t); (r.k === 'd' ? shifts : nightMembers).push(x); trash.delete(r.k + r.back); }
        else if (r.swap) { const w = swaps.find(y => y.id === r.swap); w.status = 'open'; shifts.find(y => y.id === w.shift_id).status = 'seeking_sub'; }
        else if (r.nclose) drop(nightDays, y => y.work_date === r.d && y.workplace === r.nclose);
        else if (r.night) { needStore(r.night); needWorks(r.s, r.night); const has = nightMembers.find(x => x.work_date === r.d && x.workplace === r.night && x.staff_id === r.s); if (!r.on) { if (has) bin('n', has); return; } if (has) return; if (!nightDays.some(y => y.work_date === r.d && y.workplace === r.night)) { nightDays.push({ work_date: r.d, workplace: r.night, hours: HRS }); undo.push({ nclose: r.night, d: r.d }); } undo.push({ ndrop: addNm(r.d, r.night, r.s).id, s: r.s, d: r.d }); }
        else { if (!inTeam(r.s, t)) err('직원을 찾을 수 없습니다'); if (r.w) needStore(r.w); let here = day.find(x => x.workplace === r.w);
          if (r.w && !here) { const mine = shifts.find(x => x.work_date === r.d && x.workplace === r.w && !x.staff_id && !x.guest_name && apps.some(a => a.shift_id === x.id && a.applicant_id === r.s && a.status === 'open')), free = shifts.find(x => x.work_date === r.d && x.workplace === r.w && !x.staff_id && !x.guest_name && !apps.some(a => a.shift_id === x.id && a.status === 'open'));
            if (mine) { mine.staff_id = r.s; apps.forEach(a => { if (a.shift_id === mine.id) { a.status = a.applicant_id === r.s ? 'approved' : 'rejected'; if (a.applicant_id === r.s) ids.push(a.id); } }); undo.push({ free: mine.id, s: r.s, d: r.d }); here = mine; }
            else if (day[0]) { const w = swaps.find(y => y.shift_id === day[0].id && y.status === 'open'); undo.push({ move: day[0].id, s: r.s, w: day[0].workplace, at: r.w, d: r.d }); if (w) { w.status = 'cancelled'; undo.push({ swap: w.id, d: r.d }); } day[0].workplace = r.w; day[0].status = 'confirmed'; here = day[0]; if (free) bin('d', free); }
            else if (free) { free.staff_id = r.s; undo.push({ free: free.id, s: r.s, d: r.d }); here = free; } else { here = addShift(r.d, r.w, r.s); undo.push({ drop: here.id, s: r.s, at: r.w, d: r.d }); } }
          day.filter(x => x !== here).forEach(x => bin('d', x)); } });
      return { n, undo, apps: ids }; };
    const NEW = {
      admin_set_assignments: a => { needTeam(a.p_team); const keep = JSON.stringify([shifts, nightMembers, nightDays]); try { const r = putRows(a.p_team, a.p_rows); log.push({ id: next(), at: new Date().toISOString(), staff_id: ME.id, team_id: a.p_team, text: a.p_rows.some(x => x.free || x.back || x.nfree || x.swap || x.nclose || x.move || x.drop || x.ndrop) ? 'grid_undo' : 'grid', body: { ym: a.p_rows[0].d.slice(0, 7), c: r.n } }); return r; } catch (e) { JSON.parse(keep).forEach((l, i) => { const x = [shifts, nightMembers, nightDays][i]; x.length = 0; x.push(...l); }); throw e; } },
      admin_set_submit_until: a => { setMonth(needTeam(a.p_team), a.p_ym, { submit_until: a.p_date }); note(a.p_team, `${+a.p_ym.slice(5)}월 희망 마감일 ${a.p_date ? md(a.p_date) : '지움'}`); },
      admin_log: a => { if (a.p_team === 0) needSuper(); else needTeam(a.p_team); return log.filter(l => (a.p_team === 0 || l.team_id === a.p_team) && (!a.p_before || l.id < a.p_before)).sort((x, y) => x.at < y.at ? 1 : x.at > y.at ? -1 : y.id - x.id).slice(0, a.p_limit || 50).map(l => ({ id: l.id, team_id: l.team_id, at: l.at, who: !ME.is_admin && staff.find(s => s.id === l.staff_id).is_admin && !inTeam(l.staff_id, l.team_id) ? '종합 관리자' : nameOf(l.staff_id), kind: l.text, body: l.body || {} })); },
      admin_send_notice: a => { needTeam(a.p_team); const ids = a.p_staff_ids || members.filter(m => m.team_id === a.p_team).map(m => m.staff_id); ids.forEach(id => { if (!inTeam(id, a.p_team)) err('직원을 찾을 수 없습니다'); }); note(a.p_team, `공지 보냄 · ${ids.length}명`); return ids.length; },
      submit_shift: a => { const t = a.p_team || 1; drop(answers, x => x.team_id === t && x.staff_id === ME.id && x.ym === a.p_ym); a.p_answers.filter(x => x.choice).forEach(x => answers.push({ staff_id: ME.id, team_id: t, ym: a.p_ym, qkey: x.qkey, choice: x.choice })); return a.p_answers.length; },
      submit_period: a => { const p = periodsOf(a.p_team).find(x => x.starts === a.p_starts); if (!p || !p.submit_open) err('지금은 제출 기간이 아니에요'); const has = x => { const d = x.qkey[0] === 'd' ? x.qkey.slice(2) : (nightQ.find(n => 'n:' + n.id === x.qkey) || {}).work_date; return d >= p.starts && d <= p.ends; }; if (!a.p_answers.some(x => x.choice)) err('날짜를 골라 주세요'); if (!a.p_answers.every(has)) err('화면을 새로고침한 뒤 다시 제출해 주세요');
        pset(a.p_team, a.p_starts, {}); drop(answers, x => x.team_id === a.p_team && x.staff_id === ME.id && has(x)); a.p_answers.forEach(x => answers.push({ staff_id: ME.id, team_id: a.p_team, ym: (x.qkey[0] === 'd' ? x.qkey.slice(2) : nightQ.find(n => 'n:' + n.id === x.qkey).work_date).slice(0, 7), qkey: x.qkey, choice: x.choice })); drop(sends, x => x.team_id === a.p_team && x.starts === a.p_starts && x.staff_id === ME.id); sends.push({ team_id: a.p_team, starts: a.p_starts, staff_id: ME.id, sent_at: new Date().toISOString() }); return a.p_answers.length; },
      admin_set_period: a => { needTeam(a.p_team); const o = {}; if ('open' in a.p_set) o.open = a.p_set.open; if ('until' in a.p_set) o.until = a.p_set.until; if ('published' in a.p_set) { o.published = a.p_set.published; if (o.published) o.open = false; } const p = pset(a.p_team, a.p_starts, o); note(a.p_team, `${md(p.starts)} ~ ${md(p.ends)} ${'published' in a.p_set ? (a.p_set.published ? '근무표 공개' : '근무표 비공개로') : 'open' in a.p_set ? (a.p_set.open ? '희망 받기' : '희망 마감') : '희망 마감일'}`); },
      admin_remind_period: a => { needTeam(a.p_team); const d = new Set(sends.filter(x => x.team_id === a.p_team && x.starts === a.p_starts).map(x => x.staff_id)); return members.filter(m => m.team_id === a.p_team && m.submits !== false && !m.rest && !m.block && !d.has(m.staff_id)).length; },
      admin_set_submit_rule: a => { needSuper(); const r = rules.find(x => x.team_id === a.p_team && x.starts === a.p_starts && x.weeks === a.p_weeks); if (r) { r.due_before = a.p_due_before; return; } const last = periodsOf(a.p_team).filter(p => pstate.has(a.p_team + '|' + p.starts)).map(p => p.ends).sort().pop(); if (last && a.p_starts <= last) err(`${md(plusD(last, 1))}부터 바꿀 수 있어요`); drop(rules, x => x.team_id === a.p_team && x.starts >= a.p_starts); rules.filter(x => x.team_id === a.p_team && !x.ends).forEach(x => { x.ends = plusD(a.p_starts, -1); }); if (a.p_weeks) { rules.push({ team_id: a.p_team, starts: a.p_starts, ends: null, weeks: a.p_weeks, due_before: a.p_due_before }); team_months.forEach(m => { if (m.team_id === a.p_team && m.ym >= a.p_starts.slice(0, 7)) m.submit_open = false; }); } },
      admin_add_team: a => { needSuper(); if (teams.some(t => t.name === a.p_name)) err('이미 쓰는 이름이나 주소예요'); const id = Math.max(...teams.map(t => t.id)) + 1; teams.push({ id, name: a.p_name, is_home: false, slug: null, title: null, og_text: null, og_image: null, icon_url: null, on_home: false, month_default_public: false }); return id; },
      admin_delete_store: a => { needSuper(); if (shifts.some(x => x.workplace === a.p_name)) err('근무나 제출이 있는 매장은 지울 수 없어요'); drop(stores, x => x.name === a.p_name); },
      admin_add_store: a => { needSuper(); if (stores.some(s => s.name === a.p_name)) err('이미 있는 매장이에요'); stores.push({ name: a.p_name, code: 'demo-n' + stores.length, floor: null, sort: 200 + stores.length, color: a.p_color || '#4b5563', instagram: null, logo_url: null, night: false, hidden: true, team_id: a.p_team }); },
    };
    const OLD = ['now', 'noteam'].includes(q.get('db')), FAIL = q.get('fail');
    A.supa.rpc = (fn, a = {}) => later().then(() => {
      if (q.get('db') === 'noteam') a = { p_team: 1, ...a };
      (window.__calls = window.__calls || []).push({ fn, args: { ...a, p_pin: undefined } });
      if (fn === FAIL) return { data: null, error: { message: 'P0001: 저장하지 못했어요' }, status: 400 };
      const f = FN[fn] || (!OLD && NEW[fn]);
      if (!f) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn} in the schema cache` }, status: 404 };
      try { const r = f(a); return { data: r === undefined ? null : JSON.parse(JSON.stringify(r)), error: null, status: 200 }; } catch (e) { return { data: null, error: { message: e.message }, status: 400 }; }
    });

    window.__db = { staff, members, teams, stores, shifts, nightMembers, nightQ, answers, apps, swaps, team_months, log };
    const lab = document.getElementById('devLabel'); if (lab) lab.remove();
    if (q.get('bar') !== '0') {
      const go = k => { const p = new URLSearchParams(location.search); p.set('as', k); return '?' + p + '#admin'; };
      document.body.insertAdjacentHTML('beforeend', `<div id="devRoles" style="position:fixed;left:50%;bottom:0;transform:translateX(-50%);z-index:300;display:flex;background:#17151a;border-radius:8px 8px 0 0;overflow:hidden;font:700 12px/1 system-ui,sans-serif;white-space:nowrap">${[['super', '최종 관리자'], ['home', '본점 관리자'], ['new', '새 팀 관리자']].map(([k, l]) => `<a href="${go(k)}" style="padding:9px 12px;text-decoration:none;color:${k === as ? '#17151a' : '#fff'};background:${k === as ? '#fff' : 'none'};box-shadow:inset 0 0 0 1px #17151a">${l}</a>`).join('')}</div>`);
    }
  }
}
