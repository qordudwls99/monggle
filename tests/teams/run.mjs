// 팀 나누기 시험. docker 와 Node 18+ 만 써요.   node tests/teams/run.mjs [--registry | --mutate]
//   1 목록 대조: DB 의 모든 뷰 · 함수가 registry.json 에 있고, 종류에 맞는 문지기를 쓰는지
//   2 역할 표: 함수 × 역할 × (내 팀 것 · 남의 팀 것 · 없는 것). 남의 팀 것과 없는 것의 답이 글자까지 같아야 해요
//   3 표식 찾기: 팀마다 심은 글자가 다른 팀 사람의 답에 나오는지, 쓰기 뒤에 다른 팀 자료의 지문이 그대로인지
//   4 --mutate: 문지기를 하나씩 빼고 돌려서, 시험이 정말 잡는지
import { execFileSync, execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
const REG = JSON.parse(readFileSync(join(HERE, 'registry.json'), 'utf8'));
const CT = process.env.TEAMS_TEST_PG || 'moe-teams-test', own = !process.env.TEAMS_TEST_PG;
const dk = (a, input) => execFileSync('docker', a, { input, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] }).toString();
const args = db => ['exec', '-i', CT, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-d', db];
const psql = (db, sql) => dk(args(db), sql);
const psqlP = (db, sql) => new Promise((ok, no) => { const c = execFile('docker', args(db), { maxBuffer: 1 << 28 }, (e, o, er) => e ? no(new Error(er || e.message)) : ok(o)); c.stdin.end(sql); });
const lit = v => v === null ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) ? `array[${v}]::bigint[]` : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : `'${String(v).replace(/'/g, "''")}'`;

// ── 준비 ──
if (own) { try { dk(['rm', '-f', CT]); } catch (e) { /* 없음 */ } dk(['run', '-d', '--name', CT, '-e', 'POSTGRES_PASSWORD=x', 'postgres:17-alpine']); for (let i = 0; i < 60; i++) { try { dk(['exec', CT, 'pg_isready', '-U', 'postgres', '-h', '127.0.0.1']); break; } catch (e) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); } } }
const done = c => { if (own) { try { dk(['rm', '-f', CT]); } catch (e) { /* 무시 */ } } process.exit(c); };
psql('postgres', `do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
drop database if exists teams_tpl with (force);`);
psql('postgres', 'create database teams_tpl template template0;'); psql('postgres', 'alter role postgres set jit = off;');
const sqlFile = f => readFileSync(join(ROOT, f), 'utf8');
psql('teams_tpl', readFileSync(join(HERE, 'base.sql'), 'utf8'));
psql('teams_tpl', sqlFile('supabase-v2-stores.sql')); psql('teams_tpl', sqlFile('supabase-v2-store-logo.sql')); psql('teams_tpl', sqlFile('supabase-v2-store-week.sql')); psql('teams_tpl', sqlFile('supabase-v2-private-reads.sql'));
psql('teams_tpl', readFileSync(join(HERE, 'seed.sql'), 'utf8'));
const before = psql('teams_tpl', "select (select count(*) from shifts)||','||(select count(*) from submission_answers)||','||(select count(*) from schedule_status)").trim();
psql('teams_tpl', sqlFile('supabase-v2-teams.sql')); psql('teams_tpl', sqlFile('supabase-v2-teams.sql')); psql('teams_tpl', sqlFile('supabase-v2-team-pick.sql')); psql('teams_tpl', sqlFile('supabase-v2-team-pick.sql'));
const after = psql('teams_tpl', "select (select count(*) from shifts)||','||(select count(*) from submission_answers)||','||(select count(*) from team_months)").trim();
const migrated = JSON.parse(psql('teams_tpl', `select json_build_object('home',(select count(*) from team_members m join teams t on t.id=m.team_id where t.is_home),'two',(select json_agg(s.name order by s.name) from team_members m join teams t on t.id=m.team_id join staff s on s.id=m.staff_id where not t.is_home),'admins',(select json_agg(s.name order by s.name) from team_members m join staff s on s.id=m.staff_id where m.role='admin'),'t2ans',(select count(*) from submission_answers a join teams t on t.id=a.team_id where not t.is_home))`));
// 새 매장이 이미 손님에게 열려 있고 본점 직원이 그 매장을 고른 답이 있는 채로 나누기
psql('postgres', 'drop database if exists teams_open with (force);'); psql('postgres', 'create database teams_open template template0;');
for (const f of [join(HERE, 'base.sql'), ...['stores', 'store-logo', 'store-week', 'private-reads'].map(f => join(ROOT, `supabase-v2-${f}.sql`)), join(HERE, 'seed.sql')]) psql('teams_open', readFileSync(f, 'utf8'));
psql('teams_open', "update stores set hidden = false where name = '시험점'; insert into submission_answers(staff_id, ym, qkey, choice) values (4, '2027-01', 'd:2027-01-30', '시험점'); insert into closures values ('2027-01-18', '시험점');");
const shown = "(select string_agg(work_date||workplace, ',' order by work_date, workplace) from shift_view where work_date >= '2027-01-01')||(select string_agg(work_date||workplace, ',') from closure_view)", asGuest = q => psql('teams_open', `set role anon; select ${q}`).trim();
const open0 = asGuest(shown); psql('teams_open', sqlFile('supabase-v2-teams.sql')); const open1 = asGuest(shown);
const opened = JSON.parse(psql('teams_open', "select json_build_object('slug',slug,'on',on_home,'jan',(select json_agg(ym||published||submit_open order by ym) from team_months m where m.team_id=t.id),'ans',(select count(*) from submission_answers where team_id=t.id and staff_id=4),'in',(select count(*) from team_members where team_id=t.id and staff_id=4)) from teams t where not is_home"));
psql('postgres', 'drop database if exists teams_reg with (force);'); psql('postgres', 'create database teams_reg template teams_tpl;');   // 목록 대조는 시험 자료가 권한을 건드리기 전 것으로
if (process.argv.includes('--registry')) { const F = registry('teams_reg', true); F.forEach(x => console.log(' - ' + x)); console.log(F.length ? `실패 ${F.length}` : '통과'); done(F.length ? 1 : 0); }
psql('teams_tpl', readFileSync(join(HERE, 'after.sql'), 'utf8'));

// ── 역할과 대상 ──
const ID = { super: 1, homeAdmin: 2, t2Admin: 3, homeStaff: 4, t2Staff: 5, dual: 6, waiting: 7 };
const ADMIN = { super: ['home', 't2'], homeAdmin: ['home'], t2Admin: ['t2'], homeStaff: [], t2Staff: [], dual: [], waiting: [] };
const MEMBER = { super: ['home', 't2'], homeAdmin: ['home'], t2Admin: ['t2'], homeStaff: ['home'], t2Staff: ['t2'], dual: ['home', 't2'], waiting: [] };
const X = JSON.parse(psql('teams_tpl', 'select t_targets()'));
const NONE = { wp: '없는곳', wp2: '없는곳', team: 999, shift: 9999999, mine: 9999999, slot: 9999999, app: 9999999, req: 9999999, cm: 9999999, nm: 9999999, nq: 9999999, person: 9999999, code: 'zz' };
const T = { home: X.home, t2: X.t2, none: NONE };
const D = '2027-01-12', YM = '2027-01';
// 함수 → 대상으로 만든 인자 (앞의 두 인자 id · 토큰은 자동). w: 쓰면 그 팀 자료가 바뀌어야 해요
const A = {
  admin_add_shift: { w: 1, a: t => [D, t.wp, '', '', t.person ?? null] }, admin_add_night_member: { w: 1, a: t => [D, t.wp, t.person, null] },
  admin_assign_from_submission: { w: 1, a: t => [D, t.wp, [t.person]] }, admin_set_assignment: { w: 1, a: t => [D, t.person, t.wp, true] },
  admin_add_night_q: { w: 1, a: t => [YM, t.wp, D, '23', 'x'] }, admin_set_night: { w: 1, a: t => [D, t.wp, true, 'h'] }, admin_set_day_event: { w: 1, a: t => [D, t.wp, 'ev'] },
  admin_set_day_off: { w: 1, a: t => [D, t.wp, true] }, admin_set_day_short: { w: 1, a: t => [D, t.wp, true] }, admin_set_guest_label: { w: 1, a: t => ['2027-01-15', t.wp, '손님', false] },
  admin_set_store_hidden: { a: t => [t.wp2, true] }, admin_update_store: { w: 1, a: t => [t.wp, { floor: '9층' }] },
  admin_update_shift: { w: 1, a: t => [t.shift, '10:00', '', null, null] }, admin_delete_shift: { w: 1, a: t => [t.shift] }, admin_move_shift: { w: 1, a: t => [t.shift, t.wp2] },
  admin_approve_application: { w: 1, a: t => [t.app] }, admin_reject_application: { w: 1, a: t => [t.app] }, admin_remove_night_member: { w: 1, a: t => [t.nm] }, admin_del_night_q: { w: 1, a: t => [t.nq] },
  admin_set_published: { w: 1, a: t => ['2027-03', true, t.team] }, admin_set_submit_open: { w: 1, a: t => ['2027-03', true, t.team] }, admin_remind_submission: { a: t => ['2027-02', t.team] },
  admin_remind_mateyou_link: { a: t => [t.team] }, admin_add_staff: { w: 1, a: t => ['새이름', '123456', false, t.team] }, admin_busy: { a: t => [t.team, '2027-01-01', '2027-02-20'] }, admin_set_member: { w: 1, a: t => [t.team, 7, 'staff'] },
  admin_rename_staff: { w: 1, a: t => [t.person, '바꾼이름'] }, admin_set_instagram: { w: 1, a: t => [t.person, 'ig'] }, admin_set_pin: { w: 1, a: t => [t.person, '654321'] }, admin_reset_pin: { w: 1, a: t => [t.person], rnd: 1 }, admin_unlock_staff: { w: 1, a: t => [t.person] },
  admin_staff_directory: { a: () => [] }, admin_waiting: { a: () => [] }, admin_teams: { a: () => [] },
  admin_delete_staff: { w: 1, a: t => [t.person] }, admin_set_default_pin: { a: () => ['123456'] }, admin_set_role: { w: 1, a: t => [t.person, true] }, admin_update_team: { w: 1, a: t => [t.team, { title: '제목' }] }, admin_set_store_team: { a: t => [t.wp, t.team] },
  apply_slot: { w: 1, a: t => [t.slot] }, request_sub: { a: t => [t.shift, 'r'] }, accept_sub: { w: 1, a: t => [t.req] }, cancel_sub: { a: t => [t.req] }, add_swap_comment: { w: 1, a: t => [t.req, 'c'] }, delete_swap_comment: { a: t => [t.cm] },
  set_my_shift_time: { a: t => ['day', t.shift, '10:00', '11:00'] }, staff_day_shorts: { a: () => ['2027-01-01', '2027-02-28'] }, my_notifications: { a: () => [30] }, mark_my_notifications_read: { a: () => [null] },
  my_submission: { a: t => ['2027-02', t.team] }, submit_shift: { w: 1, a: t => ['2027-02', [{ qkey: 'd:2027-02-09', choice: t.wp }, { qkey: 'n:' + t.nq, choice: '가능' }], t.team] },
  staff_day_plan: { a: () => ['2027-01-10', '2027-02-10'] }, apply_open_slot: { w: 1, a: t => ['2027-01-19', t.wp] },
  admin_store_week: { a: t => [t.wp, null] }, admin_set_store_week: { w: 1, a: t => [t.wp, [1, 2, 3, 4, 5, 6, 7].map(dow => ({ dow, open: dow > 1, day: 4, night: null }))] }, admin_set_day_plan: { w: 1, a: t => ['2027-01-19', t.wp, 9, null] },
  admin_removed: { a: t => [t.team] }, admin_restore_member: { a: t => [t.team, 9] },
  my_team_choices: { a: () => [] }, join_teams: { a: t => [[t.team]] },
  my_profile: { a: () => [] }, cancel_application: { a: t => [t.slot] },
};
const J = v => v; // submit_shift 의 답은 배열이지만 jsonb
const argSql = (fn, l) => l.map(v => Array.isArray(v) && ['submit_shift', 'admin_set_store_week'].includes(fn) ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : lit(J(v))).join(',');
const call = (fn, role, t) => `${fn}(${ID[role]},'tk_${role}'${A[fn].a(T[t]).length ? ',' + argSql(fn, A[fn].a(T[t])) : ''})`;

function buildCases() {
  const c = [];
  const add = (k, role, sql, hdr = {}, chk = null) => c.push([k, role, sql, JSON.stringify(hdr), chk]);
  for (const fn of Object.keys(A)) for (const role of Object.keys(ID)) for (const t of ['home', 't2', 'none']) add(`${fn}|${role}|${t}`, role, `select string_agg(x::text, ' ') from public.${call(fn, role, t)} x`);
  const heads = { guest: {}, guestT2: { 'x-moe-team': 'lab' }, guestBad: { 'x-moe-team': 'zz' }, dead: { 'x-moe-token': 'tk_dead' }, ...Object.fromEntries(Object.keys(ID).map(r => [r, { 'x-moe-token': 'tk_' + r }])) };
  for (const [r, h] of Object.entries(heads)) { for (const v of Object.keys(REG.views)) add(`view:${v}|${r}|`, r, `select string_agg(to_jsonb(x)::text, ' ') from public.${v} x`, h); add(`view:staff_directory|${r}|`, r, "select string_agg(x::text, ' ') from public.staff_directory() x", h); }
  // 따로 보는 것
  const S = (k, role, sql, chk = null) => add(`sp:${k}`, role, sql, {}, chk);   // chk: 부른 뒤 자료를 관리자 권한으로 읽는 문장. $r 는 답
  S('남의 팀 사람 넣기', 'homeAdmin', `select admin_add_shift(2,'tk_homeAdmin','${D}','${X.home.wp}','','',${X.t2.person})`); S('없는 사람 넣기', 'homeAdmin', `select admin_add_shift(2,'tk_homeAdmin','${D}','${X.home.wp}','','',9999999)`);
  S('남의 팀 사람 바꿔 넣기', 'homeAdmin', `select admin_update_shift(2,'tk_homeAdmin',${X.home.shift},'','',${X.t2.person},null)`); S('없는 사람 바꿔 넣기', 'homeAdmin', `select admin_update_shift(2,'tk_homeAdmin',${X.home.shift},'','',9999999,null)`);
  S('남의 팀 사람 야간', 'homeAdmin', `select admin_add_night_member(2,'tk_homeAdmin','${D}','${X.home.wp}',${X.t2.person},null)`); S('없는 사람 야간', 'homeAdmin', `select admin_add_night_member(2,'tk_homeAdmin','${D}','${X.home.wp}',9999999,null)`);
  S('남의 팀 사람 희망', 'homeAdmin', `select admin_assign_from_submission(2,'tk_homeAdmin','${D}','${X.home.wp}',array[${X.t2.person}]::bigint[])`); S('없는 사람 희망', 'homeAdmin', `select admin_assign_from_submission(2,'tk_homeAdmin','${D}','${X.home.wp}',array[9999999]::bigint[])`);
  S('남의 팀으로 옮기기', 'homeAdmin', `select admin_move_shift(2,'tk_homeAdmin',${X.home.shift},'${X.t2.wp}')`); S('없는 곳으로 옮기기', 'homeAdmin', `select admin_move_shift(2,'tk_homeAdmin',${X.home.shift},'없는곳')`);
  S('남의 팀 빈 자리로 옮기기', 'homeAdmin', `select admin_move_shift(2,'tk_homeAdmin',${X.home.slot},'${X.t2.wp}')`);
  S('남의 팀 근무 가져오기', 'homeAdmin', `select admin_move_shift(2,'tk_homeAdmin',${X.t2.slot},'${X.home.wp}')`, `select workplace from shifts where id=${X.t2.slot}`);
  S('종합 관리자도 그 팀 사람이 아니면 못 옮김', 'super', `select admin_move_shift(1,'tk_super',${X.home.shift},'${X.t2.wp}')`);
  S('남의 팀 표 비우기', 'homeAdmin', `select admin_set_assignment(2,'tk_homeAdmin','2027-01-20',6,null,true,${X.t2.team})`);
  S('그 팀 사람이 아니면 대타 못 들어감', 'super', `select accept_sub(1,'tk_super',${X.t2.req})`);
  S('빠진 사람의 신청 수락', 'homeAdmin', "select admin_approve_application(2,'tk_homeAdmin',(select t_app9()))");
  S('남의 대타 글 내리기', 'homeStaff', `select cancel_sub(4,'tk_homeStaff',${X.home.req})`); S('남의 댓글 지우기', 'homeStaff', `select delete_swap_comment(4,'tk_homeStaff',${X.home.cm})`);
  S('빠진 사람의 주간 시간', 'gone', "select set_my_shift_time(9,'tk_gone','day',(select t_own9('d')),'10:00','11:00')"); S('빠진 사람의 야간 시간', 'gone', "select set_my_shift_time(9,'tk_gone','night',(select t_own9('n')),'10:00','11:00')");
  S('다른 팀 알림은 읽음 수에 안 듦', 'homeAdmin', "select mark_my_notifications_read(2,'tk_homeAdmin',null)");
  S('직원의 부족 표시', 'homeStaff', "select string_agg(x::text,' ') from staff_day_shorts(4,'tk_homeStaff','2027-01-10','2027-01-14') x"); S('직원의 부족 표시: 공개 전', 'homeStaff', "select count(*) from staff_day_shorts(4,'tk_homeStaff','2027-02-01','2027-02-28') x"); S('관리자의 부족 표시: 공개 전', 'homeAdmin', "select count(*) from staff_day_shorts(2,'tk_homeAdmin','2027-02-01','2027-02-28') x");
  S('남의 팀 이름으로 추가', 'homeAdmin', `select admin_add_staff(2,'tk_homeAdmin',(select 'TMK사람'),null,false,null)`);
  for (const f of ['admin_reset_pin', 'admin_unlock_staff']) for (const [n, id] of [['두 팀 사람', 6], ['같은 팀 관리자', 8], ['종합 관리자', 1]]) S(`${f} ${n}`, 'homeAdmin', `select ${f}(2,'tk_homeAdmin',${id})`);
  for (const [n, id] of [['두 팀 사람', 6], ['같은 팀 관리자', 8]]) S(`admin_set_pin ${n}`, 'homeAdmin', `select admin_set_pin(2,'tk_homeAdmin',${id},'111222')`);
  S('팀 관리자가 종합 관리자 만들기', 'homeAdmin', "select admin_add_staff(2,'tk_homeAdmin','누구',null,true,null)"); S('팀 관리자가 관리자 정하기', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${X.home.team},4,'admin')`);
  S('팀 관리자가 남의 팀 사람 넣기', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${X.home.team},${X.t2.person},'staff')`); S('팀 관리자가 없는 사람 넣기', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${X.home.team},9999999,'staff')`);
  S('팀 관리자가 팀에서 빠진 사람 넣기', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${X.home.team},9,'staff')`);
  S('두 번째 팀: 새 PIN 과 로그아웃', 'super', `select admin_set_member(1,'tk_super',${X.t2.team},${X.home.person},'staff')`, `select ($r ~ '^[0-9]{6}$' and pin = $r and pin_temp and mateyou_member_id is null and not exists(select 1 from staff_sessions where staff_id=${X.home.person}))::text||' '||t_mateyou('00000000-0000-0000-0000-000000000010') from staff where id=${X.home.person}`);
  S('넣기 전에는 붙여 둔 메이트유로 들어와짐', 'guest', "select t_mateyou('00000000-0000-0000-0000-000000000010')");
  S('빠졌던 사람을 새 팀에: 새 PIN', 'super', `select admin_set_member(1,'tk_super',${X.t2.team},9,'staff')`, "select ($r ~ '^[0-9]{6}$' and pin = $r and pin_temp and not exists(select 1 from staff_sessions where staff_id=9) and not exists(select 1 from push_subscriptions where staff_id=9))::text from staff where id=9");
  S('종합 관리자로 올리면 새 PIN', 'super', `select admin_set_role(1,'tk_super',${X.home.person},true)`, `select (is_admin and $r ~ '^[0-9]{6}$' and pin = $r and pin_temp and mateyou_member_id is null)::text||' '||t_mateyou('00000000-0000-0000-0000-000000000010') from staff where id=${X.home.person}`);
  S('이미 종합이면 그대로', 'super', "select admin_set_role(1,'tk_super',1,true)", "select ($r is null and mateyou_member_id is not null)::text from staff where id=1");
  S('팀 관리자가 되면 새 PIN', 'super', `select admin_set_member(1,'tk_super',${X.home.team},${X.home.person},'admin')`, `select ($r ~ '^[0-9]{6}$' and pin = $r and mateyou_member_id is null)::text from staff where id=${X.home.person}`);
  S('관리자에서 직원으로: 그대로', 'super', `select admin_set_member(1,'tk_super',${X.home.team},8,'staff')`, "select ($r is null and pin='333333')::text from staff where id=8");
  // 같은 사람 · 같은 날 · 같은 매장 두 번
  const add2 = (a, b) => `select ${[a, b].map(t => `admin_add_shift(2,'tk_homeAdmin','${D}','${X.home.wp}','${t}','',${X.home.person})::text`).join('||')}`, cnt = `select count(*) from shifts where work_date='${D}' and staff_id=${X.home.person}`;
  S('두 번 넣기', 'homeAdmin', add2('', '')); S('두 번 넣기: 한쪽만 시간', 'homeAdmin', add2('10:00', '')); S('두 번 넣기: 같은 시간', 'homeAdmin', add2('10:00', '10:00')); S('나눠 서기', 'homeAdmin', add2('10:00', '16:00'), cnt);
  S('야간 두 번', 'homeAdmin', `select ${[1, 2].map(() => `admin_add_night_member(2,'tk_homeAdmin','${D}','${X.home.wp}',${X.home.person},null)::text`).join('||')}`);
  S('겹친 날의 휴무 풀기', 'homeAdmin', `select admin_set_day_off(2,'tk_homeAdmin','2027-01-23','${X.home.wp}',true)::text||admin_set_day_off(2,'tk_homeAdmin','2027-01-23','${X.home.wp}',false)::text`, "select count(*) from shifts where work_date='2027-01-23' and staff_id=4");
  // 로고: 우리 버킷 주소만, 안 보내면 그대로, null 이면 지움
  const logo = u => `admin_update_store(3,'tk_t2Admin','${X.t2.wp}','${JSON.stringify(u)}')::text`, LG = 'https://izpotztbvjazfvcntqyh.supabase.co/storage/v1/object/public/avatars/3-17.jpg', lgNow = `select coalesce(logo_url,'없음')||coalesce(floor,'') from stores where name='${X.t2.wp}'`;
  S('로고 저장, 다른 칸만 고치면 그대로', 't2Admin', `select ${logo({ logo_url: LG })}||${logo({ floor: '3층' })}`, lgNow); S('로고 지우기', 't2Admin', `select ${logo({ logo_url: LG })}||${logo({ logo_url: null })}`, lgNow); S('남의 주소 로고', 't2Admin', `select ${logo({ logo_url: 'https://example.com/3-17.jpg' })}`);
  // 야간 답
  const sub = (...l) => `submit_shift(4,'tk_homeStaff','2027-02','${JSON.stringify(l.map(([qkey, choice]) => ({ qkey, choice })))}'::jsonb)`, nq = 'n:' + X.home.nq, day = ['d:2027-02-09', '데빌'], ans = "select string_agg(qkey||choice,',' order by qkey) from submission_answers where staff_id=4 and ym='2027-02'";
  S('야간 문항을 못 받은 화면의 재제출', 'homeStaff', `select ${sub(day, [nq, '가능'])}::text||${sub(day)}`, ans); S('야간 답을 지우고 재제출', 'homeStaff', `select ${sub(day, [nq, '가능'])}::text||${sub(day, [nq, ''])}`, ans);
  // 상태 줄이 없는 달
  // 메이트유로 들어와 팀 고르기. after.sql 의 새 팀 매장은 가려져 있어서, 연 다음에(t_home) 불러요
  const opened = q => `select t_home(false, ${lit(X.t2.wp)}, ${lit(q)})`, H = X.home.team, T2 = X.t2.team, join = (id, tk, ...t) => `select join_teams(${id},'${tk}',array[${t}]::bigint[])::text`;
  const mem = id => `(select string_agg(t.is_home||m.role, ',' order by t.id) from team_members m join teams t on t.id=m.team_id where m.staff_id=${id})`, joined = `(select string_agg(distinct s.name||' '||(n.link->>'team'), ',' order by s.name||' '||(n.link->>'team')) from staff_notifications n join staff s on s.id=n.staff_id where n.kind='team_joined')`;
  S('팀 고르기: 처음 온 사람이 둘 다', 'waiting', opened(join(7, 'my_waiting', H, T2)), `select ${mem(7)}||' 기다림 '||(select waiting from staff where id=7)||' | '||${joined}`);
  S('팀 고르기: 이미 본점인 사람이 더하기', 'homeStaff', opened(join(4, 'my_homeStaff', H, T2)), `select $r||' '||${mem(4)}||' '||(select pin='333333' and not pin_temp and mateyou_member_id is not null from staff where id=4)||' '||(select count(*) from staff_sessions where staff_id=4)`);
  S('팀 고르기: 관리자 역할은 그대로', 'homeAdmin', opened(join(2, 'my_homeAdmin', H, T2)), `select ${mem(2)}`);
  for (const [n, q] of [['이름 · PIN 세션', opened(join(4, 'tk_homeStaff', T2))], ['남의 번호', opened(join(4, 'my_waiting', T2))], ['없는 토큰', opened(join(4, 'x', T2))], ['가린 팀', join(4, 'my_homeStaff', T2)], ['없는 팀', join(4, 'my_homeStaff', 999)], ['빈 칸', join(4, 'my_homeStaff', 'null')], ['되는 팀과 섞음', opened(join(7, 'my_waiting', H, 999))], ['아무것도 안 고름', join(7, 'my_waiting')]]) S(`팀 고르기 막힘: ${n}`, 'homeStaff', q, `select coalesce(${mem(4)},'')||coalesce(${mem(7)},'')`);
  S('팀 고르기: 관리자가 뺀 사람은 못 돌아옴', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${H},4,'none')::text||(${join(4, 'my_homeStaff', H).replace('select ', 'select ')})`);
  S('팀 고르기: 빼면 적고 다시 넣으면 지움', 'super', `select coalesce(admin_set_member(1,'tk_super',${H},4,'none'),'')||coalesce(admin_set_member(1,'tk_super',${H},4,'staff'),'')`, `select (select count(*) from team_removed)||${mem(4)}`);
  S('팀 고르기: 뺀 것이 적힘', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${H},4,'none')`, "select string_agg(staff_id::text, ',') from team_removed"); S('팀 고르기: 직원을 지우면 안 적힘', 'super', "select admin_delete_staff(1,'tk_super',4)", 'select count(*) from team_removed');
  // 뺀 사람이 같은 메이트유로 새로 가입해도 그 팀에는 못 들어가요 (직원 삭제, PIN 바꾸기 · 초기화, 연결이 풀린 뒤에 빼기, 다른 메이트유로 바꾸기)
  const M4 = '00000000-0000-0000-0000-000000000004', M6 = '00000000-0000-0000-0000-000000000006', M99 = '00000000-0000-0000-0000-000000000099', out = (id, t) => `admin_set_member(1,'tk_super',${t},${id},'none')`, back = (sub, mid) => `t_comeback('${sub}'${mid ? `,'${mid.replace(/'/g, "''")}'` : ''})`, seq = (...q) => opened(`select concat_ws('',${q.join(',')})`);
  S('다시 가입: 뺀 적 없는 새 사람', 'super', seq(back(M99)));
  S('다시 가입: 삭제한 직원', 'super', seq("admin_delete_staff(1,'tk_super',4)", back(M4)));
  S('다시 가입: 두 팀에서 삭제한 직원', 'super', seq("admin_delete_staff(1,'tk_super',6)", back(M6)));
  S('다시 가입: 한 팀에서 뺀 뒤 삭제한 직원', 'super', seq(out(6, H), "admin_delete_staff(1,'tk_super',6)", back(M6)));
  S('다시 가입: 뺀 뒤 본인이 PIN 을 바꿈', 'super', seq(out(6, H), "set_my_pin(6,(select token from staff_signin('두팀','333333')),'735291')", back(M6)));
  S('다시 가입: 뺀 뒤 PIN 초기화', 'super', seq(out(6, H), "left(admin_reset_pin(1,'tk_super',6),0)", back(M6)));
  S('다시 가입: 연결이 풀린 뒤에 뺌', 'super', seq("set_my_pin(6,'tk_dual','735291')", back(M6, 'select ' + out(6, H))));
  S('다시 가입: 연결이 풀린 뒤에 삭제', 'super', seq("set_my_pin(4,'tk_homeStaff','735291')", back(M4, "select admin_delete_staff(1,'tk_super',4)")));
  S('다시 가입: 관리자가 새 계정을 넣으면 표시가 지워짐', 'super', seq("admin_delete_staff(1,'tk_super',4)", back(M4), `admin_set_member(1,'tk_super',${H},(select id from admin_staff_directory(1,'tk_super') where name='돌아온이'),'staff')`), "select $r||' / '||(select count(*) from team_removed_members)||' '||(select string_agg(t.is_home::text, ',' order by t.id) from team_members m join teams t on t.id = m.team_id join staff s on s.id = m.staff_id where s.name = '돌아온이')");
  S('뺀 사람 보기: 우리 팀', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${H},4,'none')`, `select (select string_agg(name,',') from admin_removed(2,'tk_homeAdmin',${H}))||' '||(select count(*) from admin_removed(3,'tk_t2Admin',${T2}))`);
  S('다시 넣기: 우리 팀에서 뺀 사람', 'homeAdmin', `select concat_ws('|',admin_set_member(2,'tk_homeAdmin',${H},4,'none'),admin_restore_member(2,'tk_homeAdmin',${H},4))`, `select ${mem(4)}||' '||(select pin='333333' and mateyou_member_id is not null from staff where id=4)||' '||(select count(*) from team_removed)||(select count(*) from team_removed_members)`);
  S('다시 넣기: 남의 팀에서 뺀 사람', 't2Admin', `select concat_ws('|',(select t_home(false,'x',$q$select admin_set_member(1,'tk_super',${H},4,'none')$q$)),admin_restore_member(3,'tk_t2Admin',${T2},4))`);
  S('다시 넣기: 없는 사람', 't2Admin', `select admin_restore_member(3,'tk_t2Admin',${T2},999999)`); S('다시 넣기: 남의 팀 번호로', 't2Admin', `select concat_ws('|',(select admin_set_member(1,'tk_super',${H},4,'none')),admin_restore_member(3,'tk_t2Admin',${H},4))`); S('뺀 사람 보기: 남의 팀 번호로', 't2Admin', `select count(*) from admin_removed(3,'tk_t2Admin',${H})`); S('뺀 사람 보기: 직원', 'homeStaff', `select count(*) from admin_removed(4,'tk_homeStaff',${H})`);
  const ch = (id, tk) => `select (j->>'via')||(j->>'ask')||(j->>'more')||coalesce((select string_agg(case when (x->>'mine')::boolean then '내' else '' end||(select string_agg(s->>'name', '+') from json_array_elements(x->'stores') s), ',') from json_array_elements(j->'teams') x),'') from (select my_team_choices(${id},'${tk}') j) z`;
  S('물어보기: 처음 온 사람', 'waiting', opened(ch(7, 'my_waiting'))); S('물어보기: 이미 본점', 'homeStaff', opened(ch(4, 'my_homeStaff'))); S('물어보기: 이름 · PIN', 'homeStaff', opened(ch(4, 'tk_homeStaff'))); S('물어보기: 두 팀', 'dual', opened(ch(6, 'my_dual'))); S('물어보기: 가린 팀은 안 나옴', 'homeStaff', ch(4, 'my_homeStaff'));
  S('물어보기: 한 번만', 'homeStaff', `select join_teams(4,'my_homeStaff','{}')::text`, 'select count(*) from team_choices where staff_id=4'); S('메이트유 로그인은 메이트유 세션으로', 'guest', "select t_mateyou('00000000-0000-0000-0000-000000000004')", 'select count(*) from mateyou_sessions'); S('PIN 로그인은 아님', 'guest', "select (token is not null)::text from staff_signin('HMK직원','333333')", 'select count(*) from mateyou_sessions');
  // 두 팀에서 일하는 사람: 같은 날 새 팀 주간과 본점 야간, 두 팀 주간 둘 다 막지 않아요. 한 팀이 표를 고쳐도 다른 팀 근무는 그대로예요
  const both = (...q) => `select ${q.join('||')}`, day6 = `select (select string_agg(workplace, ',' order by workplace) from shifts where staff_id=6 and work_date='2027-01-26')||' 야간 '||coalesce((select string_agg(workplace, ',') from night_members where staff_id=6 and work_date='2027-01-26'),'-')`;
  const addAt = (wp) => `admin_add_shift(1,'tk_super','2027-01-26','${wp}','','',6)::text`;
  S('겸업: 새 팀 주간 + 본점 야간', 'super', both(addAt(X.t2.wp), `admin_add_night_member(1,'tk_super','2027-01-26','${X.home.wp}',6,null)::text`), day6);
  S('겸업: 두 팀 주간', 'super', both(addAt(X.t2.wp), addAt(X.home.wp)), day6); S('겸업: 본점 표에 넣어도 새 팀 근무는 그대로', 'super', both(addAt(X.t2.wp), `admin_set_assignment(1,'tk_super','2027-01-26',6,'${X.home.wp}',true,${X.home.team})::text`), day6);
  S('겸업: 두 팀에 같은 날 희망', 'dual', `select ${[[X.home, '데빌'], [X.t2, X.t2.wp]].map(([t, w]) => `submit_shift(6,'tk_dual','2027-02','[{"qkey":"d:2027-02-11","choice":"${w}"}]'::jsonb,${t.team})::text`).join('||')}`, "select count(*) from submission_answers where staff_id=6 and qkey='d:2027-02-11'");
  add('sp:겸업: 내 근무는 두 팀 것이 함께', 'dual', "select string_agg(distinct workplace, ',') from shift_view where staff_id=6", { 'x-moe-token': 'tk_dual' });
  // 요일별 기본 인원: after.sql 이 두 팀 매장에 똑같이 넣어 둠 (모두 열고 주간 3명, 둘째 매장은 월요일 닫음)
  const plan = (id, tk) => `select string_agg(distinct workplace || ' ' || to_char(work_date,'MM'), ',' order by workplace || ' ' || to_char(work_date,'MM')) from staff_day_plan(${id},'tk_${tk}','2027-01-25','2027-02-05')`;
  for (const [n, id, tk] of [['본점 직원', 4, 'homeStaff'], ['새 팀 직원', 5, 't2Staff'], ['새 팀 관리자', 3, 't2Admin'], ['기다리는 사람', 7, 'waiting']]) S(`기본 인원: ${n}`, tk, plan(id, tk));
  S('빈자리 신청: 두 번', 'homeStaff', `select apply_open_slot(4,'tk_homeStaff','2027-01-19','${X.home.wp}')::text||apply_open_slot(4,'tk_homeStaff','2027-01-19','${X.home.wp}')`);
  S('빈자리 신청: 줄은 하나', 'homeStaff', `select apply_open_slot(4,'tk_homeStaff','2027-01-19','${X.home.wp}')`, "select (select count(*) from shifts where work_date='2027-01-19')||'/'||(select count(*) from auto_slots)||'/'||(select count(*) from slot_applications a join auto_slots s using(shift_id) where applicant_id=4)");
  S('빈자리 신청: 남의 팀', 'homeStaff', `select apply_open_slot(4,'tk_homeStaff','2027-01-19','${X.t2.wp}')`); S('빈자리 신청: 없는 매장', 'homeStaff', "select apply_open_slot(4,'tk_homeStaff','2027-01-19','없는곳')"); S('빈자리 신청: 공개 전 달', 'homeStaff', `select apply_open_slot(4,'tk_homeStaff','2027-02-16','${X.home.wp}')`); S('빈자리 신청: 팀 관리자는 공개 전 달도', 'homeAdmin', `select apply_open_slot(2,'tk_homeAdmin','2027-02-16','${X.home.wp}')::text`, "select count(*) from auto_slots");
  S('신청으로 생긴 줄: 휴무로 했다 풀어도', 'homeAdmin', `select apply_open_slot(2,'tk_homeAdmin','2027-01-19','${X.home.wp}')::text||admin_set_day_off(2,'tk_homeAdmin','2027-01-19','${X.home.wp}',true)::text||admin_set_day_off(2,'tk_homeAdmin','2027-01-19','${X.home.wp}',false)::text`, "select (select count(*) from auto_slots)||'/'||(select count(*) from slot_applications a join auto_slots s using(shift_id))");
  S('쉬는 요일에 넣기', 't2Admin', `select admin_add_shift(3,'tk_t2Admin','2027-01-25','${X.t2.wp2}','','',null)`); S('쉬는 요일을 그날만 열기', 't2Admin', `select admin_set_day_off(3,'tk_t2Admin','2027-01-25','${X.t2.wp2}',false)`, `select open from store_day_plan where work_date='2027-01-25' and workplace='${X.t2.wp2}'`);
  add('sp:쉬는 날: 짜는 중인 달은 근무가 있어도 쉬는 날로만', 'homeStaff', `select count(*) from rest_day_view where work_date='2027-02-22' and workplace='${X.home.wp2}'`, { 'x-moe-token': 'tk_homeStaff' }); add('sp:쉬는 날: 관리자에게는 근무가 있는 날', 'homeAdmin', `select count(*) from rest_day_view where work_date='2027-02-22' and workplace='${X.home.wp2}'`, { 'x-moe-token': 'tk_homeAdmin' });
  // 본점 주소에도 보이기 (after.sql 은 꺼진 채). 켜면 본점 주소의 손님에게도 새 팀의 열린 매장이 보이고, 직원에게는 그대로 나뉘어요
  const guest = `(select string_agg(distinct workplace, ',' order by workplace) from shift_view where work_date='2027-01-13')||'/'||(select count(*) from schedule_status_view where ym='2027-01')||'/'||(select count(*) from shift_view where memo like '%DRAFT')`;
  S('두 주소: 끄면 본점만', 'guest', `select t_home(false, ${lit(X.t2.wp)}, ${lit('select ' + guest)})`); S('두 주소: 켜면 둘 다', 'guest', `select t_home(true, ${lit(X.t2.wp)}, ${lit('select ' + guest)})`);
  add('sp:두 주소: 새 주소에는 새 팀만', 'guest', `select t_home(true, ${lit(X.t2.wp)}, ${lit('select ' + guest)})`, { 'x-moe-team': 'lab' }); add('sp:두 주소: 본점 직원에게는 안 보임', 'homeStaff', `select t_home(true, ${lit(X.t2.wp)}, ${lit('select ' + guest)})`, { 'x-moe-token': 'tk_homeStaff' });
  S('두 주소: 가린 매장은 켜도 안 보임', 'guest', `select t_home(true, '없는곳', ${lit('select ' + guest)})`);
  S('두 주소 켜기', 'super', `select admin_update_team(1,'tk_super',${X.t2.team},'{"on_home":true}')`, `select on_home from teams where id=${X.t2.team}`); S('두 주소: 본점팀에는 없는 값', 'super', `select admin_update_team(1,'tk_super',${X.home.team},'{"on_home":true}')`, `select on_home from teams where id=${X.home.team}`);
  S('줄 없는 달: 지난 달은 보임', 'guest', "select count(*) from shift_view where work_date='2026-12-01'"); S('줄 없는 달: 앞으로의 달', 'guest', "select (select count(*) from shift_view where work_date>='2027-06-01')||(select string_agg(published::text,',') from schedule_status_view where ym='2027-06')||(select count(*) from schedule_status_view where ym='2026-12')");
  S('줄 없던 달 처음 공개: 알림', 'homeAdmin', "select admin_set_published(2,'tk_homeAdmin','2027-06',true)", "select (count(*)>0)::text from staff_notifications where kind='schedule_published' and link->>'ym'='2027-06'");
  S('잠긴 종합 관리자: 메이트유로는 들어옴', 'guest', "select t_locked('총괄','333333','00000000-0000-0000-0000-000000000001')");
  S('첫 팀: PIN 그대로', 'super', `select admin_set_member(1,'tk_super',${X.t2.team},7,'staff')`, "select ($r is null and pin='333333' and not waiting)::text from staff where id=7");
  S('빼면 앞날은 빈 자리, 지난 날은 그대로', 'homeAdmin', `select admin_set_member(2,'tk_homeAdmin',${X.home.team},4,'none')`, "select (select count(*) from shifts where staff_id=4 and work_date>'2027-01-01')||'/'||(select count(*) from shifts where staff_id=4 and work_date<'2026-12-25')||'/'||(select count(*) from staff_sessions where staff_id=4)");
  S('본인 종합 관리자 내리기', 'super', "select admin_set_role(1,'tk_super',1,false)");
  S('옛 화면 제출: 기본 팀만', 'dual', `select submit_shift(6,'tk_dual','2027-02','[{"qkey":"d:2027-02-03","choice":"데빌"}]'::jsonb)`, "select $r||':'||(select string_agg(t.is_home||a.qkey||a.choice,',' order by t.id,a.qkey) from submission_answers a join teams t on t.id=a.team_id where staff_id=6 and ym='2027-02')||':'||my_submission(6,'tk_dual','2027-02')::text");
  S('옛 화면 제출: 다른 팀 매장 섞임', 'dual', `select submit_shift(6,'tk_dual','2027-02','[{"qkey":"d:2027-02-03","choice":"${X.t2.wp}"}]'::jsonb)`);
  S('새 팀 제출 열기: 공개되지 않음', 't2Admin', "select admin_set_submit_open(3,'tk_t2Admin','2027-05',true)", `select (select published from team_months where team_id=${X.t2.team} and ym='2027-05')::text||(select count(*) from schedule_status where ym='2027-05')`);
  S('본점 지난 달 제출 열기: 공개인 채', 'homeAdmin', "select admin_set_submit_open(2,'tk_homeAdmin','2026-11',true)", "select published from schedule_status where ym='2026-11'");
  S('본점 제출 열기: 공개되지 않음, 옛 표에도', 'homeAdmin', "select admin_set_submit_open(2,'tk_homeAdmin','2027-05',true)", `select (select published from team_months where team_id=${X.home.team} and ym='2027-05')::text||(select published||','||submit_open from schedule_status where ym='2027-05')`);
  S('새 팀 공개: 알림은 새 팀에만', 't2Admin', "select admin_set_published(3,'tk_t2Admin','2027-02',true)", "select (select string_agg(distinct s.name, ',' order by s.name) from staff_notifications n join staff s on s.id=n.staff_id where n.kind='schedule_published' and n.link->>'ym'='2027-02')||(select count(*) from schedule_status where ym='2027-02' and published)");
  S('주소 없이 열기', 'super', `select admin_update_team(1,'tk_super',${X.t2.team},'{"slug":""}')::text||admin_set_store_hidden(1,'tk_super','${X.t2.wp}',false)::text`);
  S('주소 있으면 열림', 't2Admin', `select admin_set_store_hidden(3,'tk_t2Admin','${X.t2.wp}',false)`, `select hidden::text||(select count(*) from guest_team('lab')) from stores where name='${X.t2.wp}'`);
  for (const w of ['staff', 'v2', 'api', 'A b', 'x']) S(`막힌 주소 ${w}`, 'super', `select admin_update_team(1,'tk_super',${X.t2.team},'${JSON.stringify({ slug: w })}')`);
  S('자료 있는 매장의 팀 바꾸기', 'super', `select admin_set_store_team(1,'tk_super','${X.t2.wp}',${X.home.team})`);
  S('안 연 주소', 'guest', "select count(*) from guest_team('lab')"); S('없는 주소', 'guest', "select count(*) from guest_team('nope')");
  S('없는 이름 로그인', 'guest', "select err from staff_signin('없는이름','123456')"); S('틀린 PIN', 'guest', "select err from staff_signin('HMK직원','000000')");
  S('휴무 복구가 다른 팀 근무를 보지 않음', 'homeAdmin', `select admin_set_day_off(2,'tk_homeAdmin','2027-01-20','${X.home.wp}',true)::text||admin_set_day_off(2,'tk_homeAdmin','2027-01-20','${X.home.wp}',false)::text`, `select count(*) from shifts where work_date='2027-01-20' and workplace='${X.home.wp}' and staff_id=6`);
  S('표로 비우기: 우리 팀만', 'homeAdmin', "select admin_set_assignment(2,'tk_homeAdmin','2027-01-20',6,null,true)", "select string_agg(workplace,',' order by workplace) from shifts where staff_id=6 and work_date='2027-01-20'");
  S('겹치는 날: 어디인지 없음', 'homeAdmin', `select string_agg(x::text,' ') from admin_busy(2,'tk_homeAdmin',null,'2027-01-20','2027-01-20') x`);
  return c;
}
const CASES = buildCases();

// only: 이 함수나 뷰와 관련된 것만 (문지기를 뺀 시험용)
async function suite(db, par = 4, only = null) {
  const mine = k => !only || (only === 'views' && k.startsWith('view:')) || k.startsWith(only + '|') || k.startsWith('view:' + only + '|') || k.startsWith('sp:');
  // 여러 연결로 나눠서. 같은 DB 에서 같이 돌면 서로 잠금을 기다리다 교착이 나니 연결마다 복사본을 써요
  const dbs = Array.from({ length: par }, (_, i) => par === 1 ? db : `${db}_p${i}`);
  if (par > 1) for (const d of dbs) { psql('postgres', `drop database if exists ${d} with (force);`); psql('postgres', `create database ${d} template ${db};`); }
  const parts = Array.from({ length: par }, (_, i) => CASES.filter(c => mine(c[0])).filter((_, k) => k % par === i));
  const outs = await Promise.all(parts.map((p, i) => psqlP(dbs[i], `select json_agg(json_build_object('k',c.k,'r',t_run(c.s,c.h,c.c))) from (values ${p.map(([k, r, s, h, q]) => `(${lit(k)},${lit(r)},${lit(s)},${lit(h)},${lit(q)}::text)`).join(',\n')}) c(k,r,s,h,c);`)));
  const R = Object.fromEntries(outs.flatMap(o => JSON.parse(o)).map(x => [x.k, x.r]));
  if (par > 1) for (const d of dbs) psql('postgres', `drop database if exists ${d} with (force);`);
  const F = []; let n = 0; const ok = (name, cond, x = '') => { n++; if (!cond) F.push(name + (x === '' ? '' : ' → ' + String(x).slice(0, 160))); };
  const fp0 = JSON.parse(psql(db, 'select t_fp()'));
  const MARK = { home: 'HMK', t2: 'TMK' };
  for (const fn of Object.keys(A)) if (mine(fn + '|')) for (const role of Object.keys(ID)) {
    const kind = REG.functions[fn], none = R[`${fn}|${role}|none`];
    for (const t of ['home', 't2']) {
      const r = R[`${fn}|${role}|${t}`], nm = `${fn} ${role} ${t}`, other = t === 'home' ? 't2' : 'home';
      const can = kind === 'super' ? role === 'super' : ['store', 'row', 'team', 'person'].includes(kind) ? ADMIN[role].includes(t) : ['sees', 'myteam'].includes(kind) ? MEMBER[role].includes(t) : null;
      const outside = role === 'super' && t === 't2';   // 종합 관리자도 자기가 속하지 않은 팀의 제출 · 대타는 대신 못 해요
      // 답 어디에도 내가 못 보는 팀의 표식이 없어야
      for (const q of ['home', 't2']) if (!MEMBER[role].includes(q)) { ok(`${nm}: ${q} 표식`, !(r.v || '').includes(MARK[q]) && !(r.e || '').includes(MARK[q]), r.v || r.e); ok(`${nm}: ${q} 자료 그대로`, r.fp[q] === fp0[q]); }
      if (can === false || (outside && kind === 'myteam')) ok(`${nm}: 없는 것과 같은 답`, r.v === none.v && r.e === none.e, `${r.v ?? r.e} / ${none.v ?? none.e}`);
      if (fn.startsWith('admin_') && role !== 'super') { if (!ADMIN[role].length) ok(`${nm}: 관리자 아님`, r.e === '관리자만 가능합니다', r.e ?? r.v); else if (kind === 'super') ok(`${nm}: 종합만`, r.e === '종합 관리자에게 문의해 주세요', r.e ?? r.v); }
      if (can === true && A[fn].w && !(outside && (kind === 'myteam' || fn === 'accept_sub'))) { ok(`${nm}: 됨`, !r.e, r.e); ok(`${nm}: 바뀜`, r.fp[t] !== fp0[t]); }
      if (can !== null && ADMIN[role].length && role !== 'super' && fn.startsWith('admin_')) ok(`${nm}: 다른 팀은 그대로`, r.fp[other] === fp0[other] || ADMIN[role].includes(other));
      if (role === 'waiting') ok(`${nm}: 팀 없는 사람은 못 바꿈`, r.fp.home === fp0.home && r.fp.t2 === fp0.t2);
    }
  }
  const sees = { guest: [], guestT2: [], guestBad: [], dead: [], ...MEMBER };
  for (const v of [...Object.keys(REG.views), 'staff_directory']) if (mine('view:' + v + '|')) for (const r of Object.keys(sees)) {
    const x = R[`view:${v}|${r}|`], s = x.v || '', pub = ['guest', 'dead'].includes(r) && !['application_view', 'swap_view', 'swap_comment_view', 'submission_night_view', 'submission_answer_view', 'staff_directory'].includes(v) ? ['home'] : [];
    const may = sees[r].length ? sees[r] : pub;
    ok(`뷰 ${v} ${r}: 오류 없음`, !x.e, x.e);
    for (const t of ['home', 't2']) { if (!may.includes(t)) ok(`뷰 ${v} ${r}: ${t} 표식 없음`, !s.includes(MARK[t]) && !s.includes(`"team_id": ${X[t].team}`) && !(t === 't2' && s.includes(X.t2.wp)), s.slice(Math.max(0, s.indexOf(MARK[t]) - 40), s.indexOf(MARK[t]) + 60)); }
    if (v === 'schedule_status_view') { const ym = [...s.matchAll(/"ym": "([\d-]+)"/g)].map(m => m[1]); ok(`뷰 ${v} ${r}: 달마다 한 줄`, new Set(ym).size === ym.length, ym.join()); }
    // 공개 전 달은 그 팀 관리자만
    if (!['store_view', 'team_view', 'staff_directory', 'schedule_status_view', 'team_month_view', 'swap_view', 'swap_comment_view', 'submission_night_view'].includes(v)) for (const t of ['home', 't2']) if (!(ADMIN[r] || []).includes(t)) ok(`뷰 ${v} ${r}: ${t} 공개 전 없음`, !s.includes(MARK[t] + 'DRAFT'), s.slice(0, 80));
    // 보여야 하는 사람에게는 보여야
    const must = v === 'submission_answer_view' ? ADMIN[r] || [] : r === 'waiting' ? [] : may;
    for (const t of must) ok(`뷰 ${v} ${r}: ${t} 보임`, v.includes('status') || v === 'team_month_view' ? s.includes('2027') : v === 'night_view' || v === 'closure_view' || v === 'week_store_view' ? s.includes(T[t].wp) : v === 'rest_day_view' ? s.includes(`"${T[t].wp2}"`) : v === 'store_view' || v === 'team_view' ? s.length > 5 : s.includes(MARK[t]), s.slice(0, 100));
  }
  const sp = k => R['sp:' + k], same = (a, b) => ok(`${a} = ${b}`, sp(a).e && sp(a).e === sp(b).e, `${sp(a).e ?? sp(a).v} / ${sp(b).e ?? sp(b).v}`);
  for (const w of ['넣기', '바꿔 넣기', '야간', '희망']) same(`남의 팀 사람 ${w}`, `없는 사람 ${w}`);
  same('남의 팀으로 옮기기', '없는 곳으로 옮기기'); same('팀 관리자가 남의 팀 사람 넣기', '팀 관리자가 없는 사람 넣기'); same('팀 관리자가 팀에서 빠진 사람 넣기', '팀 관리자가 없는 사람 넣기');
  ok('남의 팀 이름으로 추가', sp('남의 팀 이름으로 추가').e === '쓸 수 없는 이름이에요', sp('남의 팀 이름으로 추가').e);
  for (const k of Object.keys(R).filter(k => /^sp:(admin_(reset_pin|unlock_staff|set_pin) |팀 관리자가 (종합|관리자))/.test(k))) ok(k, R[k].e === '종합 관리자에게 문의해 주세요', R[k].e ?? R[k].v);
  const eq = (k, v) => { const x = sp(k), g = x.c ?? x.v; ok(k, g === v && !x.e, x.e ?? g); }, er = (k, e) => ok(k, sp(k).e === e, sp(k).e ?? sp(k).v);
  eq('두 번째 팀: 새 PIN 과 로그아웃', 'true 없음/false/true'); eq('넣기 전에는 붙여 둔 메이트유로 들어와짐', 'HMK사람/true/false'); eq('빠졌던 사람을 새 팀에: 새 PIN', 'true'); eq('종합 관리자로 올리면 새 PIN', 'true 없음/false/true'); eq('이미 종합이면 그대로', 'true'); eq('팀 관리자가 되면 새 PIN', 'true'); eq('관리자에서 직원으로: 그대로', 'true');
  for (const k of ['두 번 넣기', '두 번 넣기: 한쪽만 시간', '야간 두 번']) er(k, '1월 12일 데빌에 이미 들어가 있어요' + (k === '야간 두 번' ? '' : '. 나눠 서면 두 근무의 시작 시간을 모두 적어 주세요')); er('두 번 넣기: 같은 시간', '1월 12일 데빌에 이미 들어가 있어요'); eq('나눠 서기', '2'); eq('겹친 날의 휴무 풀기', '2');
  eq('야간 문항을 못 받은 화면의 재제출', `d:2027-02-09데빌,n:${X.home.nq}가능`); eq('야간 답을 지우고 재제출', 'd:2027-02-09데빌');
  eq('로고 저장, 다른 칸만 고치면 그대로', 'https://izpotztbvjazfvcntqyh.supabase.co/storage/v1/object/public/avatars/3-17.jpg3층'); eq('로고 지우기', '없음'); er('남의 주소 로고', '로고 주소가 올바르지 않아요');
  eq('팀 고르기: 처음 온 사람이 둘 다', `truestaff,falsestaff 기다림 false | HMK관리 ${X.home.team},HMK관리둘 ${X.home.team},TMK관리 ${X.t2.team},총괄 ${X.home.team},총괄 ${X.t2.team}`); eq('팀 고르기: 이미 본점인 사람이 더하기', `{${X.t2.team}} truestaff,falsestaff true 2`); eq('팀 고르기: 관리자 역할은 그대로', 'trueadmin,falsestaff');
  for (const k of ['이름 · PIN 세션', '남의 번호', '없는 토큰']) er(`팀 고르기 막힘: ${k}`, '메이트유로 다시 로그인해 주세요'); for (const k of ['가린 팀', '없는 팀', '빈 칸', '되는 팀과 섞음']) er(`팀 고르기 막힘: ${k}`, '고를 수 없는 팀이에요'); er('팀 고르기 막힘: 아무것도 안 고름', '팀을 골라 주세요');
  for (const k of Object.keys(R).filter(k => k.startsWith('sp:팀 고르기 막힘'))) ok(k + ': 그대로', R[k].c === 'truestaff', R[k].c);
  eq('팀 고르기: 뺀 것이 적힘', '4'); eq('팀 고르기: 빼면 적고 다시 넣으면 지움', '0truestaff'); eq('팀 고르기: 직원을 지우면 안 적힘', '0');
  eq('다시 가입: 뺀 적 없는 새 사람', '본점,새 팀 기다림 false'); for (const k of ['삭제한 직원', '한 팀에서 뺀 뒤 삭제한 직원', '두 팀에서 삭제한 직원', '연결이 풀린 뒤에 삭제']) eq('다시 가입: ' + k, /두 팀|한 팀/.test(k) ? '없음 기다림 true' : '새 팀 기다림 false');
  for (const k of ['뺀 뒤 본인이 PIN 을 바꿈', '뺀 뒤 PIN 초기화', '연결이 풀린 뒤에 뺌']) eq('다시 가입: ' + k, '새 팀 기다림 false'); eq('다시 가입: 관리자가 새 계정을 넣으면 표시가 지워짐', '새 팀 기다림 false / 0 true,false');
  eq('뺀 사람 보기: 우리 팀', 'HMK직원 0'); eq('다시 넣기: 우리 팀에서 뺀 사람', 'truestaff true 00'); for (const k of ['남의 팀에서 뺀 사람', '없는 사람']) er('다시 넣기: ' + k, '직원을 찾을 수 없습니다'); for (const k of ['다시 넣기: 남의 팀 번호로', '뺀 사람 보기: 남의 팀 번호로']) er(k, '팀을 찾을 수 없습니다'); er('뺀 사람 보기: 직원', '관리자만 가능합니다');
  eq('물어보기: 처음 온 사람', `truetruetrue데빌+메이드+마츠리,${X.t2.wp}`); eq('물어보기: 이미 본점', `truetruetrue내데빌+메이드+마츠리,${X.t2.wp}`); eq('물어보기: 이름 · PIN', 'falsefalsetrue내데빌+메이드+마츠리'); ok('물어보기: 두 팀', /^truefalsefalse내/.test(sp('물어보기: 두 팀').v || ''), sp('물어보기: 두 팀').v ?? sp('물어보기: 두 팀').e); eq('물어보기: 가린 팀은 안 나옴', 'truefalsefalse내데빌+메이드+마츠리');
  eq('물어보기: 한 번만', '1'); eq('메이트유 로그인은 메이트유 세션으로', '5'); eq('PIN 로그인은 아님', '4');
  eq('겸업: 새 팀 주간 + 본점 야간', `${X.t2.wp} 야간 ${X.home.wp}`); for (const k of ['두 팀 주간', '본점 표에 넣어도 새 팀 근무는 그대로']) eq(`겸업: ${k}`, `${X.home.wp},${X.t2.wp} 야간 -`); eq('겸업: 두 팀에 같은 날 희망', '2'); eq('겸업: 내 근무는 두 팀 것이 함께', `${X.home.wp},${X.t2.wp}`);
  eq('기본 인원: 본점 직원', '데빌 01'); eq('기본 인원: 새 팀 직원', `${X.t2.wp} 01`); eq('기본 인원: 새 팀 관리자', `${X.t2.wp} 01,${X.t2.wp} 02`); ok('기본 인원: 기다리는 사람', !sp('기본 인원: 기다리는 사람').v && !sp('기본 인원: 기다리는 사람').e);
  eq('빈자리 신청: 줄은 하나', '1/1/1'); er('빈자리 신청: 두 번', '이미 신청했어요'); for (const k of ['남의 팀', '없는 매장', '공개 전 달']) er(`빈자리 신청: ${k}`, '근무를 찾을 수 없습니다'); eq('빈자리 신청: 팀 관리자는 공개 전 달도', '1');
  eq('신청으로 생긴 줄: 휴무로 했다 풀어도', '1/1');
  er('쉬는 요일에 넣기', `1월 25일은 ${X.t2.wp2} 쉬는 요일이에요`); eq('쉬는 요일을 그날만 열기', 'true'); eq('쉬는 날: 짜는 중인 달은 근무가 있어도 쉬는 날로만', '1'); eq('쉬는 날: 관리자에게는 근무가 있는 날', '0');
  eq('두 주소: 끄면 본점만', '데빌/1/0'); eq('두 주소: 켜면 둘 다', `데빌,${X.t2.wp}/1/0`); eq('두 주소: 새 주소에는 새 팀만', `${X.t2.wp}/1/0`); eq('두 주소: 본점 직원에게는 안 보임', '데빌/1/0'); eq('두 주소: 가린 매장은 켜도 안 보임', '데빌/1/0'); eq('두 주소 켜기', 'true'); eq('두 주소: 본점팀에는 없는 값', 'false');
  eq('줄 없는 달: 지난 달은 보임', '1'); eq('줄 없는 달: 앞으로의 달', '0false0'); eq('줄 없던 달 처음 공개: 알림', 'true'); eq('본점 지난 달 제출 열기: 공개인 채', 'true');
  eq('잠긴 종합 관리자: 메이트유로는 들어옴', 'true|계정이 잠겼어요. 관리자에게 문의하세요.|총괄/true/false'); eq('첫 팀: PIN 그대로', 'true'); eq('빼면 앞날은 빈 자리, 지난 날은 그대로', '0/1/0'); er('본인 종합 관리자 내리기', '본인 권한은 내릴 수 없어요');
  eq('옛 화면 제출: 기본 팀만', `1:trued:2027-02-03데빌,falsed:2027-02-03${X.t2.wp}:[{"qkey" : "d:2027-02-03", "choice" : "데빌"}]`); er('옛 화면 제출: 다른 팀 매장 섞임', '화면을 새로고침한 뒤 다시 제출해 주세요');
  eq('새 팀 제출 열기: 공개되지 않음', 'false0'); eq('본점 제출 열기: 공개되지 않음, 옛 표에도', 'falsefalse,true'); { const g = sp('새 팀 공개: 알림은 새 팀에만').c || ''; ok('새 팀 공개: 알림은 새 팀에만', /TMK/.test(g) && !/HMK/.test(g) && /0$/.test(g), g); }
  er('남의 팀 빈 자리로 옮기기', '근무지가 올바르지 않습니다'); eq('남의 팀 근무 가져오기', X.t2.wp); er('종합 관리자도 그 팀 사람이 아니면 못 옮김', '직원을 찾을 수 없습니다'); er('남의 팀 표 비우기', '팀을 찾을 수 없습니다'); er('그 팀 사람이 아니면 대타 못 들어감', '이 팀 직원만 대신 들어갈 수 있어요');
  er('빠진 사람의 신청 수락', '직원을 찾을 수 없습니다'); er('남의 대타 글 내리기', '본인 요청만 취소할 수 있어요'); er('남의 댓글 지우기', '본인 댓글만 지울 수 있어요'); er('빠진 사람의 주간 시간', '내 근무만, 오늘부터 바꿀 수 있어요'); er('빠진 사람의 야간 시간', '내 근무만, 오늘부터 바꿀 수 있어요');
  eq('다른 팀 알림은 읽음 수에 안 듦', '0'); eq('직원의 부족 표시', '(2027-01-13,데빌)'); eq('직원의 부족 표시: 공개 전', '0'); eq('관리자의 부족 표시: 공개 전', '1');
  er('주소 없이 열기', '새 주소를 만든 뒤에 열 수 있어요'); eq('주소 있으면 열림', 'false1'); for (const w of ['staff', 'v2', 'api', 'A b', 'x']) er(`막힌 주소 ${w}`, '쓸 수 없는 글자가 있어요'); er('자료 있는 매장의 팀 바꾸기', '근무나 제출이 있는 매장은 팀을 바꿀 수 없어요');
  eq('안 연 주소', '0'); eq('없는 주소', '0'); ok('없는 이름 = 틀린 PIN', sp('없는 이름 로그인').v === sp('틀린 PIN').v && !!sp('틀린 PIN').v, sp('없는 이름 로그인').v); eq('휴무 복구가 다른 팀 근무를 보지 않음', '1'); eq('표로 비우기: 우리 팀만', X.t2.wp); eq('겹치는 날: 어디인지 없음', '(6,2027-01-20)');
  return { n, F };
}
function registry(db, quick = false) {
  const F = []; const j = JSON.parse(psql(db, `select json_build_object('f',(select json_agg(json_build_object('n',p.proname,'d',pg_get_functiondef(p.oid),'a',has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))) from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proname !~ '^t_'),
   'v',(select json_agg(json_build_object('n',c.relname,'d',pg_get_viewdef(c.oid),'o',c.reloptions,'w',has_table_privilege('anon',c.oid,'insert') or has_table_privilege('anon',c.oid,'update') or has_table_privilege('anon',c.oid,'delete') or has_table_privilege('authenticated',c.oid,'update'))) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('v','m')),
   't',(select json_agg(c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and not c.relrowsecurity and c.relname !~ '^t_'))`));
  const NEED = { store: /_need_store\(|_can_store\(/, row: /_can_store\(/, team: /_admin_team\(/, person: /_need_person\(/, admin: /_need_admin\(/, super: /_need_super\(/, sees: /_sees_store\(/, myteam: /_my_team\(/, teams: /_req_teams\(/, self: /_verify\(/, mateyou: /_mateyou_verify\(/ };
  const MAY = new Set(['_admin_team', '_any_admin', '_can_store', '_default_team', '_need_person', '_need_super', '_sees_store', '_req_teams', 'admin_add_staff', 'admin_set_member', 'admin_staff_directory', 'admin_set_role', 'my_profile', 'staff_directory', 'staff_signin', 'mateyou_signin', 'mateyou_claim', 'mateyou_link', 'mateyou_join', '_mateyou_resolve', 'my_team_choices', 'join_teams']);
  for (const f of j.f) { const k = REG.functions[f.n];
    if (!k) { F.push(`함수 ${f.n}: registry.json 에 종류가 없어요`); continue; }
    if (k === 'inner' && f.a) F.push(`함수 ${f.n}: 안에서만 써야 하는데 밖에서 부를 수 있어요`); if (k !== 'inner' && !f.a) F.push(`함수 ${f.n}: 밖에서 못 불러요`);
    if (NEED[k] && !NEED[k].test(f.d)) F.push(`함수 ${f.n}: ${k} 문지기가 없어요`); if (/is_admin/.test(f.d) && !MAY.has(f.n)) F.push(`함수 ${f.n}: 문지기 밖에서 is_admin 을 봐요`); if (!/search_path/i.test(f.d) && /security definer/i.test(f.d)) F.push(`함수 ${f.n}: search_path 가 없어요`);
  }
  for (const n of Object.keys(REG.functions)) if (!j.f.some(f => f.n === n)) F.push(`함수 ${n}: registry.json 에만 있어요`);
  for (const v of j.v) { const k = REG.views[v.n]; if (!k) { F.push(`뷰 ${v.n}: registry.json 에 종류가 없어요`); continue; } if (!(k === 'scope' ? /_req_scope\(/ : /_req_teams\(/).test(v.d)) F.push(`뷰 ${v.n}: ${k} 를 안 봐요`); if (!(v.o || []).includes('security_barrier=true')) F.push(`뷰 ${v.n}: security_barrier 가 없어요`); if (v.w) F.push(`뷰 ${v.n}: 밖에서 쓸 수 있어요`); }
  for (const t of j.t || []) F.push(`표 ${t}: RLS 가 꺼져 있어요`);
  if (!quick) for (const [n, k] of Object.entries(REG.functions)) if (!['inner', 'open', 'login', 'teams'].includes(k) && !A[n] && !['set_my_avatar', 'set_my_instagram', 'set_my_pin', 'use_mateyou_avatar', 'save_push_subscription'].includes(n)) F.push(`함수 ${n}: 역할 표에 부르는 법이 없어요`);
  return F;
}

// ── 돌리기 ──
let bad = 0; const show = (t, n, F) => { console.log(`${F.length ? '실패' : '통과'}  ${t} ${n}건${F.length ? `, 실패 ${F.length}` : ''}`); F.slice(0, 25).forEach(x => console.log('   - ' + x)); bad += F.length; };
{ const F = []; if (before !== after) F.push(`줄 수 ${before} → ${after}`); if (JSON.stringify(migrated.two) !== JSON.stringify(['TMK직원', '두팀'])) F.push('새 팀에 든 사람 ' + migrated.two); if (JSON.stringify(migrated.admins) !== JSON.stringify(['총괄'])) F.push('관리자 ' + migrated.admins); if (migrated.t2ans !== 1) F.push('새 팀 답 ' + migrated.t2ans); if (open0 !== open1 || !open1.includes('시험점')) F.push(`열린 매장이 손님에게 달라짐 ${open0} → ${open1}`); if (JSON.stringify(opened) !== JSON.stringify({ slug: 'lab', on: true, jan: ['2027-01truefalse', '2027-02falsetrue'], ans: 1, in: 0 })) F.push('열린 매장 이어받기 ' + JSON.stringify(opened));
  show('처음 넣기', 6, F); }
show('목록 대조', Object.keys(REG.functions).length + Object.keys(REG.views).length, registry('teams_reg'));
{ const r = await suite('teams_tpl'); show('역할 표와 표식', r.n, r.F); }
if (process.argv.includes('--mutate') && !bad) {
  const defs = JSON.parse(psql('teams_tpl', `select json_agg(json_build_object('n',n,'d',d)) from (select 'f:'||p.proname n, pg_get_functiondef(p.oid) d from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proname !~ '^t_' union all select 'v:'||viewname, 'create or replace view public.'||viewname||' with (security_barrier=true) as '||definition from pg_views where schemaname='public') x`));
  const RULE = [[/_need_store\(p_admin_id, p_pin, \w+\)/g, '_need_admin(p_admin_id, p_pin)', '_need_store'], [/_need_person\(p_admin_id, p_pin, p_target_id\)/g, '_need_admin(p_admin_id, p_pin)', '_need_person'], [/_need_super\(p_admin_id, p_pin\)/g, '_need_admin(p_admin_id, p_pin)', '_need_super'],
    [/_can_store\(v, [\w.]+\)/g, 'true', '_can_store'], [/_sees_store\(\w+, [\w.]+(\s*->>\s*'workplace'(::text)?)?\)/g, 'true', '_sees_store'], [/_works_at\([\w.]+, [\w.]+\)/g, 'true', '_works_at'], [/:= _admin_team\(v, p_team\)/g, ':= coalesce(p_team, 1)', '_admin_team'], [/:= _my_team\(v, p_team\)/g, ':= coalesce(p_team, 1)', '_my_team'],
    [/_req_scope\(\) g\([^)]*\)/g, '(select s.name, s.team_id, true, true, true from stores s) g(name, team_id, adm, signed, month_default_public)', '_req_scope'], [/_req_teams\(\) g\([^)]*\)/g, '(select t.id, true, true, null::bigint, true from teams t) g(team_id, adm, signed, staff_id, is_default)', '_req_teams'], [/_req_teams\(\) g(?!\()/g, '(select t.id team_id, true adm, true signed, null::bigint staff_id, true is_default from teams t) g', '_req_teams']];
  const SAME = new Set(['f:my_submission _my_team']);   // 빼도 본인 답만 읽어서 다른 팀 것이 나오지 않아요
  const M = []; for (const d of defs) { if (REG.functions[d.n.slice(2)] === 'inner') continue; /* 밖에서 못 불러요 */ for (const [re, to, g] of RULE) { const l = [...d.d.matchAll(re)]; l.forEach((m, i) => { let c = 0; const n = `${d.n} ${g}${l.length > 1 ? ' #' + (i + 1) : ''}`; if (!SAME.has(n)) M.push({ n, sql: d.d.replace(re, x => c++ === i ? to : x) }); }); } }
  // 문지기는 아니지만 빠지면 새는 줄
  for (const [n, a, b] of [['join_teams', '_mateyou_verify(', '_verify('], ['join_teams', "'staff', v.id)", "'admin', v.id)"], ['join_teams', 'or x not in (select _pick_teams(v.id))', ''], ['_pick_teams', 'and not s.hidden', ''], ['_pick_teams', 'where r.team_id = t.id and h.staff_id = p_staff_id', 'where false'], ['_team_removed', 'from mateyou_members h where h.staff_id = old.staff_id', 'from mateyou_members h where false'], ['_staff_deleted', 'union select team_id from team_removed where staff_id = old.id', ''], ['_staff_deleted', 'select team_id from team_members where staff_id = old.id union', ''], ['admin_restore_member', 'team_id = t and staff_id = p_staff_id) then', 'staff_id = p_staff_id) then'], ['_mateyou_session', 'insert into mateyou_sessions(token_hash) values (_token_hash(tk));', ''], ['staff_day_plan', '_store_month(p.workplace, p.work_date)', 'true'], ['apply_open_slot', '_store_month(p_workplace, p_date)', 'true'], ['_req_teams', 't.is_home or t.on_home', 't.is_home'], ['_req_teams', 'sl is not null or t.is_home', 'true'], ['_fresh_login', 'delete from push_subscriptions where staff_id = p_target;', ''], ['admin_set_member', "p_role = 'admin' and cur <> 'admin'", 'false'], ['submit_shift', "a.qkey not like 'n:%' or", 'true or'], ['submit_shift', "a.qkey not like 'n:%' or exists", "a.qkey not like 'n:%' or not exists"],
    ['admin_set_submit_open', 'and p_ym <= _open_until()', ''], ['admin_set_published', 'and p_ym <= _open_until()', ''], ['_shift_once', 'if dup then', 'if false then'], ['_shift_once', 'closure_shift_backup b where b.shift_id = new.id', 'closure_shift_backup b where false'],
    ['admin_set_member', 'not s.waiting', 'exists (select 1 from team_members where staff_id = p_target_id and team_id <> t)'], ['admin_set_member', 'not s.waiting', 'false'], ['admin_set_role', 'then _fresh_login(p_target_id) end', 'then null end'],
    ['_fresh_login', 'mateyou_member_id = null', 'mateyou_member_id = mateyou_member_id'], ['_fresh_login', 'delete from staff_sessions where staff_id = p_target;', '']]) { const d = defs.find(x => x.n === 'f:' + n).d; if (d.split(a).length !== 2) throw new Error(`${n}: ${a}`); M.push({ n: `f:${n} ${a.slice(0, 24)}→${b.slice(0, 12)}`, sql: d.replace(a, b) }); }
  const W = 6, miss = [], broke = []; let i = 0;
  await Promise.all(Array.from({ length: W }, async (_, w) => { const db = 'teams_m' + w; while (i < M.length) { const m = M[i++]; psql('postgres', `drop database if exists ${db} with (force);`); psql('postgres', `create database ${db} template teams_tpl;`); try { await psqlP(db, m.sql); } catch (e) { broke.push(m.n + ' ' + e.message.slice(0, 90)); continue; } try { const r = await suite(db, 1, m.n.startsWith('f:_req') ? 'views' : m.n.split(' ')[0].slice(2)); if (!r.F.length) miss.push(m.n); } catch (e) { /* 시험이 멈춘 것도 잡은 것 */ } } psql('postgres', `drop database if exists ${db} with (force);`); }));
  show('시험의 시험: 문지기를 하나씩 뺌', M.length, [...miss.map(x => '못 잡음: ' + x), ...broke.map(x => '못 바꿈: ' + x)]);
}
console.log(bad ? `실패 ${bad}` : '모두 통과'); done(bad ? 1 : 0);
