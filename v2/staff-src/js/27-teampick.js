// 일하는 팀 고르기 (supabase-v2-team-pick.sql). 메이트유로 로그인한 바로 다음에 한 번 물어요. 처음 온 사람은 팀이 생길 때까지 물어요.
// 나중에 더하기는 내 정보의 「일하는 팀」. 이름 · PIN 으로 들어와 있으면 메이트유 로그인을 먼저 열고, 다녀오면 고르기를 이어서 보여요.
// 빠지기는 없어요 (관리자가 빼요). DB 에 함수가 없으면 아무것도 보이지 않아요
{
  const A = window.App, esc = A.esc;
  const WANT = 'team_pick';   // 메이트유에 다녀온 뒤 이어서 열기
  const mark = v => { try { if (v) localStorage.setItem(WANT, String(Date.now())); else localStorage.removeItem(WANT); } catch (e) { /* 다녀와서 다시 눌러요 */ } };
  const wanted = () => { try { return Date.now() - Number(localStorage.getItem(WANT) || 0) < 15 * 60e3; } catch (e) { return false; } };
  async function choices() {
    const s = A.session; if (!s) return null;
    const r = await A.api.direct('my_team_choices', { p_staff_id: s.id, p_pin: s.pin });
    return r.error || !A.session || A.session.id !== s.id ? null : r.data;
  }
  const logo = s => /^https:\/\//.test(s.logo_url || '') ? esc(s.logo_url) : A.baseLogo(s.name, s.color);
  const names = t => (t.stores || []).map(s => s.name).join(', ') || t.name || '';

  let open = null;
  // 닫히면 끝나는 약속을 돌려줘요
  function sheet(c) {
    if (open) return open;
    const s = A.session, on = new Set(), had = c.teams.some(t => t.mine); let busy = false, sent = false;
    const send = async ids => { const r = await A.api.rpc('join_teams', { p_staff_id: s.id, p_teams: ids }, { quiet: !ids.length }); if (r !== false) sent = true; return r; };
    open = new Promise(done => A.sheet({
      title: '일하는 팀',
      html: `<div class="tp">${c.teams.map(t => `<button type="button" class="lrow" data-tp="${t.id}" aria-pressed="${t.mine}"${t.mine ? ' disabled' : ''}><span class="tp-lg">${(t.stores || []).slice(0, 4).map(x => `<img src="${logo(x)}" alt="">`).join('')}</span><span class="lm"><span class="lt">${esc(names(t))}</span></span><span class="tp-c">${A.ICON.check}</span></button>`).join('')}</div>`,
      actions: [{ label: '확인', kind: 'primary', onClick: async close => {
        if (busy) return; busy = true;
        const ids = [...on], got = await send(ids); busy = false;
        if (got === false) return;
        close();
        if (!ids.length) return;
        (Array.isArray(got) ? got : []).forEach(team => A.api.notify({ event: 'team_joined', team }));
        A.store.invalidateAll(); await A.render({ keep: true });
        A.toast('팀에 들어왔어요');
      } }],
      onOpen: el => {
        document.getElementById('toast').classList.remove('show');   // 로그인 알림이 고를 팀을 가려요
        const ok = el.querySelector('.sheet-a .primary'), paint = () => { ok.disabled = !had && !on.size; };
        el.querySelectorAll('[data-tp]:not(:disabled)').forEach(b => b.onclick = () => { const id = Number(b.dataset.tp); if (!on.delete(id)) on.add(id); b.setAttribute('aria-pressed', String(on.has(id))); paint(); });
        paint();
      },
      onClose: () => { if (had && c.ask && !sent) send([]); open = null; done(true); },   // 그냥 닫아도 물어본 것으로 쳐요
    }));
    return open;
  }
  // 메이트유로 로그인한 다음 (04-auth.js). 보여 줬으면 닫힐 때까지 기다려요
  async function next() {
    const want = wanted(); mark(false);
    const c = await choices();
    return !!c && c.via && (c.ask || (want && c.more)) ? sheet(c) : false;
  }
  // 눌러서 열기: 내 정보, 팀이 없는 화면
  async function start() {
    const c = await choices();
    if (!c || !c.more) { A.toast('더 고를 팀이 없어요'); return; }
    if (c.via) return void sheet(c);
    mark(true); A.auth.connectMateyou();
  }
  // 내 정보의 한 줄
  async function row(btn, close) {
    const c = await choices(); if (!c || !btn.isConnected || (A.isSuper() && !c.teams.length)) return;
    btn.hidden = false; btn.querySelector('small').textContent = c.teams.filter(t => t.mine).map(t => t.name).join(', ') || '없음';
    if (c.more && A.MATEYOU_ON) btn.onclick = () => { close(); start(); }; else { btn.disabled = true; btn.classList.add('ro'); const v = btn.querySelector(':scope > svg'); if (v) v.remove(); }
  }
  // 팀이 없는 화면: 고를 팀이 남아 있나
  async function any() { const c = await choices(); return !!c && !!c.more; }
  // 관리 화면의 「뺀 사람」. el 끝에 붙여요. 뺀 사람이 없거나 DB 에 함수가 없으면 아무것도 안 보여요
  async function removedList() {
    const s = A.session; if (!s || !A.teamsLive) return [];
    const r = await A.api.direct('admin_removed', { p_admin_id: s.id, p_pin: s.pin, p_team: A.teamId() }); return r.error ? [] : (r.data || []).map(x => ({ ...x, name: A.store.nameOf(x.id, x.name) }));
  }
  function removed(el, l) {
    const team = A.teamId(), r = { data: l }; if (!l.length) return;
    const sec = document.createElement('section'); sec.className = 'ad-s'; sec.id = 'adRemoved';
    sec.innerHTML = `<div class="ad-sh"><h2>뺀 사람</h2><span>${r.data.length}명</span></div>${r.data.map(x => `<div class="lrow ad-ac">${A.avatar(x.name)}<span class="lm"><span class="lt">${A.nm(x.name)}</span></span><button class="btn sm hit" data-restore="${x.id}" aria-label="${esc(x.name)}님을 다시 넣기">다시 넣기</button></div>`).join('')}`;
    sec.querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      if (await A.api.rpc('admin_restore_member', { p_admin_id: A.session.id, p_team: team, p_staff_id: Number(b.dataset.restore) }) === false) { b.disabled = false; return; }
      A.store.invalidateAll(); await A.render({ keep: true }); A.toast('다시 넣었어요');
    });
    el.append(sec);
  }
  A.teamPick = { next, start, row, any, removed, removedList };
}
