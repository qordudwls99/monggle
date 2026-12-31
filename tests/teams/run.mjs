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
// 관리 화면 SQL: 넣고 되돌리면 정의 · 권한이 글자까지 앞과 같아야 해요. 넣은 뒤 팀 나누기를 다시 돌리면 멈춰야 해요 (기록이 조용히 빠지지 않게)
const DEFS = `select md5(string_agg(x, E'\\n' order by x)) || '/' || count(*) from (select pg_get_functiondef(p.oid) || coalesce(array_to_string(array(select a::text from unnest(p.proacl) a order by 1), ','), '-') x from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'
  union all select c.relname || pg_get_viewdef(c.oid) || coalesce(array_to_string(array(select a::text from unnest(c.relacl) a order by 1), ','), '-') || c.reloptions::text from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='v'
  union all select pg_get_triggerdef(g.oid) from pg_trigger g join pg_class c on c.oid=g.tgrelid where c.relnamespace='public'::regnamespace and not g.tgisinternal) z`;
const adm = { d0: psql('teams_tpl', DEFS).trim() };
psql('teams_tpl', sqlFile('supabase-v2-admin.sql')); adm.d1 = psql('teams_tpl', DEFS).trim(); psql('teams_tpl', sqlFile('supabase-v2-admin.sql')); adm.d2 = psql('teams_tpl', DEFS).trim();
try { psql('teams_tpl', sqlFile('supabase-v2-teams.sql')); adm.again = '돌아감'; } catch (e) { adm.again = /cannot drop columns from view/.test(String(e.stderr || e.message)) ? '멈춤' : String(e.stderr || e.message).slice(0, 200); } adm.d3 = psql('teams_tpl', DEFS).trim();
psql('teams_tpl', sqlFile('supabase-v2-admin-rollback.sql')); adm.back = psql('teams_tpl', DEFS).trim(); psql('teams_tpl', sqlFile('supabase-v2-admin.sql')); adm.d4 = psql('teams_tpl', DEFS).trim();
// 이벤트의 원본 SQL: 같은 규칙
const ev = { d0: adm.d4 }, evPut = (f, k) => { psql('teams_tpl', sqlFile(`supabase-v2-event-source${f}.sql`)); ev[k] = psql('teams_tpl', DEFS).trim(); };
evPut('', 'd1'); evPut('', 'd2'); evPut('-rollback', 'back'); evPut('-rollback', 'back2'); evPut('', 'd3'); ev.moved = psql('teams_tpl', "select string_agg(to_char(work_date,'MMDD')||workplace||event, ',' order by work_date, workplace) from day_events").trim();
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
  admin_set_assignments: { w: 1, a: t => [t.team, [{ d: D, s: t.person, w: t.wp }]] }, admin_set_submit_until: { w: 1, a: t => ['2027-03', '2027-02-20', t.team] }, admin_send_notice: { a: t => [t.team, '회의', null] }, admin_log: { a: t => [t.team, null, 50] },
  admin_add_team: { a: () => ['새팀이름'] }, admin_add_store: { w: 1, a: t => [t.team, '새매장'] }, admin_delete_store: { a: t => [t.wp2] },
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
const argSql = (fn, l) => l.map(v => Array.isArray(v) && ['submit_shift', 'admin_set_store_week', 'admin_set_assignments'].includes(fn) ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : lit(J(v))).join(',');
const call = (fn, role, t) => `${fn}(${ID[role]},'tk_${role}'${A[fn].a(T[t]).length ? ',' + argSql(fn, A[fn].a(T[t])) : ''})`;

const UNDOS = ['move', 'drop', 'free', 'back', 'ndrop', 'nfree'];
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
  // 팀이나 역할이 바뀌어도 PIN · 로그인 · 메이트유 · 푸시는 그대로 (대표님 2026-12-31)
  const login = (id, x = "''") => `select ($r is null)::text||(select md5(pin||coalesce(pin_temp,false)||coalesce(mateyou_member_id::text,'')||coalesce(mateyou_pin_tag,'')||(select count(*) from staff_sessions where staff_id=${id})||(select count(*) from push_subscriptions where staff_id=${id})) from staff where id=${id})||${x}`, HP = X.home.person;
  S('로그인 10 앞', 'guest', 'select null', login(HP)); S('로그인 9 앞', 'guest', 'select null', login(9)); S('로그인 6 앞', 'guest', 'select null', login(6)); S('넣기 전에는 메이트유로 들어와짐', 'guest', "select t_mateyou('00000000-0000-0000-0000-000000000010')");
  S('두 번째 팀: 로그인 그대로', 'super', `select admin_set_member(1,'tk_super',${X.t2.team},${HP},'staff')`, login(HP, "t_mateyou('00000000-0000-0000-0000-000000000010')")); S('빠졌던 사람을 새 팀에: 그대로', 'super', `select admin_set_member(1,'tk_super',${X.t2.team},9,'staff')`, login(9));
  S('종합 관리자로 올려도 그대로', 'super', `select admin_set_role(1,'tk_super',${HP},true)`, login(HP, `(select is_admin from staff where id=${HP})::text`)); S('팀 관리자가 되어도 그대로', 'super', `select admin_set_member(1,'tk_super',${X.home.team},${HP},'admin')`, login(HP)); S('두 팀 사람을 한 팀에서 빼도 그대로', 'super', `select admin_set_member(1,'tk_super',${X.t2.team},6,'none')`, login(6));
  S('이미 종합이면 그대로', 'super', "select admin_set_role(1,'tk_super',1,true)", "select ($r is null and mateyou_member_id is not null)::text from staff where id=1");
  S('로그인을 새로 만드는 함수를 아무도 안 부름', 'super', 'select 1', "select coalesce(string_agg(proname, ','), '없음') from pg_proc where pronamespace='public'::regnamespace and prokind='f' and proname<>'_fresh_login' and prosrc like '%_fresh_login%'");
  S('관리자에서 직원으로: 그대로', 'super', `select admin_set_member(1,'tk_super',${X.home.team},8,'staff')`, "select ($r is null and pin='333333')::text from staff where id=8");
  // 같은 사람 · 같은 날 · 같은 매장 두 번
  const add2 = (a, b) => `select ${[a, b].map(t => `admin_add_shift(2,'tk_homeAdmin','${D}','${X.home.wp}','${t}','',${X.home.person})::text`).join('||')}`, cnt = `select count(*) from shifts where work_date='${D}' and staff_id=${X.home.person}`;
  S('두 번 넣기', 'homeAdmin', add2('', '')); S('두 번 넣기: 한쪽만 시간', 'homeAdmin', add2('10:00', '')); S('두 번 넣기: 같은 시간', 'homeAdmin', add2('10:00', '10:00')); S('나눠 서기', 'homeAdmin', add2('10:00', '16:00'), cnt);
  S('야간 두 번', 'homeAdmin', `select ${[1, 2].map(() => `admin_add_night_member(2,'tk_homeAdmin','${D}','${X.home.wp}',${X.home.person},null)::text`).join('||')}`);
  const split = (...q) => `select t_seq(array[${[`admin_add_shift(2,'tk_homeAdmin','2027-01-26','마츠리','16:00','',4)`, `admin_add_shift(2,'tk_homeAdmin','2027-01-26','마츠리','22:00','',4)`, ...q].map(x => lit('select ' + x)).join(',')}])`, last = "t_shift('2027-01-26')";
  S('나눠 선 뒤 관리자가 시간을 지움', 'homeAdmin', split(`admin_update_shift(2,'tk_homeAdmin',${last},'','',4,null)`)); S('나눠 선 뒤 본인이 같은 시간으로', 'homeStaff', split(`set_my_shift_time(4,'tk_homeStaff','day',${last},'16:00',null)`)); S('나눠 선 뒤 다른 시간으로', 'homeStaff', split(`set_my_shift_time(4,'tk_homeStaff','day',${last},'21:00',null)`), "select string_agg(start_time, ',' order by id) from shifts where work_date='2027-01-26'");
  S('이미 겹친 줄에 시간 적기', 'homeStaff', `select t_seq(array[${[false, true].map((m, i) => lit(`select set_my_shift_time(4,'tk_homeStaff','day',t_shift('2027-01-23',${m}),'1${i}:00',null)`)).join(',')}])`, "select string_agg(start_time, ',' order by id) from shifts where work_date='2027-01-23'");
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
  S('다시 넣은 것도 기록에', 'homeAdmin', `select concat_ws('|',admin_set_member(2,'tk_homeAdmin',${H},4,'none'),admin_restore_member(2,'tk_homeAdmin',${H},4))`, `select string_agg(kind,',' order by id) from admin_logs where team_id=${H} and kind like 'member%' and body->>'s'='4'`);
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
  // ── 관리 화면 (supabase-v2-admin.sql) ── 2027-01-14 데빌의 10번 근무에는 메모와 열린 대타 글 · 댓글이 있어요
  const P = X.home.person, W0 = X.home.wp, W2 = '메이드', W3 = X.home.wp2, g = (rows, id = 2, tk = 'homeAdmin', team = H) => `admin_set_assignments(${id},'tk_${tk}',${team},'${JSON.stringify(rows)}'::jsonb)`;
  const twice = (rows, q = '') => `with a as materialized (select ${g(rows)} r) select ${q || "''"} || admin_set_assignments(2,'tk_homeAdmin',${H},(select r->'undo' from a))::text`;                    // 바꾸고, 돌려준 것으로 되돌리기
  const same14 = "select md5((select string_agg(to_jsonb(s)::text, ',' order by id) from shifts s where work_date='2027-01-14')||(select string_agg((to_jsonb(r) - 'resolved_at')::text, ',' order by id) from swap_requests r)||(select string_agg(c::text, ',' order by id) from swap_comments c))";
  S('표: 그대로인 날', 'guest', 'select 1', same14);
  S('표: 같은 매장 다시', 'homeAdmin', `select ${g([{ d: '2027-01-14', s: P, w: W2 }])}->>'n'`, same14);
  S('표: 옮기고 되돌리기', 'homeAdmin', twice([{ d: '2027-01-14', s: P, w: W0 }]), same14); S('표: 빼고 되돌리기', 'homeAdmin', twice([{ d: '2027-01-14', s: P, w: null }]), same14);
  S('표: 옮긴 뒤', 'homeAdmin', `select ${g([{ d: '2027-01-14', s: P, w: W0 }])}`, `select (select workplace||memo||shifts.status from shifts where staff_id=${P} and work_date='2027-01-14')||(select string_agg(r.status,',') from swap_requests r join shifts s on s.id=r.shift_id where s.staff_id=${P})||(select count(*) from swap_comments c join swap_requests r on r.id=c.request_id join shifts s on s.id=r.shift_id where s.staff_id=${P})`);
  S('한 칸 저장: 같은 매장 다시', 'homeAdmin', `select admin_set_assignment(2,'tk_homeAdmin','2027-01-14',${P},'${W2}',true)`, same14); S('한 칸 저장: 옮겨도 메모와 글이 남음', 'homeAdmin', `select admin_set_assignment(2,'tk_homeAdmin','2027-01-14',${P},'${W0}',true)`, `select (select workplace||memo from shifts where staff_id=${P} and work_date='2027-01-14')||(select count(*) from swap_comments c join swap_requests r on r.id=c.request_id join shifts s on s.id=r.shift_id where s.staff_id=${P})`);
  const slot = `select (select coalesce(staff_id::text,'빈') from shifts where id=${X.home.slot})||'/'||(select count(*) from shifts where work_date='2027-01-17' and workplace='${W0}')`;
  S('표: 손으로 올린 빈자리 채우기', 'homeAdmin', `select ${g([{ d: '2027-01-17', s: P, w: W0 }])}`, slot); S('표: 채우고 되돌리면 빈자리가 남음', 'homeAdmin', twice([{ d: '2027-01-17', s: P, w: W0 }]), slot);
  const app = `select (select string_agg(applicant_id||a.status, ',' order by applicant_id) from slot_applications a join shifts s on s.id=a.shift_id where s.work_date='2027-01-16' and s.workplace='${W0}')||'/'||(select string_agg(coalesce(staff_id::text,'빈'), ',' order by id) from shifts where work_date='2027-01-16' and workplace='${W0}')||'/'||(select count(*) from staff_notifications where kind like 'application%')`;
  S('표: 신청한 본인을 넣으면 수락', 'homeAdmin', `select jsonb_array_length(${g([{ d: '2027-01-16', s: P, w: W0 }])}->'apps')`, app); S('표: 신청한 사람을 되돌리면 신청이 다시 열림', 'homeAdmin', twice([{ d: '2027-01-16', s: P, w: W0 }]), app);
  S('표: 남이 신청한 자리는 그대로', 'homeAdmin', `select ${g([{ d: '2027-01-16', s: 4, w: W0 }])}`, app);
  const nt = `select (select string_agg(coalesce(staff_id::text,member_name), ',' order by id) from night_members where work_date='2027-01-22')||'/'||(select count(*) from night_days where work_date='2027-01-22')`, lackN = `admin_add_night_member(2,'tk_homeAdmin','2027-01-22','${W0}',null,'부족')::text`;
  S('표: 야간 「부족」 채우고 열기', 'homeAdmin', `select ${lackN}||${g([{ d: '2027-01-22', s: P, night: W0, on: true }])}`, nt); S('표: 야간 되돌리기', 'homeAdmin', `with z as materialized (select ${lackN} q), a as materialized (select ${g([{ d: '2027-01-22', s: P, night: W0, on: true }])} r from z) select admin_set_assignments(2,'tk_homeAdmin',${H},(select r->'undo' from a))::text`, nt);
  S('표: 휴무일', 'homeAdmin', `select ${g([{ d: '2027-01-19', s: P, w: W0 }, { d: '2027-01-18', s: P, w: W0 }])}`, "select count(*) from shifts where work_date in ('2027-01-18','2027-01-19')");
  S('표: 쉬는 요일에 넣고 빼기', 'homeAdmin', `select ${g([{ d: '2027-02-22', s: 4, w: null }, { d: '2027-02-22', s: P, w: W3 }])}->>'n'`, `select string_agg(staff_id::text,',') from shifts where work_date='2027-02-22' and workplace='${W3}'`);
  for (const [n, team, w, s] of [['남의 팀 매장', H, X.t2.wp, 6], ['없는 매장', H, '없는곳', 6]]) S(`표: ${n}`, 'homeAdmin', `select ${g([{ d: D, s, w }], 2, 'homeAdmin', team)}`); S('표: 종합 관리자가 다른 팀 번호로', 'super', `select ${g([{ d: D, s: 6, w: X.t2.wp }], 1, 'super', H)}`); S('표: 야간도 남의 팀 매장', 'super', `select ${g([{ d: D, s: 6, night: X.t2.wp, on: true }], 1, 'super', H)}`);
  S('표: 남의 팀 사람', 'homeAdmin', `select ${g([{ d: D, s: X.t2.person, w: W0 }])}`); S('표: 없는 사람', 'homeAdmin', `select ${g([{ d: D, s: 9999999, w: W0 }])}`); S('표: 팀 없이', 'super', `select ${g([{ d: D, s: P, w: W0 }], 1, 'super', 'null')}`);
  // 되돌리기 줄은 사람을 먼저 거르지 않아요. 번호를 차례로 넣어도 다른 팀 사람 이름이 나오면 안 돼요
  for (const k of UNDOS) for (const [n, s] of [['남의 팀 사람', X.home.person], ['없는 사람', 9999999], ['우리 팀 사람', X.t2.person]]) S(`되돌리기 줄 ${k}: ${n}`, 't2Admin', `select ${g([{ d: '2027-01-14', [k]: 9999999, s, at: X.t2.wp, w: X.t2.wp, k: 'd' }], 3, 't2Admin', X.t2.team)}`);
  S('표: 남의 팀 줄 비우기', 'homeAdmin', `select ${g([{ d: '2027-01-13', free: X.t2.shift, s: 5 }])}`, `select (select staff_id is not null from shifts where id=${X.t2.shift})::text||(select member_name from night_members where id=${X.t2.nm})`);
  S('표: 남의 팀이 뺀 줄 살리기', 'homeAdmin', `with a as materialized (select admin_set_assignments(3,'tk_t2Admin',${X.t2.team},'[{"d":"2027-01-14","s":${X.t2.person},"w":null}]'::jsonb) r) select ${g([]).replace("'[]'::jsonb", "(select r->'undo' from a)")}`);
  S('표: 두 팀 사람의 다른 팀 근무는 그대로', 'homeAdmin', `select ${g([{ d: '2027-01-20', s: 6, w: null }])}->>'n'`, "select string_agg(workplace,',') from shifts where staff_id=6 and work_date='2027-01-20'");
  // 되돌리기가 남의 것을 건드리지 않는지 (2026-12-31 검토). 원래 매장에 빈자리가 있을 때 · 한 칸 저장으로 넣고 빼기 · 되돌리기 전에 사람이 바뀜
  const all14 = "select md5((select string_agg((to_jsonb(s) - 'id' - 'created_at')::text, ',' order by id) from shifts s where work_date='2027-01-14')||(select string_agg((to_jsonb(r) - 'resolved_at')::text, ',' order by id) from swap_requests r)||coalesce((select string_agg(a.applicant_id||a.status, ',' order by a.id) from slot_applications a), '')||(select count(*) from staff_notifications)||'/'||(select count(*) from shifts where work_date='2027-01-14' and staff_id is null))";
  const steps = (...l) => `select t_seq(array[${l.map(x => lit(x)).join(',')}])`, extra = "select t_slot14(false)", extraApp = "select t_slot14(true)", mv = `select ${g([{ d: '2027-01-14', s: P, w: W3 }])}`, undoU = `select admin_set_assignments(2,'tk_homeAdmin',${H},$u)`;
  S('되돌리기: 원래 매장에 빈자리, 앞', 'homeAdmin', steps(extra), all14); S('되돌리기: 원래 매장에 빈자리', 'homeAdmin', steps(extra, mv, undoU), all14); S('되돌리기: 그 빈자리에 본인 신청, 앞', 'homeAdmin', steps(extraApp), all14); S('되돌리기: 그 빈자리에 본인 신청', 'homeAdmin', steps(extraApp, mv, undoU), all14);
  const one = w => `select admin_set_assignment(2,'tk_homeAdmin','2027-01-17',${P},${w ? `'${w}'` : 'null'},true)`, s17 = "select string_agg(workplace||coalesce(staff_id::text,'빈'), ',' order by workplace, id) from shifts where work_date='2027-01-17' and workplace in ('데빌','메이드','마츠리')";
  S('한 칸 저장: 넣었다 빼도 빈자리가 남음', 'homeAdmin', steps(one(W0), one(null)), s17); S('한 칸 저장: 왕복해도 빈자리가 남음', 'homeAdmin', steps(one(W2), one(W0), one(W2), one(W0)), s17); S('한 칸 저장: 본인 신청은 그대로', 'homeAdmin', `select admin_set_assignment(2,'tk_homeAdmin','2027-01-16',${P},'${W0}',true)`, app);
  const fill = `select ${g([{ d: '2027-01-17', s: P, w: W0 }])}`, nf = `select ${g([{ d: '2027-01-22', s: P, night: W0, on: true }])}`;
  S('되돌리기: 채운 뒤 다른 사람으로 바뀜', 'homeAdmin', steps(fill, `select admin_update_shift(2,'tk_homeAdmin',${X.home.slot},'','',4,null)`, undoU), slot); S('되돌리기: 채운 사람이 대타를 구하는 중', 'homeAdmin', steps(fill, `select request_sub(${P},'tk_p10',${X.home.slot},'x')`, undoU), `select (select coalesce(staff_id::text,'빈')||status from shifts where id=${X.home.slot})||(select string_agg(status,',') from swap_requests where shift_id=${X.home.slot})`);
  S('되돌리기: 새로 넣은 줄이 다른 사람 것이 됨', 'homeAdmin', steps(`select ${g([{ d: '2027-01-12', s: P, w: W2 }])}`, 'select t_swap12(4)', undoU), "select string_agg(staff_id::text,',') from shifts where work_date='2027-01-12' and workplace='메이드'");
  S('되돌리기: 옮긴 뒤 다른 관리자가 또 옮김', 'homeAdmin', steps(mv, `select admin_set_assignment(8,'tk_p8','2027-01-14',${P},'${W0}',true)`, undoU), `select workplace from shifts where staff_id=${P} and work_date='2027-01-14'`);
  S('되돌리기: 야간 「부족」 자리가 다른 사람 것이 됨', 'homeAdmin', steps(`select ${lackN}`, nf, 'select t_night22(4)', undoU), "select string_agg(coalesce(staff_id::text,member_name),',') from night_members where work_date='2027-01-22'");
  S('되돌리기: 야간 새 줄은 그 줄만', 'homeAdmin', steps(nf, undoU), "select count(*)||'/'||(select count(*) from night_days where work_date='2027-01-22') from night_members where work_date='2027-01-22'");
  // 기록
  const logs = "select string_agg(coalesce(team_id::text,'-')||kind||coalesce(body->>'n','')||case when outside then '*' else '' end, ',' order by id) from admin_logs where kind<>'seed'";
  S('기록: 이름 바꾸기는 속한 팀마다', 'super', "select admin_rename_staff(1,'tk_super',6,'바뀐두팀')", logs); S('기록: 삭제는 지우기 전에', 'super', `select admin_delete_staff(1,'tk_super',${P})`, logs); S('기록: 두 번째 팀에 넣기는 그 팀에만', 'super', `select admin_set_member(1,'tk_super',${X.t2.team},${P},'staff')`, logs); S('기록: 팀 없는 사람', 'super', "select admin_unlock_staff(1,'tk_super',9)", logs);
  const wrote = `select admin_set_day_short(1,'tk_super','2027-01-25','${X.t2.wp}',true)`; S('기록: 새 팀 관리자에게 종합 관리자 이름은 없음', 'super', wrote, `select string_agg(who||coalesce(body->>'by',''),',') from admin_log(3,'tk_t2Admin',${X.t2.team}) where kind<>'seed'`); S('기록: 종합 관리자는 이름을 봄', 'super', wrote, `select string_agg(who,',') from admin_log(1,'tk_super',${X.t2.team}) where kind<>'seed'`);
  S('기록: 모든 팀은 종합 관리자만', 'homeAdmin', "select count(*) from admin_log(2,'tk_homeAdmin',0)"); S('기록: 관리자가 남의 대타 글을 내리면', 'homeAdmin', `select cancel_sub(2,'tk_homeAdmin',${X.home.req})`, logs); S('기록: 관리자가 남의 댓글을 지우면', 'homeAdmin', `select delete_swap_comment(2,'tk_homeAdmin',${X.home.cm})`, logs); S('기록: 많으면 한 줄', 'homeAdmin', `select ${g([4, 5, 6, 7, 8].map(d => ({ d: '2027-01-0' + d, s: P, w: W0 })))}->>'n'`, "select string_agg(kind||(body->>'c'),',') from admin_logs where kind<>'seed'");
  // 마감일 · 공지 · 만들기
  S('마감일: 줄 없는 달', 't2Admin', `select admin_set_submit_until(3,'tk_t2Admin','2027-05','2027-04-20',${X.t2.team})`, `select published::text||submit_open||submit_until from team_months where team_id=${X.t2.team} and ym='2027-05'`); add('sp:마감일: 손님에게는 없음', 'guest', "select count(submit_until) from team_month_view", {}, null); add('sp:마감일: 직원은 봄', 'homeStaff', `select submit_until from team_month_view where team_id=${H} and ym='2027-02'`, { 'x-moe-token': 'tk_homeStaff' });
  S('마감일: 본점의 새 달도 공개되지 않음', 'homeAdmin', `select admin_set_submit_until(2,'tk_homeAdmin','2027-05','2027-04-20',${H})`, `select published from team_months where team_id=${H} and ym='2027-05'`); S('기록: 내 팀 것은 보임', 'homeAdmin', `select string_agg(x::text,' ') from admin_log(2,'tk_homeAdmin',${H}) x`);
  S('공지: 우리 팀만', 't2Admin', `select admin_send_notice(3,'tk_t2Admin',${X.t2.team},'회의',null)`, `select count(*)||'/'||bool_and(exists(select 1 from team_members m where m.team_id=${X.t2.team} and m.staff_id=n.staff_id)) from staff_notifications n where kind='notice'`); S('공지: 팀 없이', 'super', "select admin_send_notice(1,'tk_super',null,'회의',null)"); S('공지: 빈 목록', 'super', `select admin_send_notice(1,'tk_super',${H},'회의','{}')`); S('공지: 남의 팀 사람', 'homeAdmin', `select admin_send_notice(2,'tk_homeAdmin',${H},'회의',array[${X.t2.person}]::bigint[])`); S('공지: 긴 글', 'homeAdmin', `select admin_send_notice(2,'tk_homeAdmin',${H},repeat('가',121),null)`);
  for (const n of ['상관없음', '부족']) S(`막힌 매장 이름 ${n}`, 'super', `select admin_add_store(1,'tk_super',${H},'${n}')`); S('매장 만들고 지우기', 'super', `select admin_add_store(1,'tk_super',${H},'새매장')::text||(select t_store('새매장'))||admin_delete_store(1,'tk_super','새매장')::text`, "select count(*) from stores where name='새매장'"); S('자료 있는 매장 지우기', 'super', `select admin_delete_store(1,'tk_super','${W0}')`); S('같은 팀 이름', 'super', "select admin_add_team(1,'tk_super','TMK팀')");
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
  { const l = k => sp(k).c; ok('로그인 자료가 있음', !!l('로그인 10 앞') && l('로그인 10 앞') !== l('로그인 6 앞')); eq('넣기 전에는 메이트유로 들어와짐', 'HMK사람/true/false'); eq('두 번째 팀: 로그인 그대로', l('로그인 10 앞') + 'HMK사람/true/false'); eq('빠졌던 사람을 새 팀에: 그대로', l('로그인 9 앞')); eq('종합 관리자로 올려도 그대로', l('로그인 10 앞') + 'true'); eq('팀 관리자가 되어도 그대로', l('로그인 10 앞')); eq('두 팀 사람을 한 팀에서 빼도 그대로', l('로그인 6 앞')); eq('이미 종합이면 그대로', 'true'); }
  eq('관리자에서 직원으로: 그대로', 'true'); eq('로그인을 새로 만드는 함수를 아무도 안 부름', '없음');
  for (const k of ['두 번 넣기', '두 번 넣기: 한쪽만 시간', '야간 두 번']) er(k, '1월 12일 데빌에 이미 들어가 있어요' + (k === '야간 두 번' ? '' : '. 나눠 서면 두 근무의 시작 시간을 모두 적어 주세요')); er('두 번 넣기: 같은 시간', '1월 12일 데빌에 이미 들어가 있어요'); eq('나눠 서기', '2'); eq('겹친 날의 휴무 풀기', '2'); eq('나눠 선 뒤 관리자가 시간을 지움', '1월 26일 마츠리에 이미 들어가 있어요. 나눠 서면 두 근무의 시작 시간을 모두 적어 주세요'); eq('나눠 선 뒤 본인이 같은 시간으로', '1월 26일 마츠리에 이미 들어가 있어요'); eq('나눠 선 뒤 다른 시간으로', '16:00,21:00'); eq('이미 겹친 줄에 시간 적기', '10:00,11:00');
  eq('야간 문항을 못 받은 화면의 재제출', `d:2027-02-09데빌,n:${X.home.nq}가능`); eq('야간 답을 지우고 재제출', 'd:2027-02-09데빌');
  eq('로고 저장, 다른 칸만 고치면 그대로', 'https://izpotztbvjazfvcntqyh.supabase.co/storage/v1/object/public/avatars/3-17.jpg3층'); eq('로고 지우기', '없음'); er('남의 주소 로고', '로고 주소가 올바르지 않아요');
  eq('팀 고르기: 처음 온 사람이 둘 다', `truestaff,falsestaff 기다림 false | HMK관리 ${X.home.team},HMK관리둘 ${X.home.team},TMK관리 ${X.t2.team},총괄 ${X.home.team},총괄 ${X.t2.team}`); eq('팀 고르기: 이미 본점인 사람이 더하기', `{${X.t2.team}} truestaff,falsestaff true 2`); eq('팀 고르기: 관리자 역할은 그대로', 'trueadmin,falsestaff');
  for (const k of ['이름 · PIN 세션', '남의 번호', '없는 토큰']) er(`팀 고르기 막힘: ${k}`, '메이트유로 다시 로그인해 주세요'); for (const k of ['가린 팀', '없는 팀', '빈 칸', '되는 팀과 섞음']) er(`팀 고르기 막힘: ${k}`, '고를 수 없는 팀이에요'); er('팀 고르기 막힘: 아무것도 안 고름', '팀을 골라 주세요');
  for (const k of Object.keys(R).filter(k => k.startsWith('sp:팀 고르기 막힘'))) ok(k + ': 그대로', R[k].c === 'truestaff', R[k].c);
  eq('팀 고르기: 뺀 것이 적힘', '4'); eq('팀 고르기: 빼면 적고 다시 넣으면 지움', '0truestaff'); eq('팀 고르기: 직원을 지우면 안 적힘', '0');
  eq('다시 가입: 뺀 적 없는 새 사람', '본점,새 팀 기다림 false'); for (const k of ['삭제한 직원', '한 팀에서 뺀 뒤 삭제한 직원', '두 팀에서 삭제한 직원', '연결이 풀린 뒤에 삭제']) eq('다시 가입: ' + k, /두 팀|한 팀/.test(k) ? '없음 기다림 true' : '새 팀 기다림 false');
  for (const k of ['뺀 뒤 본인이 PIN 을 바꿈', '뺀 뒤 PIN 초기화', '연결이 풀린 뒤에 뺌']) eq('다시 가입: ' + k, '새 팀 기다림 false'); eq('다시 가입: 관리자가 새 계정을 넣으면 표시가 지워짐', '새 팀 기다림 false / 0 true,false');
  eq('뺀 사람 보기: 우리 팀', 'HMK직원 0'); eq('다시 넣기: 우리 팀에서 뺀 사람', 'truestaff true 00'); eq('다시 넣은 것도 기록에', 'member_out,member_in'); for (const k of ['남의 팀에서 뺀 사람', '없는 사람']) er('다시 넣기: ' + k, '직원을 찾을 수 없습니다'); for (const k of ['다시 넣기: 남의 팀 번호로', '뺀 사람 보기: 남의 팀 번호로']) er(k, '팀을 찾을 수 없습니다'); er('뺀 사람 보기: 직원', '관리자만 가능합니다');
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
  // 관리 화면
  const s0 = sp('표: 그대로인 날').c; for (const k of ['표: 같은 매장 다시', '표: 옮기고 되돌리기', '표: 빼고 되돌리기', '한 칸 저장: 같은 매장 다시']) eq(k, s0); eq('표: 옮긴 뒤', 'HMK옮길'.replace(/^/, '데빌') + 'confirmedcancelled1'); eq('한 칸 저장: 옮겨도 메모와 글이 남음', '데빌HMK옮길1');
  eq('표: 손으로 올린 빈자리 채우기', `${X.home.person}/1`); eq('표: 채우고 되돌리면 빈자리가 남음', '빈/1'); eq('표: 신청한 본인을 넣으면 수락', `9rejected,${X.home.person}approved/${X.home.person}/1`); eq('표: 신청한 사람을 되돌리면 신청이 다시 열림', `9rejected,${X.home.person}open/빈/1`); { const g = sp('표: 남이 신청한 자리는 그대로').c || ''; ok('표: 남이 신청한 자리는 그대로', g.startsWith(`9open,${X.home.person}open/`), g); }
  eq('표: 야간 「부족」 채우고 열기', `${X.home.person}/1`); eq('표: 야간 되돌리기', '부족/0'); er('표: 휴무일', '1월 18일 HMK사람님: 데빌 휴무일이에요'); ok('표: 휴무일이 섞이면 하나도 안 들어감', sp('표: 휴무일').c === '0', sp('표: 휴무일').c); eq('표: 쉬는 요일에 넣고 빼기', String(X.home.person));
  for (const k of ['남의 팀 매장', '없는 매장', '종합 관리자가 다른 팀 번호로', '야간도 남의 팀 매장']) er(`표: ${k}`, '근무지가 올바르지 않습니다'); same('표: 남의 팀 사람', '표: 없는 사람'); er('표: 팀 없이', '팀을 골라 주세요'); for (const k of UNDOS) { same(`되돌리기 줄 ${k}: 남의 팀 사람`, `되돌리기 줄 ${k}: 없는 사람`); ok(`되돌리기 줄 ${k}: 우리 팀 사람은 이름이 보임`, /TMK/.test(sp(`되돌리기 줄 ${k}: 우리 팀 사람`).e || ''), sp(`되돌리기 줄 ${k}: 우리 팀 사람`).e); } ok('표: 남의 팀 줄 비우기', /그 사이 바뀌어서/.test(sp('표: 남의 팀 줄 비우기').e || '') && sp('표: 남의 팀 줄 비우기').c === 'trueTMK밤손님', sp('표: 남의 팀 줄 비우기').e ?? sp('표: 남의 팀 줄 비우기').c); er('표: 남의 팀이 뺀 줄 살리기', sp('표: 남의 팀이 뺀 줄 살리기').e); ok('표: 남의 팀이 뺀 줄 살리기', /관리자만|찾을 수 없/.test(sp('표: 남의 팀이 뺀 줄 살리기').e || ''), sp('표: 남의 팀이 뺀 줄 살리기').e ?? sp('표: 남의 팀이 뺀 줄 살리기').v); eq('표: 두 팀 사람의 다른 팀 근무는 그대로', X.t2.wp);
  for (const k of ['원래 매장에 빈자리', '그 빈자리에 본인 신청']) eq(`되돌리기: ${k}`, sp(`되돌리기: ${k}, 앞`).c); eq('한 칸 저장: 넣었다 빼도 빈자리가 남음', '데빌빈'); eq('한 칸 저장: 왕복해도 빈자리가 남음', `데빌빈,데빌${X.home.person}`); { const g = sp('한 칸 저장: 본인 신청은 그대로').c || ''; ok('한 칸 저장: 본인 신청은 그대로', g.startsWith(`9open,${X.home.person}open/`), g); }
  const rej = (k, c) => ok(k, /그 사이 바뀌어서 되돌리지 못했어요/.test(sp(k).e || sp(k).v || '') && sp(k).c === c, `${sp(k).e ?? sp(k).v} / ${sp(k).c}`); rej('되돌리기: 채운 뒤 다른 사람으로 바뀜', '4/1'); rej('되돌리기: 새로 넣은 줄이 다른 사람 것이 됨', '4'); rej('되돌리기: 옮긴 뒤 다른 관리자가 또 옮김', X.home.wp); rej('되돌리기: 야간 「부족」 자리가 다른 사람 것이 됨', '4'); eq('되돌리기: 채운 사람이 대타를 구하는 중', '빈confirmedcancelled'); eq('되돌리기: 야간 새 줄은 그 줄만', '0/0');
  const h = X.home.team, t2 = X.t2.team; eq('기록: 이름 바꾸기는 속한 팀마다', `${h}rename바뀐두팀,${t2}rename바뀐두팀*`); eq('기록: 삭제는 지우기 전에', `${h}staff_delHMK사람`); eq('기록: 두 번째 팀에 넣기는 그 팀에만', `${t2}member_inHMK사람*`); eq('기록: 팀 없는 사람', '-unlockHMK관리둘'.replace('HMK관리둘', (sp('기록: 팀 없는 사람').c || '').replace('-unlock', '')));
  eq('기록: 새 팀 관리자에게 종합 관리자 이름은 없음', '종합 관리자'); eq('기록: 종합 관리자는 이름을 봄', '총괄'); er('기록: 모든 팀은 종합 관리자만', '종합 관리자에게 문의해 주세요'); ok('기록: 대타 글', /swap_del/.test(sp('기록: 관리자가 남의 대타 글을 내리면').c || ''), sp('기록: 관리자가 남의 대타 글을 내리면').c); ok('기록: 댓글', /comment_del/.test(sp('기록: 관리자가 남의 댓글을 지우면').c || ''), sp('기록: 관리자가 남의 댓글을 지우면').c); eq('기록: 많으면 한 줄', 'grid5');
  eq('마감일: 줄 없는 달', 'falsefalse2027-04-20'); eq('마감일: 손님에게는 없음', '0'); eq('마감일: 본점의 새 달도 공개되지 않음', 'false'); ok('기록: 내 팀 것은 보임', /HMK기록/.test(sp('기록: 내 팀 것은 보임').v || ''), sp('기록: 내 팀 것은 보임').e); eq('마감일: 직원은 봄', '2027-01-25'); ok('공지: 우리 팀만', /^[1-9]\d*\/true$/.test(sp('공지: 우리 팀만').c || ''), sp('공지: 우리 팀만').c); er('공지: 팀 없이', '팀을 골라 주세요'); er('공지: 빈 목록', '받을 사람을 골라 주세요'); er('공지: 남의 팀 사람', '직원을 찾을 수 없습니다'); er('공지: 긴 글', '120자까지 보낼 수 있어요');
  for (const n of ['상관없음', '부족']) er(`막힌 매장 이름 ${n}`, '쓸 수 없는 이름이에요'); eq('매장 만들고 지우기', '0'); er('자료 있는 매장 지우기', '근무나 제출이 있는 매장은 지울 수 없어요'); er('같은 팀 이름', '이미 쓰는 이름이에요');
  return { n, F };
}
function registry(db, quick = false) {
  const F = []; const j = JSON.parse(psql(db, `select json_build_object('f',(select json_agg(json_build_object('n',p.proname,'d',pg_get_functiondef(p.oid),'a',has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))) from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proname !~ '^t_'),
   'v',(select json_agg(json_build_object('n',c.relname,'d',pg_get_viewdef(c.oid),'o',c.reloptions,'w',has_table_privilege('anon',c.oid,'insert') or has_table_privilege('anon',c.oid,'update') or has_table_privilege('anon',c.oid,'delete') or has_table_privilege('authenticated',c.oid,'update'))) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('v','m')),
   't',(select json_agg(c.relname) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and not c.relrowsecurity and c.relname !~ '^t_'))`));
  const NEED = { store: /_need_store\(|_can_store\(/, row: /_can_store\(/, team: /_admin_team\(/, person: /_need_person\(/, admin: /_need_admin\(/, super: /_need_super\(/, sees: /_sees_store\(/, myteam: /_my_team\(/, teams: /_req_teams\(/, self: /_verify\(/, mateyou: /_mateyou_verify\(/ };
  const MAY = new Set(['_admin_team', '_any_admin', '_can_store', '_default_team', '_need_person', '_need_super', '_sees_store', '_req_teams', 'admin_add_staff', 'admin_set_member', 'admin_staff_directory', 'admin_set_role', '_log', 'admin_log', 'my_profile', 'staff_directory', 'staff_signin', 'mateyou_signin', 'mateyou_claim', 'mateyou_link', 'mateyou_join', '_mateyou_resolve', 'my_team_choices', 'join_teams']);
  for (const f of j.f) { const k = REG.functions[f.n];
    if (!k) { F.push(`함수 ${f.n}: registry.json 에 종류가 없어요`); continue; }
    if (k === 'inner' && f.a) F.push(`함수 ${f.n}: 안에서만 써야 하는데 밖에서 부를 수 있어요`); if (k !== 'inner' && !f.a) F.push(`함수 ${f.n}: 밖에서 못 불러요`);
    if (NEED[k] && !NEED[k].test(f.d)) F.push(`함수 ${f.n}: ${k} 문지기가 없어요`); if (/is_admin/.test(f.d) && !MAY.has(f.n)) F.push(`함수 ${f.n}: 문지기 밖에서 is_admin 을 봐요`); if (!/search_path/i.test(f.d) && /security definer/i.test(f.d)) F.push(`함수 ${f.n}: search_path 가 없어요`);
  }
  for (const n of Object.keys(REG.functions)) if (!j.f.some(f => f.n === n)) F.push(`함수 ${n}: registry.json 에만 있어요`);
  for (const v of j.v) { const k = REG.views[v.n]; if (!k) { F.push(`뷰 ${v.n}: registry.json 에 종류가 없어요`); continue; } if (!(k === 'scope' ? /_req_scope\(/ : /_req_teams\(/).test(v.d)) F.push(`뷰 ${v.n}: ${k} 를 안 봐요`); if (!(v.o || []).includes('security_barrier=true')) F.push(`뷰 ${v.n}: security_barrier 가 없어요`); if (v.w) F.push(`뷰 ${v.n}: 밖에서 쓸 수 있어요`); }
  for (const f of j.f) { const must = (f.n.startsWith('admin_') && !REG.logs.no.includes(f.n)) || REG.logs.also.includes(f.n); if (must && !/_log(_wp|_person)?\(/.test(f.d)) F.push(`함수 ${f.n}: 기록(_log)을 남기지 않아요`); if (!must && !f.n.startsWith('_log') && /perform _log/.test(f.d)) F.push(`함수 ${f.n}: 기록을 남기는데 registry.json 의 logs 와 달라요`); if (!f.n.startsWith('_log') && /insert into admin_logs/.test(f.d)) F.push(`함수 ${f.n}: 기록은 _log 로만 써요`); }
  for (const t of j.t || []) F.push(`표 ${t}: RLS 가 꺼져 있어요`);
  if (!quick) for (const [n, k] of Object.entries(REG.functions)) if (!['inner', 'open', 'login', 'teams'].includes(k) && !A[n] && !['set_my_avatar', 'set_my_instagram', 'set_my_pin', 'use_mateyou_avatar', 'save_push_subscription'].includes(n)) F.push(`함수 ${n}: 역할 표에 부르는 법이 없어요`);
  return F;
}

// ── 돌리기 ──
let bad = 0; const show = (t, n, F) => { console.log(`${F.length ? '실패' : '통과'}  ${t} ${n}건${F.length ? `, 실패 ${F.length}` : ''}`); F.slice(0, 25).forEach(x => console.log('   - ' + x)); bad += F.length; };
{ const F = []; if (before !== after) F.push(`줄 수 ${before} → ${after}`); if (JSON.stringify(migrated.two) !== JSON.stringify(['TMK직원', '두팀'])) F.push('새 팀에 든 사람 ' + migrated.two); if (JSON.stringify(migrated.admins) !== JSON.stringify(['총괄'])) F.push('관리자 ' + migrated.admins); if (migrated.t2ans !== 1) F.push('새 팀 답 ' + migrated.t2ans); if (open0 !== open1 || !open1.includes('시험점')) F.push(`열린 매장이 손님에게 달라짐 ${open0} → ${open1}`); if (JSON.stringify(opened) !== JSON.stringify({ slug: 'lab', on: true, jan: ['2027-01truefalse', '2027-02falsetrue'], ans: 1, in: 0 })) F.push('열린 매장 이어받기 ' + JSON.stringify(opened));
  show('처음 넣기', 6, F); }
{ const F = [], a = adm; if (a.d1 !== a.d2) F.push('두 번 넣으면 달라짐'); if (a.again !== '멈춤' || a.d3 !== a.d1) F.push('팀 나누기 SQL 을 다시 돌렸을 때: ' + a.again); if (a.back !== a.d0) F.push(`되돌린 뒤 정의가 다름 ${a.d0} → ${a.back}`); if (a.d4 !== a.d1) F.push('되돌리고 다시 넣으면 달라짐'); show('관리 화면 SQL: 넣기 · 되돌리기', 5, F); }
{ const F = [], e = ev; if (e.d1 === e.d0) F.push('바뀐 것이 없음'); if (e.d1 !== e.d2) F.push('두 번 넣으면 달라짐'); if (e.back !== e.d0 || e.back2 !== e.d0) F.push('되돌린 뒤 정의가 다름'); if (e.d3 !== e.d1) F.push('되돌리고 다시 넣으면 달라짐'); if (e.moved !== '1201데빌HMK지난,0113데빌HMK메모,0113시험점TMK메모,0213데빌HMKDRAFT,0213시험점TMKDRAFT') F.push('memo 에만 있던 이벤트 ' + e.moved); show('이벤트 원본 SQL: 넣기 · 되돌리기', 5, F); }
show('목록 대조', Object.keys(REG.functions).length + Object.keys(REG.views).length, registry('teams_reg'));
{ const r = await suite('teams_tpl'); show('역할 표와 표식', r.n, r.F); }
// 이벤트: 근무를 어떻게 옮기고 넣어도 손님에게는 day_events 에 적힌 매장에만
{ const F = [], db = 'teams_event', H = X.home.team, d = '2027-01-26', P = X.home.person; let n = 0; const ok = (k, got, want) => { n++; if (got !== want) F.push(`${k} → ${got} (기대 ${want})`); };
  const fresh = () => { psql('postgres', `drop database if exists ${db} with (force);`); psql('postgres', `create database ${db} template teams_tpl;`); }, own = q => psql(db, `select ${q}`).trim(), adm2 = (f, ...a) => psql(db, `select ${f}(2,'tk_homeAdmin',${a.map(lit).join(',')})`);
  const see = (day = d, hdr = {}) => psql(db, `begin; set local role anon; select set_config('request.headers', ${lit(JSON.stringify(hdr))}, true) is null; select coalesce((select string_agg(distinct workplace||':'||coalesce(memo,'-'), ',' order by workplace||':'||coalesce(memo,'-')) from shift_view where work_date='${day}'),'없음'); commit;`).trim().split('\n').pop();
  const id = (w, s) => Number(own(`max(id) from shifts where work_date='${d}' and workplace='${w}' and staff_id=${s}`)), event = (w, e, day = d) => adm2('admin_set_day_event', day, w, e), add = (w, s, day = d) => adm2('admin_add_shift', day, w, '', '', s), grid = l => psql(db, `select admin_set_assignments(2,'tk_homeAdmin',${H},'${JSON.stringify(l)}'::jsonb)->'undo'`).trim();
  fresh(); add('데빌', 4); add('데빌', P); add('메이드', 8); event('데빌', '교복');
  ok('처음', see(), '데빌:교복,메이드:-');
  adm2('admin_move_shift', id('데빌', 4), '메이드'); ok('있는 곳에서 없는 곳으로', see(), '데빌:교복,메이드:-'); adm2('admin_move_shift', id('메이드', 8), '데빌'); ok('없는 곳에서 있는 곳으로', see(), '데빌:교복,메이드:-');
  const undo = grid([{ d, s: P, w: '메이드' }]); ok('표로 옮기기', see(), '데빌:교복,메이드:-'); grid(JSON.parse(undo)); ok('표로 옮기고 되돌리기', see(), '데빌:교복,메이드:-'); adm2('admin_set_assignment', d, P, '메이드', true); ok('한 칸 저장으로 옮기기', see(), '데빌:교복,메이드:-');
  grid([{ d, s: 8, w: '메이드' }]); add('데빌', 6); ok('넣은 뒤 새로 더한 근무만 있어도', see(), '데빌:교복,메이드:-'); event('메이드', '치파오'); ok('두 매장이 다른 이벤트', see(), '데빌:교복,메이드:치파오'); adm2('admin_move_shift', id('데빌', 6), '메이드'); ok('마지막 근무가 나가면 그 매장은 근무도 이벤트도 없음', see(), '메이드:치파오'); add('데빌', 6); ok('다시 넣으면 이벤트도 다시', see(), '데빌:교복,메이드:치파오');
  event('데빌', ''); ok('지우기', see(), '데빌:-,메이드:치파오'); event('메이드', '  '); ok('빈 칸으로 지우기', see(), '데빌:-,메이드:-');
  event('마츠리', '빈날'); ok('근무가 없는 매장의 이벤트', see(), '데빌:-,메이드:-');
  event('데빌', '복구'); add('데빌', 2); adm2('admin_set_day_off', d, '데빌', true); event('데빌', '새이름'); adm2('admin_set_day_off', d, '데빌', false); ok('휴무를 풀면 지금 이벤트로', see(), '데빌:새이름,메이드:-');
  psql(db, "insert into shifts(work_date, workplace, start_time, end_time, guest_name, show_guest) values ('2027-01-27','데빌','','','표시끔',false)"); adm2('admin_move_shift', Number(own("max(id) from shifts where guest_name='표시끔'")), '메이드'); ok('게스트를 옮겨도 표시는 그대로', own("workplace||is_guest||show_guest from (select set_config('request.headers','{\"x-moe-token\":\"tk_homeAdmin\"}',false)) z, lateral (select * from shift_view where guest_name='표시끔') v"), '메이드falsefalse');
  // 안 보여야 하는 것
  add('데빌', 4, '2027-02-20'); event('데빌', '아직', '2027-02-20'); ok('공개 전 달: 손님', see('2027-02-20'), '없음'); ok('공개 전 달: 직원', see('2027-02-20', { 'x-moe-token': 'tk_homeStaff' }), '없음'); ok('공개 전 달: 관리자', see('2027-02-20', { 'x-moe-token': 'tk_homeAdmin' }), '데빌:아직');
  psql(db, `select admin_add_shift(3,'tk_t2Admin','${d}','${X.t2.wp}','','',${X.t2.person}); select admin_set_day_event(3,'tk_t2Admin','${d}','${X.t2.wp}','비밀');`); ok('가린 매장: 손님', see().includes('비밀'), false); ok('가린 매장: 본점 직원', see(d, { 'x-moe-token': 'tk_homeStaff' }).includes('비밀'), false); ok('가린 매장: 그 팀 직원', see(d, { 'x-moe-token': 'tk_t2Staff' }), `${X.t2.wp}:비밀`);
  // 옛 화면이 근무와 함께 보내는 이벤트
  const old = (w, m, s) => psql(db, `select admin_add_shift(2,'tk_homeAdmin','2027-01-28','${w}','','',${s},${lit(m)},null)`), ds = "2027-01-28"; old('데빌', '옛날', 4); ok('옛 화면: 근무와 함께', see(ds), '데빌:옛날'); old('데빌', '다른것', P); old('메이드', '', 6); ok('옛 화면: 있던 이벤트가 먼저', see(ds), '데빌:옛날,메이드:-'); psql(db, `select admin_import_shifts(1,'tk_super','데빌','[{"d":"${ds}","s":"","e":"","name":"HMK직원","memo":"엑셀"},{"d":"${ds}","s":"","e":"","name":"두팀","memo":""}]'::jsonb,true)`); ok('옛 화면: 엑셀', see(ds), '데빌:엑셀,메이드:-');
  // 처음 넣을 때: memo 에만 있던 것은 옮기고, 근무를 따라온 것은 옮기지 않기. 모르는 정의면 멈추기
  fresh(); psql(db, sqlFile('supabase-v2-event-source-rollback.sql')); psql(db, "insert into shifts(work_date, workplace, start_time, end_time, memo) values ('2027-01-29','데빌','','','제복'), ('2027-01-29','메이드','','','제복'), ('2027-01-30','데빌','','','옛것'), ('2027-01-30','메이드','','','옛것'); insert into day_events values ('2027-01-29','데빌','제복')"); ok('고치기 전에는 두 매장', see('2027-01-29'), '데빌:제복,메이드:제복'); psql(db, sqlFile('supabase-v2-event-source.sql')); ok('따라온 이벤트는 사라짐', see('2027-01-29'), '데빌:제복,메이드:-'); ok('memo 에만 있던 이벤트는 남음', see('2027-01-30'), '데빌:옛것,메이드:옛것');
  for (const f of ['', '-rollback']) { fresh(); psql(db, "create or replace function _shift_once() returns trigger language plpgsql security definer set search_path to 'public' as 'begin return new; end'"); let m = '들어감'; try { psql(db, sqlFile(`supabase-v2-event-source${f}.sql`)); } catch (e) { m = /_shift_once 가 다른 곳에서 바뀌어 멈췄어요/.test(String(e.stderr)) ? '멈춤' : String(e.stderr); } ok('모르는 정의' + f, m, '멈춤'); }
  psql('postgres', `drop database if exists ${db} with (force);`); show('이벤트', n, F); }
// 겹쳐 부르기와 시간: 진짜 연결 여러 개로
{ const F = [], db = 'teams_race', ms = {}; let n = 0; const ok = (k, c, x = '') => { n++; if (!c) F.push(`${k} → ${String(x).slice(0, 200)}`); };
  const fresh = () => { psql('postgres', `drop database if exists ${db} with (force);`); psql('postgres', `create database ${db} template teams_tpl;`); };
  const run = q => psqlP(db, q).then(v => ({ v: v.trim() }), e => ({ e: String(e.message) })), H = X.home.team, W = X.home.wp, P = X.home.person, rows = l => `'${JSON.stringify(l)}'::jsonb`, put = l => `select admin_set_assignments(2,'tk_homeAdmin',${H},${rows(l)})->>'n'`, hold = q => `begin; ${q}; select pg_sleep(0.6); commit;`, soon = q => new Promise(r => setTimeout(() => r(run(q)), 200));
  fresh();
  let [a, b] = await Promise.all([run(hold(`select admin_set_day_off(2,'tk_homeAdmin','${D}','${W}',true)`)), soon(put([{ d: D, s: P, w: W }]))]); ok('휴무로 바꾸는 순간 저장', !a.e && /휴무일이에요/.test(b.e || ''), b.e || b.v); ok('닫힌 날에 근무 없음', psql(db, `select count(*) from shifts where work_date='${D}' and workplace='${W}'`).trim() === '0');
  [a, b] = await Promise.all([run(hold(put([{ d: '2027-01-11', s: P, w: W }]))), soon(`select admin_set_day_off(2,'tk_homeAdmin','2027-01-11','${W}',true)`)]); ok('저장하는 순간 휴무로: 백업에 들어감', !a.e && !b.e && psql(db, `select (select count(*) from shifts where work_date='2027-01-11' and workplace='${W}')||'/'||(select count(*) from closure_shift_backup where work_date='2027-01-11' and workplace='${W}')`).trim() === '0/1', a.e || b.e);
  [a, b] = await Promise.all([run(hold(put([{ d: '2027-01-10', s: P, w: W }]))), soon(`select admin_set_assignment(3,'tk_t2Admin','2027-01-10',${X.t2.person},'${X.t2.wp}',true)`)]); ok('다른 팀은 서로 기다리지 않아도 됨', !a.e && !b.e, a.e || b.e);
  [a, b] = await Promise.all([run(hold(put([{ d: '2027-01-09', s: P, w: W }]))), soon(`select admin_set_assignment(2,'tk_homeAdmin','2027-01-09',${P},'메이드',true)`)]); ok('표 저장과 한 칸 저장이 겹쳐도 한 매장', !a.e && !b.e && psql(db, `select string_agg(workplace,',') from shifts where work_date='2027-01-09' and staff_id=${P}`).trim() === '메이드', a.e || b.e);
  [a, b] = await Promise.all([run(hold(`select apply_open_slot(4,'tk_homeStaff','2027-01-19','${W}')`)), soon(put([{ d: '2027-01-19', s: 4, w: W }]))]); ok('신청과 겹치면 그 신청을 수락', !a.e && !b.e && psql(db, `select (select count(*) from shifts where work_date='2027-01-19' and workplace='${W}')||(select string_agg(status,',') from slot_applications where applicant_id=4)`).trim() === '1approved', a.e || b.e);
  { const one = d => `select admin_add_shift(2,'tk_homeAdmin','${d}','마츠리','','',4)`, two = d => psql(db, `select count(*) from shifts where work_date='${d}' and workplace='마츠리' and staff_id=4`).trim();
    [a, b] = await Promise.all([run(hold(one('2027-01-26'))), soon(one('2027-01-26').replace("2,'tk_homeAdmin'", "1,'tk_super'"))]); ok('두 관리자가 동시에 넣어도 한 줄', !a.e && /이미 들어가 있어요/.test(b.e || '') && two('2027-01-26') === '1', b.e || b.v);
    psql(db, `${one('2027-01-27')}; select admin_set_day_off(2,'tk_homeAdmin','2027-01-27','마츠리',true);`); [a, b] = await Promise.all([run(hold(one('2027-01-27'))), soon("select admin_set_day_off(2,'tk_homeAdmin','2027-01-27','마츠리',false)")]); ok('휴무를 푸는 순간 넣어도 한 줄', !a.e && two('2027-01-27') === '1', `${b.e || b.v} ${two('2027-01-27')}`); }
  // 여섯 연결이 뒤섞어 부르기: 교착이 없어야 해요
  const acts = i => [put(Array.from({ length: 12 }, (_, k) => ({ d: `2027-01-0${1 + (k * 5 + i) % 9}`, s: [4, 6, 8, P][(k + i) % 4], w: [W, '메이드', null][(k + i) % 3] }))), `select admin_set_day_off(2,'tk_homeAdmin','2027-01-0${1 + i % 9}','${i % 2 ? W : '메이드'}',${i % 3 > 0})`, `select admin_set_day_plan(2,'tk_homeAdmin','2027-01-0${1 + (i * 2) % 9}','${W}',${3 + i % 3},null)`, `select admin_set_assignment(2,'tk_homeAdmin','2027-01-0${1 + (i * 4) % 9}',4,'${W}',true)`, `select apply_open_slot(4,'tk_homeStaff','2027-01-0${1 + (i * 7) % 9}','${W}')`, `select admin_set_store_week(2,'tk_homeAdmin','${W}',${rows([1, 2, 3, 4, 5, 6, 7].map(dow => ({ dow, open: true, day: 3 + i % 4, night: null })))})`];
  const mixed = await Promise.all(Array.from({ length: 6 }, (_, w) => (async () => { const o = []; for (let i = 0; i < 9; i++) o.push(await run(acts(i + w * 3)[(i + w) % 6])); return o; })())); const dead = mixed.flat().filter(x => /deadlock|lock timeout|duplicate key/i.test(x.e || '')); ok('뒤섞어 불러도 교착 없음', !dead.length, (dead[0] || {}).e);
  ok('한 사람 한 날 한 매장 두 줄 없음', psql(db, "select count(*) from (select 1 from shifts where work_date between '2027-01-01' and '2027-01-09' and staff_id is not null group by staff_id, work_date, workplace having count(*)>1) z").trim() === '0');
  // 한 달을 한 번에: 105명, 31일. 손님 열쇠의 제한이 보통 3초라 그 안에 넉넉히
  fresh(); psql(db, `insert into staff(name, pin) select '많음'||i, '1' from generate_series(1,105) i; insert into team_members(team_id, staff_id, role) select ${H}, id, 'staff' from staff where name like '많음%'; delete from store_week; delete from closures;`);
  const big = off => `select admin_set_assignments(2,'tk_homeAdmin',${H},(select jsonb_agg(jsonb_build_object('d', d::date, 's', s.id, 'w', ${off ? 'null' : `case (s.id + extract(day from d)::int) % 3 when 0 then '데빌' when 1 then '메이드' else '마츠리' end`})) from (select id from staff where name like '많음%' order by id limit 48) s cross join generate_series('2027-03-01'::date, '2027-03-31', '1 day') d))->>'n'`;
  for (const [k, q] of [['넣기', big(false)], ['빼기', big(true)]]) { const t0 = Date.now(), r = await run(q); ms[k] = Date.now() - t0; ok(`한 달 1,488칸 ${k}`, !r.e && r.v === '1488' && ms[k] < 2500, `${r.e || r.v} ${ms[k]}ms`); }
  psql('postgres', `drop database if exists ${db} with (force);`); show(`겹쳐 부르기와 시간 (1,488칸 넣기 ${ms.넣기}ms · 빼기 ${ms.빼기}ms)`, n, F); }
if (process.argv.includes('--mutate') && !bad) {
  const defs = JSON.parse(psql('teams_tpl', `select json_agg(json_build_object('n',n,'d',d)) from (select 'f:'||p.proname n, pg_get_functiondef(p.oid) d from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proname !~ '^t_' union all select 'v:'||viewname, 'create or replace view public.'||viewname||' with (security_barrier=true) as '||definition from pg_views where schemaname='public') x`));
  const RULE = [[/_need_store\(p_admin_id, p_pin, \w+\)/g, '_need_admin(p_admin_id, p_pin)', '_need_store'], [/_need_person\(p_admin_id, p_pin, p_target_id\)/g, '_need_admin(p_admin_id, p_pin)', '_need_person'], [/_need_super\(p_admin_id, p_pin\)/g, '_need_admin(p_admin_id, p_pin)', '_need_super'],
    [/_can_store\(v, [\w.]+\)/g, 'true', '_can_store'], [/_sees_store\(\w+, [\w.]+(\s*->>\s*'workplace'(::text)?)?\)/g, 'true', '_sees_store'], [/_works_at\([\w.]+, [\w.]+\)/g, 'true', '_works_at'], [/:= _admin_team\(v, p_team\)/g, ':= coalesce(p_team, 1)', '_admin_team'], [/:= _my_team\(v, p_team\)/g, ':= coalesce(p_team, 1)', '_my_team'],
    [/_req_scope\(\) g\([^)]*\)/g, '(select s.name, s.team_id, true, true, true from stores s) g(name, team_id, adm, signed, month_default_public)', '_req_scope'], [/_req_teams\(\) g\([^)]*\)/g, '(select t.id, true, true, null::bigint, true from teams t) g(team_id, adm, signed, staff_id, is_default)', '_req_teams'], [/_req_teams\(\) g(?!\()/g, '(select t.id team_id, true adm, true signed, null::bigint staff_id, true is_default from teams t) g', '_req_teams']];
  const SAME = new Set(['f:my_submission _my_team']);   // 빼도 본인 답만 읽어서 다른 팀 것이 나오지 않아요
  const M = []; for (const d of defs) { if (REG.functions[d.n.slice(2)] === 'inner') continue; /* 밖에서 못 불러요 */ for (const [re, to, g] of RULE) { const l = [...d.d.matchAll(re)]; l.forEach((m, i) => { let c = 0; const n = `${d.n} ${g}${l.length > 1 ? ' #' + (i + 1) : ''}`; if (!SAME.has(n)) M.push({ n, sql: d.d.replace(re, x => c++ === i ? to : x) }); }); } }
  // 문지기는 아니지만 빠지면 새는 줄
  for (const [n, a, b] of [['join_teams', '_mateyou_verify(', '_verify('], ['join_teams', "'staff', v.id)", "'admin', v.id)"], ['join_teams', 'or x not in (select _pick_teams(v.id))', ''], ['_pick_teams', 'and not s.hidden', ''], ['_pick_teams', 'where r.team_id = t.id and h.staff_id = p_staff_id', 'where false'], ['_team_removed', 'from mateyou_members h where h.staff_id = old.staff_id', 'from mateyou_members h where false'], ['_staff_deleted', 'select team_id from team_members where staff_id = old.id union', ''], ['admin_restore_member', 'team_id = t and staff_id = p_staff_id) then', 'staff_id = p_staff_id) then'], ['_mateyou_session', 'insert into mateyou_sessions(token_hash) values (_token_hash(tk));', ''], ['staff_day_plan', '_store_month(p.workplace, p.work_date)', 'true'], ['apply_open_slot', '_store_month(p_workplace, p_date)', 'true'], ['_req_teams', 't.is_home or t.on_home', 't.is_home'], ['_req_teams', 'sl is not null or t.is_home', 'true'], ['submit_shift', "a.qkey not like 'n:%' or", 'true or'], ['submit_shift', "a.qkey not like 'n:%' or exists", "a.qkey not like 'n:%' or not exists"],
    ['admin_set_submit_open', 'and p_ym <= _open_until()', ''], ['admin_set_published', 'and p_ym <= _open_until()', ''], ['_shift_once', 'if dup then', 'if false then'], ['_shift_once', "coalesce(new.start_time, '') = coalesce(old.start_time, '')", 'true'], ['_shift_once', 'if dup and same then', 'if false then'], ['_shift_once', 'closure_shift_backup b where b.shift_id = new.id', 'closure_shift_backup b where false'],
    ['admin_set_member', 'if others = 0 and not s.is_admin then', 'if true then'], ['admin_set_member', 'return np;', 'return _fresh_login(p_target_id);'], ['admin_set_role', 'return null;', 'return _fresh_login(p_target_id);'],
    ['admin_set_assignments', "(r.e->>'free')::bigint and sh.work_date = r.d and sh.staff_id = r.s", "(r.e->>'free')::bigint and sh.work_date = r.d"], ['admin_set_assignments', "(r.e->>'nfree')::bigint and m.work_date = r.d and m.staff_id = r.s", "(r.e->>'nfree')::bigint and m.work_date = r.d"], ['admin_set_assignments', "(r.e->>'drop')::bigint and sh.work_date = r.d and sh.staff_id = r.s", "(r.e->>'drop')::bigint and sh.work_date = r.d"], ['admin_set_assignments', "sh.staff_id = r.s and sh.workplace = r.e->>'at' returning sh.id", "sh.staff_id = r.s returning sh.id"], ['admin_set_assignment', 'coalesce(p_all, false), false)', 'coalesce(p_all, false), true)'],
    ['admin_set_assignments', 's.name = q.wp and s.team_id = t', 's.name = q.wp'], ['admin_set_assignments', 'm.staff_id = p.id and m.team_id = t where', 'm.staff_id = p.id where'], ['admin_set_assignments', 'm.team_id = t and m.staff_id = (e', 'm.staff_id = (e'], ['_untrash', 'and row_id = p_id and team_id = p_team for update', 'and row_id = p_id for update'], ['_put_day', "where shift_id = o.id and status = 'open' returning id into sw", "where false returning id into sw"], ['_put_day', 'perform _trash(\'d\', x.id, p_team);', 'delete from shifts where id = x.id;'], ['admin_log', 'when l.outside and not v.is_admin', 'when false'], ['admin_set_submit_until', 'and p_ym <= _open_until()', '']]) { const d = defs.find(x => x.n === 'f:' + n).d; if (d.split(a).length !== 2) throw new Error(`${n}: ${a}`); M.push({ n: `f:${n} ${a.slice(0, 24)}→${b.slice(0, 12)}`, sql: d.replace(a, b) }); }
  const W = 6, miss = [], broke = []; let i = 0;
  await Promise.all(Array.from({ length: W }, async (_, w) => { const db = 'teams_m' + w; while (i < M.length) { const m = M[i++]; psql('postgres', `drop database if exists ${db} with (force);`); psql('postgres', `create database ${db} template teams_tpl;`); try { await psqlP(db, m.sql); } catch (e) { broke.push(m.n + ' ' + e.message.slice(0, 90)); continue; } try { const r = await suite(db, 1, m.n.startsWith('f:_req') ? 'views' : m.n.split(' ')[0].slice(2)); if (!r.F.length) miss.push(m.n); } catch (e) { /* 시험이 멈춘 것도 잡은 것 */ } } psql('postgres', `drop database if exists ${db} with (force);`); }));
  show('시험의 시험: 문지기를 하나씩 뺌', M.length, [...miss.map(x => '못 잡음: ' + x), ...broke.map(x => '못 바꿈: ' + x)]);
}
console.log(bad ? `실패 ${bad}` : '모두 통과'); done(bad ? 1 : 0);
