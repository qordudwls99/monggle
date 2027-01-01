// notify 엣지 함수와 api/page.mjs 시험. run.mjs 가 만든 DB(teams_tpl)를 복사해 써요.
//   TEAMS_TEST_PG=<컨테이너> node tests/teams/run.mjs && TEAMS_TEST_PG=<컨테이너> node tests/teams/server.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), CT = process.env.TEAMS_TEST_PG;
if (!CT) { console.error('TEAMS_TEST_PG 가 필요해요'); process.exit(2); }
const DB = 'teams_srv', ps = (db, q) => execFileSync('docker', ['exec', '-i', CT, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-d', db], { input: q, stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim();
ps('postgres', `drop database if exists ${DB} with (force);`); ps('postgres', `create database ${DB} template teams_tpl;`);
let n = 0, bad = 0; const ok = (t, c, x = '') => { n++; if (!c) { bad++; console.log('실패 ' + t + ' → ' + x); } };
const X = JSON.parse(ps(DB, 'select t_targets()')), q = v => `'${String(v).replace(/'/g, "''")}'`;

// ── notify: supabase-js 와 web-push 를 흉내 내서 원본 그대로 돌려요 ──
const from = tb => { let cols = '*', set = null, del = false; const w = []; const col = k => k.includes('->>') ? k.replace(/->>(\w+)/, "->>'$1'") : k; const b = {
  select: c => (cols = c, b), update: o => (set = o, b), delete: () => (del = true, b), eq: (k, v) => (w.push(`${col(k)} = ${q(v)}`), b), in: (k, v) => (w.push(v.length ? `${col(k)} in (${v.map(q)})` : 'false'), b), is: k => (w.push(`${k} is null`), b), gt: (k, v) => (w.push(`${k} > ${q(v)}`), b) };
  const run = () => { const wh = w.length ? ' where ' + w.join(' and ') : ''; try { if (set) return { data: JSON.parse(ps(DB, `with u as (update ${tb} set ${Object.entries(set).map(([k, v]) => `${k} = ${q(v)}`)}${wh} returning ${cols}) select coalesce(json_agg(u), '[]') from u`)), error: null }; return { data: JSON.parse(ps(DB, `select coalesce(json_agg(x), '[]') from (select ${cols} from ${tb}${wh}) x`)), error: null }; } catch (e) { return { data: null, error: { message: e.message } }; } };
  b.maybeSingle = async () => { const r = run(); return r.error ? r : { data: r.data[0] ?? null, error: null }; }; b.then = (f, g) => Promise.resolve(run()).then(f, g); return b; };
let sent = [], handler; globalThis.__s = { webpush: { setVapidDetails() {}, sendNotification: async s => { sent.push(s.endpoint); } }, createClient: () => ({ from }), Deno: { serve: f => { handler = f; }, env: { get: () => 'x' } } };
const dir = mkdtempSync(join(tmpdir(), 'moe-')); writeFileSync(join(dir, 'n.mts'), 'const { webpush, createClient, Deno } = (globalThis as any).__s;\n' + readFileSync(join(ROOT, 'supabase-functions/notify/index.ts'), 'utf8').replace(/^import .*$/gm, ''));
await import(join(dir, 'n.mts')); rmSync(dir, { recursive: true });
ps(DB, "insert into push_subscriptions(staff_id,endpoint,p256dh,auth) select id, name, 'a', 'b' from staff;");
const ID = { super: 1, homeAdmin: 2, t2Admin: 3, homeStaff: 4, t2Staff: 5, dual: 6, waiting: 7 };
const push = async (r, body) => { sent = []; const res = await handler(new Request('http://x', { method: 'POST', body: JSON.stringify({ staff_id: ID[r], token: 'tk_' + r, ...body }) })); return { s: res.status, j: await res.json(), to: [...new Set(sent)].sort().join() }; };
const HA = 'HMK관리,HMK관리둘,총괄', is = (t, r, to) => ok(t, r.to === to, `${r.s} ${JSON.stringify(r.j)} ${r.to}`);
is('본점 대타 → 본점 관리자와 종합', await push('homeStaff', { to: 'admins', shift_id: X.home.shift }), HA);
is('두 팀 직원의 새 팀 신청 → 새 팀 관리자와 종합', await push('dual', { to: 'admins', shift_id: X.t2.shift }), 'TMK관리,총괄');
is('두 팀 직원, 옛 화면 → 기본 팀', await push('dual', { to: 'admins' }), HA);
is('새 팀 직원, 옛 화면 → 새 팀', await push('t2Staff', { to: 'admins' }), 'TMK관리,총괄');
is('남의 팀 근무 번호 → 안 감', await push('homeStaff', { to: 'admins', shift_id: X.t2.shift }), ''); is('없는 번호 → 안 감', await push('homeStaff', { to: 'admins', shift_id: 999999 }), ''); is('팀 없는 사람 → 안 감', await push('waiting', { to: 'admins' }), '');
is('댓글: 우리 팀 글', await push('homeStaff', { request_id: X.home.req, body: 'a' }), 'HMK사람'); is('댓글: 남의 팀 글', await push('homeStaff', { request_id: X.t2.req, body: 'a' }), '');
{ const c = id => ps(DB, `insert into swap_comments(request_id, author_id, body) values (${X.home.req}, ${id}, 'x')`), say = () => push('homeAdmin', { request_id: X.home.req, body: 'a' }); c(4); c(6); c(1); is('댓글: 쓴 사람들', await say(), 'HMK사람,HMK직원,두팀,총괄');
  ps(DB, `select admin_set_member(1,'tk_super',${X.home.team},4,'none')`); is('댓글: 퇴사한 사람에게는 안 감', await say(), 'HMK사람,두팀,총괄'); ps(DB, `select admin_set_member(1,'tk_super',${X.home.team},6,'none')`); is('댓글: 그 팀에서만 빠진 사람에게도 안 감', await say(), 'HMK사람,총괄');
  is('퇴사한 사람의 켜 둔 로그인으로는 아무에게도 안 감', await push('homeStaff', { to: 'admins' }), ''); is('퇴사한 사람의 댓글 알림', await push('homeStaff', { request_id: X.home.req, body: 'a' }), '');
  for (const id of [4, 6]) ps(DB, `select admin_set_member(1,'tk_super',${X.home.team},${id},'staff')`); is('댓글: 다시 넣으면 다시 감', await say(), 'HMK사람,HMK직원,두팀,총괄'); }
ps(DB, `select admin_set_published(3,'tk_t2Admin','2027-02',true)`); ps(DB, `select admin_set_published(2,'tk_homeAdmin','2027-02',true)`);
is('본점 관리자가 새 팀 공개 알림을 못 보냄', await push('homeAdmin', { event: 'published', ym: '2027-02', team: X.t2.team }), '');
{ const r = await push('t2Admin', { event: 'published', ym: '2027-02', team: X.t2.team }); ok('새 팀 공개 → 새 팀만', /TMK직원/.test(r.to) && /두팀/.test(r.to) && !/HMK|총괄/.test(r.to), r.to); }
{ const r = await push('homeAdmin', { event: 'published', ym: '2027-02' }); ok('본점 공개(팀 안 보냄) → 본점만', /HMK직원/.test(r.to) && !/TMK/.test(r.to), r.to); }
is('같은 알림은 한 번만', await push('homeAdmin', { event: 'published', ym: '2027-02' }), ''); ok('직원은 공개 알림 못 보냄', (await push('homeStaff', { event: 'published', ym: '2027-02' })).s === 403);
{ ps(DB, `select admin_remind_mateyou_link(3,'tk_t2Admin')`); is('새 팀 연결 알림을 본점 관리자가 못 가져감', await push('homeAdmin', { event: 'remind_mateyou_link' }), ''); const r = await push('t2Admin', { event: 'remind_mateyou_link', team: X.t2.team }); ok('새 팀 연결 알림', /TMK직원/.test(r.to) && !/HMK/.test(r.to), r.to); }
{ ps(DB, `select admin_send_notice(3,'tk_t2Admin',${X.t2.team},'회의',null)`); is('새 팀 공지를 본점 관리자가 못 가져감', await push('homeAdmin', { event: 'notice', team: X.t2.team }), ''); is('공지: 팀을 안 보내면 아무에게도', await push('t2Admin', { event: 'notice' }), ''); ok('직원은 공지 못 보냄', (await push('t2Staff', { event: 'notice', team: X.t2.team })).s === 403); const r = await push('t2Admin', { event: 'notice', team: X.t2.team }); ok('공지는 그 팀에만', /TMK직원/.test(r.to) && !/HMK|총괄/.test(r.to), r.to); is('공지는 한 번만', await push('t2Admin', { event: 'notice', team: X.t2.team }), ''); }
{ ps(DB, `update stores set hidden=false where team_id=${X.t2.team}; insert into mateyou_sessions values (_token_hash('tk_homeStaff')); update staff set mateyou_member_id=gen_random_uuid(), mateyou_pin_tag=_mateyou_pin_tag(pin), mateyou_pp=true where id=4; select join_teams(4,'tk_homeStaff',array[${X.t2.team}]::bigint[])`);
  is('새 직원 알림을 다른 사람이 못 가져감', await push('t2Staff', { event: 'team_joined', team: X.t2.team }), ''); const r = await push('homeStaff', { event: 'team_joined', team: X.t2.team }); ok('새 직원 알림은 그 팀 관리자에게', /TMK관리/.test(r.to) && !/HMK|TMK직원/.test(r.to), r.to); is('새 직원 알림은 한 번만', await push('homeStaff', { event: 'team_joined', team: X.t2.team }), '');
  ps(DB, `delete from team_members where staff_id=4 and team_id=${X.t2.team}; delete from team_removed; delete from mateyou_sessions; update stores set hidden=true where team_id=${X.t2.team}; update staff set mateyou_member_id=null, mateyou_pin_tag=null, mateyou_pp=null where id=4`); }
// 주 단위 팀의 기간 (supabase-v2-periods.sql): 두 팀 모두 4/5~4/18 을 받는 중이에요
{ const t2 = { team: X.t2.team, from: '2027-04-05' }; ps(DB, `select admin_remind_period(3,'tk_t2Admin',${X.t2.team},'2027-04-05')`); is('기간 재촉을 본점 관리자가 못 가져감', await push('homeAdmin', { event: 'remind_submission', ...t2 }), ''); is('기간 재촉: 다른 기간', await push('t2Admin', { event: 'remind_submission', ...t2, from: '2027-04-19' }), '');
  const r = await push('t2Admin', { event: 'remind_submission', ...t2 }); ok('기간 재촉 → 새 팀만', /TMK직원/.test(r.to) && !/HMK/.test(r.to), r.to); is('기간 재촉은 한 번만', await push('t2Admin', { event: 'remind_submission', ...t2 }), ''); ok('이상한 첫날은 400', (await push('t2Admin', { event: 'published', ...t2, from: '4월' })).s === 400);
  is('공개 전에는 공개 알림이 안 감', await push('t2Admin', { event: 'published', ...t2 }), ''); ps(DB, `select admin_set_period(3,'tk_t2Admin',${X.t2.team},'2027-04-05','{"published":true}')`); is('기간 공개: 팀을 안 보내면 아무에게도', await push('t2Admin', { event: 'published', from: '2027-04-05' }), ''); is('직원은 기간 공개 알림을 못 보냄', await push('t2Staff', { event: 'published', ...t2 }), '');
  const p = await push('t2Admin', { event: 'published', ...t2 }); ok('기간 공개 → 새 팀만', /TMK직원/.test(p.to) && !/HMK/.test(p.to), p.to); }
{ const app = X.t2.app; ps(DB, `select admin_approve_application(3,'tk_t2Admin',${app})`); is('남의 팀 신청 결정 알림', await push('homeAdmin', { event: 'application_decided', app_id: app }), ''); is('우리 팀 신청 결정 알림', await push('t2Admin', { event: 'application_decided', app_id: app }), 'TMK사람'); }

// ── 같은 이름: 손님 월간은 사람 번호로 겹침을 없애요 (이름으로 하면 두 사람이 한 명이 돼요) ──
{ const h = readFileSync(join(ROOT, 'v2/main.html'), 'utf8'), src = (h.match(/uniq = \[\.\.\.new Map\(\[.*?\]\.map\((s=>.*?)\)\)\.values\(\)\]/) || [])[1];
  const key = src && new Function('nameOf', 'return ' + src)(s => s.n); ok('손님 월간: 같은 이름 두 사람과 게스트', !!key && new Set([{ n: '하나', staff_id: 1 }, { n: '하나', staff_id: 2 }, { n: '하나', staff_id: 2 }, { n: '하나', staff_id: null }].map(x => key(x)[0])).size === 3, src);
  ok('같은 이름 구분은 토큰을 붙여 읽어요', /rpc\/same_names/.test(readFileSync(join(ROOT, 'v2/staff-src/js/00-config.js'), 'utf8'))); }

// ── 페이지 함수 ──
const srv = createServer((req, res) => { let b = ''; req.on('data', d => b += d).on('end', () => { try { res.end(ps(DB, `set role anon; select coalesce(json_agg(x), '[]') from guest_team(${q(JSON.parse(b).p_slug)}) x`)); } catch (e) { res.statusCode = 500; res.end('{}'); } }); });
await new Promise(r => srv.listen(0, '127.0.0.1', r)); process.env.PAGE_API = `http://127.0.0.1:${srv.address().port}`; process.chdir(ROOT);
const { GET, render } = await import(join(ROOT, 'api/page.mjs'));
const page = async s => { const r = await GET(new Request('http://x/api/page?slug=' + encodeURIComponent(s))); return { s: r.status, c: r.headers.get('cache-control'), t: await r.text() }; };
{ const a = await page('lab'), b = await page('nope'), c = await page('staff'), d = await page('../x'); for (const [k, r] of [['안 연 주소', a], ['없는 주소', b], ['막힌 글자', c], ['이상한 글자', d]]) ok(`${k}: 404 no-store`, r.s === 404 && r.c === 'no-store', r.s + r.c); ok('안 연 주소 = 없는 주소', a.t === b.t); }
ps(DB, `update stores set hidden=false where name='시험점'; update teams set title='<b>"제목"&', og_text='글''"><script>x</script>', og_image='https://img.example/a.png?a=1&b=2' where slug='lab'`);
{ const r = await page('lab'), h = r.t.slice(0, r.t.indexOf('<style')); ok('연 주소 200', r.s === 200, r.s); ok('본점 매장 이름이 머리에 없음', !/데빌|메이드|마츠리|모에 스케줄/.test(h), (h.match(/.*(데빌|모에 스케줄).*/) || [])[0]); ok('이스케이프', !h.includes('<script>x') && !h.includes('<b>') && h.includes('&lt;b&gt;&quot;제목&quot;&amp;'), h.slice(0, 900));
  ok('주소', h.includes('<meta property="og:url" content="https://www.moetable.com/lab" />') && h.includes('<link rel="canonical" href="https://www.moetable.com/lab" />')); ok('그림', h.includes('content="https://img.example/a.png?a=1&amp;b=2"') && !h.includes('og.jpg')); ok('본문은 그대로', r.t.slice(r.t.indexOf('<style')) === readFileSync('v2/main.html', 'utf8').slice(readFileSync('v2/main.html', 'utf8').indexOf('<style'))); }
{ let e = ''; try { render('<title>x</title>', { slug: 'lab' }); } catch (x) { e = x.message; } ok('main.html 이 바뀌면 멈춤', /main\.html/.test(e)); }
ps(DB, `alter function guest_team(text) rename to gt2`); ok('DB 오류는 503 no-store', (r => r.s === 503 && r.c === 'no-store')(await page('lab')));
srv.close(); ps('postgres', `drop database ${DB} with (force);`); console.log(`${bad ? '실패' : '통과'}  notify 와 페이지 함수 ${n}건${bad ? `, 실패 ${bad}` : ''}`); process.exit(bad ? 1 : 0);
