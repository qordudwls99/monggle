// 제출 단위 (supabase-v2-periods.sql) 시험. run.mjs 가 만든 DB(teams_tpl)를 복사해 써요. 오늘은 늘 정한 날이에요 (_biz_today)
//   TEAMS_TEST_PG=<컨테이너> node tests/teams/run.mjs && TEAMS_TEST_PG=<컨테이너> node tests/teams/period.mjs
import { execFileSync, execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), CT = process.env.TEAMS_TEST_PG;
if (!CT) { console.error('TEAMS_TEST_PG 가 필요해요'); process.exit(2); }
const args = db => ['exec', '-i', CT, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-d', db];
const ps = (db, q) => execFileSync('docker', args(db), { input: q, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 27 }).toString().trim();
const psP = (db, q) => new Promise(ok => { const c = execFile('docker', args(db), (e, o, er) => ok(e ? { e: er } : { v: o.trim() })); c.stdin.end(q); });
const lit = v => v === null ? 'null' : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v);
let n = 0, bad = 0; const is = (k, got, want) => { n++; if (String(got) !== String(want)) { bad++; console.log(`실패 ${k}\n   나온 것 ${got}\n   기대   ${want}`); } };
const T = 2, H = 1, W = '시험점', ID = { super: 1, homeAdmin: 2, t2Admin: 3, homeStaff: 4, t2Staff: 5, dual: 6 };
function open(db, today = '2026-12-31') {
  ps('postgres', `drop database if exists ${db} with (force);`); ps('postgres', `create database ${db} template teams_tpl;`);
  const q = x => ps(db, x), day = d => q(`create or replace function _biz_today() returns date language sql stable security definer set search_path to 'public' as $$ select '${d}'::date $$;`);
  // 두 팀 모두 규칙 없이. 새 팀은 운영처럼: 월 목 금 토 일에 열고, 1월은 공개돼 있고 12월과 1월을 받는 중, 근무는 없음
  day(today); q(`delete from submit_rules; delete from submit_periods; alter table shifts disable trigger user; alter table night_members disable trigger user;
    delete from shifts where workplace in ('시험점','시험점둘'); delete from night_members where workplace in ('시험점','시험점둘'); delete from submission_answers where team_id = ${T}; delete from team_months where team_id = ${T}; delete from staff_notifications; delete from admin_logs;
    insert into team_months(team_id, ym, published, submit_open) values (${T}, '2026-12', true, true), (${T}, '2027-01', true, true);
    delete from submission_night_q where workplace in ('시험점','시험점둘'); insert into submission_night_q(ym, label, workplace, work_date) values ('2027-01','x','시험점','2027-01-16'), ('2027-01','x','시험점','2027-01-30'), ('2027-02','x','시험점','2027-02-06');
    delete from store_week where workplace in ('시험점','시험점둘'); delete from store_day_plan where workplace in ('시험점','시험점둘'); insert into store_week(workplace, dow, open) select w, d, d not in (2, 3) from unnest(array['시험점','시험점둘']) w, generate_series(1, 7) d;`);
  const call = (who, fn, ...a) => { try { return ps(db, `select ${fn}(${ID[who]},'tk_${who}'${a.map(x => ',' + lit(x)).join('')})`); } catch (e) { return '!' + (String(e.stderr).match(/ERROR:\s+([^\n]+)/) || [])[1]; } };
  const as = (who, x) => ps(db, `begin; set local role anon; select set_config('request.headers', ${lit(who ? JSON.stringify({ 'x-moe-token': 'tk_' + who }) : '{"x-moe-team":"lab"}')}, true) is null; ${x}; commit;`).split('\n').slice(1).join('\n');
  const work = (d, id = 5, wp = W) => q(`insert into shifts(work_date, workplace, start_time, end_time, staff_id) values ('${d}','${wp}','','',${id})`), see = who => as(who, `select coalesce(string_agg(to_char(work_date,'FMMM/FMDD'), ' ' order by work_date), '없음') from shift_view where workplace = '${W}' and work_date between '2027-01-01' and '2027-03-31'`);
  const spans = (t = T) => q(`select coalesce(string_agg(to_char(starts,'FMMM/FMDD')||'~'||to_char(ends,'FMMM/FMDD')||case when is_open then '*' else '' end||case when published then '공' else '' end, ' ' order by starts), '없음') from _periods(${t}) where starts <= '2027-03-15'`);
  return { db, q, day, call, as, work, see, spans, rule: (d, w = 2, due = 7, t = T, who = 'super') => call(who, 'admin_set_submit_rule', t, d, w, due), send: (who, d, l, t = T) => call(who, 'submit_period', t, d, l.map(([qkey, choice]) => ({ qkey, choice }))), set: (d, o, who = 't2Admin', t = T) => call(who, 'admin_set_period', t, d, o),
    ans: (id = 5) => q(`select coalesce(string_agg(ym||' '||qkey||' '||choice, ', ' order by qkey), '없음') from submission_answers where team_id = ${T} and staff_id = ${id}`) };
}
const VIEWS = ['shift_view', 'closure_view', 'day_event_view', 'night_view', 'night_member_view', 'application_view', 'rest_day_view', 'team_month_view', 'schedule_status_view', 'submission_answer_view', 'submission_night_view', 'store_view', 'team_view'];
const views = (x, who) => VIEWS.map(v => v + x.as(who, `select md5(coalesce(string_agg(to_jsonb(z)::text, ',' order by to_jsonb(z)::text), '')) from ${v} z`)).join(' ');

// ── 1. owner 가 정한 그대로: 1/15(금)부터 2주, 마감 7일 전, 받기 14일 전, 공개도 2주씩 ──
{ const x = open('tp_1');
  // 운영과 같은 모양의 18줄: 세 사람이 1/15 부터 1/31 까지 (월요일은 아무도 안 골랐고, 야간은 불가능 셋)
  const nq = x.q("select string_agg(id::text, ',' order by work_date) from submission_night_q where workplace = '시험점'").split(',');
  const L = { 5: ['01-16', '01-24', '01-31'], 11: ['01-15', '01-16', '01-17', '01-21', '01-23', '01-28', '01-29', '01-30', '01-31'], 13: ['01-17', '01-22', '01-24'] };
  for (const [id, l] of Object.entries(L)) x.q(`insert into submission_answers(team_id, staff_id, ym, qkey, choice) select ${T}, ${id}, '2027-01', 'd:2027-'||d, '${W}' from unnest(array[${l.map(lit)}]) d`);
  x.q(`insert into submission_answers(team_id, staff_id, ym, qkey, choice) values (${T},11,'2027-01','n:${nq[0]}','불가능'), (${T},11,'2027-01','n:${nq[1]}','불가능'), (${T},5,'2027-01','n:${nq[0]}','불가능')`);
  const rows = () => x.q("select count(*)||' '||md5(string_agg(a::text, ',' order by id)) from submission_answers a"), key = () => x.q("select md5(string_agg(s::text, ',' order by id)) from staff s") + x.q('select count(*) from staff_sessions') + x.q('select md5(string_agg(m::text, $$,$$ order by team_id, staff_id)) from team_members m');
  const was = rows(), k0 = key(), home = ['homeAdmin', 'homeStaff'].map(r => views(x, r)).join();
  is('18줄', x.q(`select count(*) from submission_answers where team_id = ${T}`), 18);
  is('2주로 바꾸기', x.rule('2027-01-15'), '');
  is('낸 답은 한 줄도 그대로', rows(), was); is('PIN · 로그인 · 메이트유 · 팀은 그대로', key(), k0);
  is('본점이 읽는 것은 글자까지 그대로', ['homeAdmin', 'homeStaff'].map(r => views(x, r)).join() === home, true);
  is('본점은 달로 열고 냄', x.call('homeAdmin', 'admin_set_submit_open', '2027-02', true, H) + x.call('homeStaff', 'submit_shift', '2027-02', [{ qkey: 'd:2027-02-09', choice: '데빌' }], H), 1);
  is('기간', x.spans(), '1/15~1/28 1/29~2/11 2/12~2/25 2/26~3/11 3/12~3/25');
  is('첫 기간의 열림과 마감', x.q(`select opens||' '||due from _periods(${T}) where starts = '2027-01-15'`), '2027-01-01 2027-01-08');
  is('달로 받던 12월과 1월은 닫힘, 공개는 그대로', x.q(`select string_agg(ym||submit_open||published, ' ' order by ym) from team_months where team_id = ${T}`), '2026-12falsetrue 2027-01falsetrue');
  is('여는 날을 다 고르지 않은 세 사람은 미제출', x.q('select count(*) from submit_sends'), 0);
  is('열리는 날 전에는 못 냄', x.send('t2Staff', '2027-01-15', [['d:2027-01-15', W]]), '!지금은 제출 기간이 아니에요');
  x.day('2027-01-01'); is('1월 1일에 저절로 열림', x.spans().split(' ')[0], '1/15~1/28*'); x.day('2027-01-05'); is('늦게 나가도 바로 받는 중', x.spans().split(' ')[0], '1/15~1/28*');
  is('재촉은 안 낸 사람 모두에게', x.call('t2Admin', 'admin_remind_period', T, '2027-01-15'), x.q(`select count(*) from team_members m where m.team_id = ${T} and m.submits and not exists (select 1 from _unasked() u where u.team_id = m.team_id and u.staff_id = m.staff_id)`));
  is('재촉 글', x.q("select min(body)||min(link::text) from staff_notifications where kind = 'submission_reminder'"), '1월 15일 ~ 1월 28일 시프트를 아직 제출하지 않았어요{"tab": "submit", "from": "2027-01-15", "team": 2}');
  is('냄', x.send('t2Staff', '2027-01-15', [['d:2027-01-15', W], ['d:2027-01-16', '출근불가능'], ['d:2027-01-28', '상관없음'], [`n:${nq[0]}`, '가능']]), 4);
  is('그 기간의 답만 바뀌고 1/31 은 그대로', x.ans(), `2027-01 d:2027-01-15 ${W}, 2027-01 d:2027-01-16 출근불가능, 2027-01 d:2027-01-28 상관없음, 2027-01 d:2027-01-31 ${W}, 2027-01 n:${nq[0]} 가능`);
  const no = x.q("select count(*) from staff_notifications where kind = 'submission_reminder'"); is('낸 뒤의 재촉에서 빠짐', x.call('t2Admin', 'admin_remind_period', T, '2027-01-15'), no - 1);
  is('본인은 낸 때를 봄', x.as('t2Staff', "select string_agg((my_sent_at is not null)::text, ',' order by starts) from submit_period_view where starts < '2027-02-12'"), 'true,false'); is('남이 낸 것은 관리자만', x.as('t2Staff', 'select count(*) from submit_send_view') + x.as('t2Admin', 'select count(*) from submit_send_view'), '01');
  // 짜는 중인 근무는 공개를 눌러야 보임. 1월이 공개된 달이어도
  x.work('2027-01-10'); x.work('2027-01-15'); x.work('2027-01-29'); x.work('2027-02-05'); x.work('2027-02-12');
  is('공개 전: 손님', x.as(null, `select count(*) from shift_view where workplace='${W}'`), 0); x.q("update stores set hidden = false where name = '시험점'");
  is('공개 전: 손님과 직원에게는 1/14 까지만', x.see(null) + ' / ' + x.see('t2Staff'), '1/10 / 1/10'); is('공개 전: 관리자는 모두', x.see('t2Admin'), '1/10 1/15 1/29 2/5 2/12');
  is('공개', x.set('2027-01-15', { published: true }), ''); is('첫 기간만 보임', x.see(null) + ' / ' + x.see('t2Staff'), '1/10 1/15 / 1/10 1/15'); is('공개하면 받기도 끝', x.spans().split(' ')[0], '1/15~1/28공');
  is('공개 글', x.q("select string_agg(distinct body, ',') from staff_notifications where kind = 'schedule_published'"), '1월 15일 ~ 1월 28일 스케줄이 공개됐어요');
  is('두 번 공개해도 알림은 한 번', (x.set('2027-01-15', { published: true }), x.q("select count(*) = count(distinct staff_id) from staff_notifications where kind = 'schedule_published'")), 't');
  is('공개한 뒤 다시 받기', (x.set('2027-01-15', { open: true }), x.spans().split(' ')[0]), '1/15~1/28*공');
  is('손님에게는 구간과 공개 여부만', x.as(null, "select string_agg(starts||coalesce(opens::text,'-')||coalesce(due::text,'-')||submit_open||published, ' ' order by starts) from submit_period_view where starts < '2027-02-12'"), '2027-01-15--falsetrue 2027-01-29--falsefalse');
  // 달을 넘는 두 번째 기간
  x.day('2027-01-20'); is('달을 넘어 냄', x.send('t2Staff', '2027-01-29', [['d:2027-01-29', W], ['d:2027-02-05', W], ['d:2027-02-11', '출근불가능'], [`n:${nq[2]}`, '가능']]), 4);
  is('답의 달은 그 날짜의 달', x.q(`select string_agg(ym||right(qkey,5), ' ' order by qkey) from submission_answers where team_id=${T} and staff_id=5 and qkey between 'd:2027-01-29' and 'd:2027-02-28'`), '2027-0101-29 2027-0202-05 2027-0202-11');
  is('달을 넘는 공개', (x.set('2027-01-29', { published: true }), x.see('t2Staff')), '1/10 1/15 1/29 2/5'); is('비공개로 돌리기', (x.set('2027-01-29', { published: false }), x.see('t2Staff')), '1/10 1/15');
  is('빈자리 셈과 부족 표시도 같은 공개', x.q(`select _store_month('${W}','2027-01-15')::text||_store_month('${W}','2027-01-29')||_store_month('${W}','2027-01-10')`), 'truefalsetrue');
  // 옛 화면
  is('옛 화면이 1월을 달로 내면', x.call('t2Staff', 'submit_shift', '2027-01', [{ qkey: 'd:2027-01-28', choice: W }], T), '!이 팀은 제출 단위가 바뀌었어요. 화면을 새로고침한 뒤 다시 제출해 주세요'); is('옛 관리 화면: 받기 · 마감일 · 2월 공개', [x.call('t2Admin', 'admin_set_submit_open', '2027-02', true, T), x.call('t2Admin', 'admin_set_submit_until', '2027-01', '2027-01-20', T), x.call('t2Admin', 'admin_set_published', '2027-02', true, T)].join(), Array(3).fill('!화면을 새로고침해 주세요').join());
  is('1월 1~14일은 달의 공개로', (x.call('t2Admin', 'admin_set_published', '2027-01', false, T), x.see('t2Staff')), '1/15');
  // 급히 되돌리기: 보이던 것은 그대로, 안 보이던 것은 그대로
  x.call('t2Admin', 'admin_set_published', '2027-01', true, T); x.q("delete from shifts where work_date = '2027-01-29'"); const seen = x.see('t2Staff'), a1 = rows();
  is('급히 한 달로', x.q(`select _submit_rule_clear(${T})`), '{"감춘 달": []}'); is('보이던 것 그대로', x.see('t2Staff'), seen); is('답 그대로', rows(), a1); is('달로 다시 받음', x.q(`select string_agg(ym||submit_open, ' ' order by ym) from team_months where team_id=${T}`), '2026-12false 2027-01true 2027-02true');
  is('되돌린 뒤 2월 공개', (x.call('t2Admin', 'admin_set_published', '2027-02', true, T), x.see('t2Staff')), '1/10 1/15 2/5 2/12'); is('다시 2주로', x.rule('2027-02-12'), ''); is('다시 켜면 보이던 2/12 는 공개로', x.spans(), '2/12~2/25공 2/26~3/11 3/12~3/25'); is('다시 켠 뒤', x.see('t2Staff'), '1/10 1/15 2/5 2/12'); }

// ── 2. 규칙 줄만 지운 급한 되돌리기 (검토 2번): 기간의 비공개가 남아도 달을 따름 ──
{ const x = open('tp_1'); x.rule('2027-01-15'); x.work('2027-01-20'); x.work('2027-02-05'); x.set('2027-01-15', { published: false }); x.set('2027-01-29', { published: false }); x.q('delete from submit_rules'); x.call('t2Admin', 'admin_set_published', '2027-02', true, T);
  is('달을 공개하면 보임', x.see('t2Staff'), '1/20 2/5'); is('다시 2주로 켜짐', x.rule('2027-01-15'), ''); is('보이던 두 기간은 공개로', x.spans().split(' ').slice(0, 2).join(' '), '1/15~1/28공 1/29~2/11공'); }

{ const x = open('tp_1', '2027-01-20'), guest = () => x.as(null, `select count(*) from shift_view where workplace = '${W}'`); x.q("update stores set hidden = false where name = '시험점'"); x.rule('2027-02-01'); x.work('2027-02-05'); x.set('2027-02-01', { published: true }); x.q(`select _submit_rule_clear(${T})`); is('되돌린 뒤에도 보이던 근무', x.see('t2Staff') + guest(), '2/51');
  x.call('t2Admin', 'admin_set_published', '2027-02', false, T); is('달을 비공개로', x.see('t2Staff') + guest(), '없음0'); is('같은 첫날로 다시 2주', x.rule('2027-02-01'), ''); is('예전 공개가 살아나지 않음', x.see('t2Staff') + guest() + x.q('select bool_or(published) from submit_periods'), '없음0f'); }

// ── 3. 바꾸는 순간의 공개: 보이던 것은 보인 채, 안 보이던 것은 안 보인 채. 섞이면 멈춤. 기본 공개인 본점도 ──
{ const x = open('tp_1'); x.work('2027-01-20'); const a = x.see('t2Staff'); x.rule('2027-01-15'); is('이미 보여 준 기간은 공개로', x.see('t2Staff'), a); is('그 기간만', x.spans().split(' ').slice(0, 2).join(' '), '1/15~1/28공 1/29~2/11'); x.work('2027-01-29'); is('다음 기간의 1월 쪽은 안 보임', x.see('t2Staff'), '1/20'); }
{ const x = open('tp_1'); x.q(`with n as (insert into shifts(work_date, workplace, start_time, end_time) values ('2027-01-15', '${W}', '', '') returning id) insert into auto_slots(shift_id) select id from n`); x.rule('2027-01-15'); is('신청했다 취소해 남은 빈 줄뿐이면 공개 전으로 시작', x.spans().split(' ')[0] + x.see('t2Staff'), '1/15~1/28없음'); }
{ const x = open('tp_1'); x.work('2027-01-30'); x.work('2027-02-05'); is('섞이면 멈춤', x.rule('2027-01-15'), '!1월 29일 ~ 2월 11일에 공개한 근무와 공개 전 근무가 섞여 있어요'); is('멈추면 아무것도 안 바뀜', x.q(`select count(*) from submit_rules`) + x.see('t2Staff'), '01/30'); }
{ const x = open('tp_1'); x.q("delete from team_months where team_id = 1; delete from schedule_status; delete from shifts where work_date >= '2027-01-01'; delete from night_members"); is('본점(줄 없는 공개 달)', x.rule('2027-01-15', 2, 7, H), ''); x.work('2027-01-20', 4, '데빌'); x.work('2027-01-10', 4, '데빌');
  is('기본 공개인 팀도 공개를 눌러야', x.as('homeStaff', "select string_agg(to_char(work_date,'FMMM/FMDD'),' ' order by work_date) from shift_view where work_date>='2027-01-01'"), '1/10'); }
{ const x = open('tp_1'); x.q("update team_months set submit_open = true where team_id = 1; update schedule_status set submit_open = true"); x.rule('2027-01-15', 2, 7, H); is('본점이면 옛 표의 받기도 닫힘', x.q("select bool_or(submit_open) from schedule_status where ym >= '2027-01'"), 'f'); }

// ── 4. 내기의 가장자리 ──
{ const x = open('tp_1', '2027-01-03'); x.rule('2027-01-15'); const nq = x.q("select id from submission_night_q where work_date = '2027-01-16' and workplace = '시험점'"), S = (...l) => x.send('t2Staff', '2027-01-15', l), RE = '!화면을 새로고침한 뒤 다시 제출해 주세요';
  is('야간만 골라도 냄', S([`n:${nq}`, '가능'], ['d:2027-01-16', '']), 1); is('야간만 낸 사람도 낸 사람', x.q('select count(*) from submit_sends'), 1); is('같은 날짜 두 번은 뒤의 것 하나', S(['d:2027-01-16', W], ['d:2027-01-16', '출근불가능']) + x.ans(), '12027-01 d:2027-01-16 출근불가능');
  is('하나도 안 고름', S(['d:2027-01-16', '']), '!날짜를 골라 주세요'); is('빈 답', S(), '!날짜를 골라 주세요'); is('실패하면 냈던 것이 그대로', x.ans(), '2027-01 d:2027-01-16 출근불가능');
  is('기간 밖 날짜', S(['d:2027-01-29', W]), RE); is('없는 날짜', S(['d:2027-01-99', W]), RE); is('다른 팀 매장 = 없는 매장', S(['d:2027-01-16', '데빌']) + S(['d:2027-01-16', '없는곳']), RE + RE); is('이상한 열쇠', S(['x', W]), RE); is('배열이 아님', x.call('t2Staff', 'submit_period', T, '2027-01-15', { a: 1 }), RE); is('지운 야간 문항은 조용히 뺌', S(['n:999999', '가능'], ['d:2027-01-16', W]), 1);
  is('쉬는 요일', S(['d:2027-01-19', W]), '!1월 19일은 시험점 쉬는 요일이에요'); is('첫날이 아닌 날', x.send('t2Staff', '2027-01-16', [['d:2027-01-16', W]]), '!지금은 제출 기간이 아니에요'); is('남의 팀 = 없는 팀', x.send('homeStaff', '2027-01-15', [['d:2027-01-16', W]]) + x.send('homeStaff', '2027-01-15', [['d:2027-01-16', W]], 999), '!팀을 찾을 수 없습니다'.repeat(2));
  is('마감한 뒤', (x.set('2027-01-15', { open: false }), S(['d:2027-01-16', W])), '!지금은 제출 기간이 아니에요'); x.set('2027-01-15', { open: true }); x.day('2027-01-10'); is('마감일이 지나도 받음', S(['d:2027-01-16', W]), 1);
  const y = open('tp_1', '2027-01-15'); y.q(`insert into submit_rules(team_id, starts, weeks) values (${T}, '2027-01-15', 2)`); is('시작한 날부터는 닫힘', y.spans().split(' ')[0], '1/15~1/28'); }

// ── 5. 관리자 함수가 받는 것 (검토 3번: 기록으로 다른 팀 이름이 새던 길) ──
{ const x = open('tp_1', '2027-01-03'); x.rule('2027-01-15'); const RE = '!화면을 새로고침해 주세요', st = () => x.q("select coalesce(string_agg(p::text, ','), '') from submit_periods p"), s0 = st();
  for (const o of [{ s: 4 }, { open: true, s: 4 }, {}, { open: null }, { open: 'true' }, { published: null }, { until: '내일' }, { until: 5 }, [1]]) is('모르는 값 ' + JSON.stringify(o), x.set('2027-01-15', o), RE);
  is('아무것도 안 바뀌고 기록도 없음', st() + x.q("select count(*) from admin_logs where kind <> 'submit_rule'"), s0 + '0'); is('기록에 다른 팀 이름 없음', x.q("select count(*) from admin_logs where body::text like '%HMK%'"), 0);
  is('마감일', x.set('2027-01-15', { until: '2027-01-06' }) + x.q(`select due from _periods(${T}) where starts='2027-01-15'`), '2027-01-06'); is('마감일 비우기는 규칙대로', x.set('2027-01-15', { until: null }) + x.q(`select due from _periods(${T}) where starts='2027-01-15'`), '2027-01-08'); is('기간 밖 마감일', x.set('2027-01-15', { until: '2027-02-01' }) + x.set('2027-01-15', { until: '2026-12-01' }), '!마감일을 다시 확인해 주세요'.repeat(2)); is('없는 날짜', x.set('2027-01-15', { until: '2027-02-31' }).startsWith('!'), true);
  is('기록', x.q("select string_agg(kind||' '||(body->>'from')||' '||(body->>'to')||coalesce(' '||(body->>'d'),''), ', ' order by id) from admin_logs where kind <> 'submit_rule'"), 'submit_until 2027-01-15 2027-01-28 2027-01-06, submit_until 2027-01-15 2027-01-28');
  is('안의 함수는 밖에서 못 부름', x.q("select coalesce(string_agg(proname, ','), '없음') from pg_proc where pronamespace = 'public'::regnamespace and proname in ('_biz_today','_period_label','_periods','_weekly','_period_shown','_month_put','_shown_days','_submit_rule_clear') and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))"), '없음'); is('표는 밖에서 못 읽음', x.q("select coalesce(string_agg(relname, ','), '없음') from pg_class where relname in ('submit_rules','submit_periods','submit_sends') and (has_table_privilege('anon', oid, 'select') or not relrowsecurity)"), '없음');
  is('팀 없이', x.call('super', 'admin_set_period', null, '2027-01-15', { open: true }) + x.call('super', 'admin_remind_period', null, '2027-01-15'), '!팀을 골라 주세요'.repeat(2)); }

// ── 6. 단위 바꾸기 ──
{ const x = open('tp_1'); is('지난 날', x.rule('2026-12-30'), '!오늘부터 고를 수 있어요'); is('마감이 받는 기간보다 김', x.rule('2027-01-15', 2, 15), '!마감을 다시 확인해 주세요'); is('마감은 14일까지', x.rule('2027-01-15', 2, 14), ''); is('첫날 고치기 (아직 아무도 안 냄)', x.rule('2027-01-22') + x.spans().split(' ')[0], '1/22~2/4'); is('마감만 고치기', x.rule('2027-01-22', 2, 5) + x.q(`select due from _periods(${T}) limit 1`), '2027-01-17');
  is('안 받은 달의 가운데로 미루기', x.rule('2027-02-12'), '!2월 1일부터 시작해 주세요'); is('멈추면 그대로', x.spans(), '1/22~2/4 2/5~2/18 2/19~3/4 3/5~3/18');
  is('한 달은 1일부터', x.rule('2027-03-12', null), '!한 달은 1일부터 시작해요'); is('3월부터 한 달', x.rule('2027-03-01', null) + x.spans(), '1/22~2/4 2/5~2/18 2/19~2/28'); is('3월은 달로 받음', x.call('t2Admin', 'admin_set_submit_open', '2027-03', true, T), ''); is('이미 한 달', x.rule('2027-03-01', null), '!이미 한 달이에요'); is('팀 관리자는 못 함', x.rule('2027-04-01', 2, 7, T, 't2Admin'), '!종합 관리자에게 문의해 주세요'); is('없는 팀', x.rule('2027-04-01', 2, 7, 999), '!팀을 찾을 수 없습니다'); }
{ const x = open('tp_1', '2027-01-20'); is('받지 않은 달의 가운데에서 시작하면 앞쪽을 아무도 안 받음', x.rule('2027-02-12'), '!2월 1일부터 시작해 주세요'); x.rule('2027-02-01'); x.send('t2Staff', '2027-02-01', [['d:2027-02-05', W]]); is('누가 낸 기간은 그대로', x.rule('2027-02-08'), '!2월 15일부터 바꿀 수 있어요'); is('겹치는 기간은 표가 막음', (() => { try { x.q(`insert into submit_periods(team_id, starts, ends) values (${T}, '2027-02-10', '2027-02-20')`); return '들어감'; } catch (e) { return /no_overlap/.test(e.stderr); } })(), true); }
{ const x = open('tp_1'); x.q(`insert into submission_answers(team_id, staff_id, ym, qkey, choice) select ${T}, 5, '2027-01', 'd:'||d::date, '${W}' from generate_series('2027-01-15'::timestamp, '2027-01-31', '1 day') d where extract(isodow from d) not in (2, 3)`); x.rule('2027-01-15'); is('여는 날에 모두 답이 있는 사람만 이어받음 (달을 넘는 기간은 아님)', x.q('select string_agg(starts||$$ $$||staff_id, $$,$$) from submit_sends'), '2027-01-15 5'); }
{ const x = open('tp_1', '2027-01-20'); x.rule('2027-02-01'); x.work('2027-03-05'); x.q(`insert into team_months(team_id, ym, published) values (${T}, '2027-03', true)`); is('한 달로 돌릴 때 안 보이던 근무가 갑자기 보이지 않음', x.see('t2Staff') + (x.rule('2027-03-01', null), x.see('t2Staff')), '없음없음'); }
{ const x = open('tp_1'); x.rule('2027-01-15'); x.work('2027-01-20'); x.work('2027-01-30'); x.set('2027-01-15', { published: true }); is('급히 되돌릴 때 한 달에 섞여 있으면 감춤', x.q(`select _submit_rule_clear(${T})`) + x.see('t2Staff'), '{"감춘 달": ["2027-01"]}없음'); }
{ const x = open('tp_1', '2027-01-03'); x.rule('2027-01-15'); x.send('t2Staff', '2027-01-15', [['d:2027-01-16', W]]); x.work('2027-01-20'); x.set('2027-01-15', { published: true }); const a = x.see('t2Staff'), b = x.q("select md5(string_agg(s::text, ',' order by id)) from submission_answers s"); x.q(readFileSync(join(ROOT, 'supabase-v2-periods-rollback.sql'), 'utf8')); is('되돌리기 SQL: 보이던 것과 답이 그대로', x.see('t2Staff') + x.q("select md5(string_agg(s::text, ',' order by id)) from submission_answers s"), a + b); }
{ const x = open('tp_1', '2027-01-03'); x.rule('2027-01-15'); x.q(`insert into staff(name, pin) values ('겹침', '1'), ('겹침', null)`); const [o, y] = x.q("select string_agg(id::text, ',' order by id) from staff where name = '겹침'").split(','); x.q(`insert into team_members(team_id, staff_id) values (${T}, ${y}); insert into submit_periods(team_id, starts, ends) values (${T}, '2027-01-15', '2027-01-28') on conflict do nothing; insert into submit_sends values (${T}, '2027-01-15', ${y})`); x.call('super', 'admin_merge_staff', +y, +o); is('계정을 합치면 낸 기록도', x.q('select string_agg(staff_id::text, $$,$$) from submit_sends'), o); }

// ── 7. 동시에: 진짜 연결 둘로 ──
{ const x = open('tp_1', '2027-01-03'); x.rule('2027-01-15'); const nap = ms => new Promise(r => setTimeout(r, ms)), hold = q => `begin; ${q}; select pg_sleep(0.7); commit;`, sub = (...l) => `select submit_period(5,'tk_t2Staff',${T},'2027-01-15',${lit(l.map(([qkey, choice]) => ({ qkey, choice })))})`, set = o => `select admin_set_period(3,'tk_t2Admin',${T},'2027-01-15',${lit(o)})`;
  const two = async (a, b) => { const p = psP(x.db, hold(a)); await nap(250); const t = Date.now(), r = await psP(x.db, b); return [await p, r, Date.now() - t]; };
  let r = await two(sub(['d:2027-01-16', W], ['d:2027-01-17', W]), sub(['d:2027-01-18', '출근불가능'])); is('두 기기에서 냄: 뒤의 것만 통째로', !r[0].e && !r[1].e && x.ans(), '2027-01 d:2027-01-18 출근불가능');
  r = await two(sub(['d:2027-01-16', W]), set({ open: false })); is('내는 중 마감: 기다렸다가 마감', !r[0].e && !r[1].e && r[2] > 200 && x.ans() + x.spans().split(' ')[0], `2027-01 d:2027-01-16 ${W}1/15~1/28`); x.set('2027-01-15', { open: true });
  r = await two(set({ open: false }), sub(['d:2027-01-17', W])); is('마감하는 중 냄: 거절', /제출 기간이 아니에요/.test(r[1].e || ''), true); x.set('2027-01-15', { open: true });
  r = await two(`select admin_set_submit_rule(1,'tk_super',${T},'2027-02-01',null)`, sub(['d:2027-01-17', W])); is('단위를 바꾸는 중 냄', !r[0].e && !r[1].e && x.ans(), `2027-01 d:2027-01-17 ${W}`);
  r = await two(set({ until: '2027-01-06' }), `select admin_set_period(1,'tk_super',${T},'2027-01-15','{"published":true}')`); is('두 관리자가 다른 칸을', x.q('select submit_until||$$ $$||published from submit_periods'), '2027-01-06 true'); }
ps('postgres', 'drop database if exists tp_1 with (force);');
console.log(bad ? `실패 ${bad}/${n}` : `제출 단위 ${n}건 통과`); process.exit(bad ? 1 : 0);
