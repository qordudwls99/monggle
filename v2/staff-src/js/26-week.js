// 요일별 기본 인원 표 (supabase-v2-store-week.sql): 매장 고치기 창의 일곱 줄, 하루만 다르게 고치기 (A.setNeed).
// 모자란 수를 빈자리로 셈하는 곳은 A.store.day 예요. DB 에 함수가 없으면 표를 숨기고 아무것도 보내지 않아요
{
  const A = window.App;
  const DOW = ['월', '화', '수', '목', '금', '토', '일'];   // dow 1 … 7
  const html = () => '<div class="fld-l" data-wk hidden>여는 요일과 기본 인원<div class="wk"></div><p class="wk-left" aria-live="polite" hidden></p></div>';
  // { name, night() → 야간이 있는 매장인지 } → { changed() → 보낼 일곱 줄이나 null, paint() }
  function bind(el, { name, night }) {
    const root = el.querySelector('[data-wk]'), box = root.querySelector('.wk'), left = root.querySelector('.wk-left'), s = A.session;
    let days = null, was = '', seq = 0;
    const call = closed => A.api.direct('admin_store_week', { p_admin_id: s.id, p_pin: s.pin, p_name: name, p_closed: closed });
    const out = () => days.map(d => ({ dow: d.dow, open: d.open, day: d.open ? d.day : null, night: d.open && night() ? d.night : null }));
    const field = (d, k, label) => `<input class="fld" inputmode="numeric" pattern="[0-9]*" maxlength="2" data-wd="${d.dow}" data-k="${k}" value="${d[k] ?? ''}" placeholder="–" aria-label="${DOW[d.dow - 1]}요일 ${label} 인원"${d.open ? '' : ' disabled'}>`;
    const paint = () => {
      if (!days) return;
      const n = night();
      box.classList.toggle('two', n);
      box.innerHTML = `<span></span><span class="wk-h">주간</span>${n ? '<span class="wk-h">야간</span>' : ''}<span></span>` + days.map(d => `<b class="${d.dow === 7 ? 'sun' : d.dow === 6 ? 'sat' : ''}${d.open ? '' : ' off'}">${DOW[d.dow - 1]}</b>${field(d, 'day', '주간')}${n ? field(d, 'night', '야간') : ''}<button type="button" class="wk-o" data-wo="${d.dow}" aria-pressed="${d.open}" aria-label="${DOW[d.dow - 1]}요일 ${d.open ? '열어요' : '쉬어요'}">${d.open ? '영업' : '휴무'}</button>`).join('');
    };
    const showLeft = j => {
      const t = [[j.shifts, '근무'], [j.nights, '야간'], [j.hopes, '희망']].filter(x => x[0]).map(x => `${x[1]} ${x[0]}건`).join(', ');
      left.hidden = !t; left.textContent = t ? `휴무 요일에 ${t}이 남아 있어요${j.shifts + j.nights ? '. 근무가 있는 날은 계속 열려요' : ''}` : '';
    };
    box.addEventListener('input', e => { const i = e.target.closest('[data-wd]'); if (!i) return; i.value = i.value.replace(/\D/g, ''); days[i.dataset.wd - 1][i.dataset.k] = i.value === '' ? null : +i.value; });
    box.addEventListener('focusin', e => { if (e.target.select) e.target.select(); });
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-wo]'); if (!b) return;
      const d = days[b.dataset.wo - 1];
      if (d.open && days.filter(x => x.open).length === 1) { A.toast('여는 요일이 하나는 있어야 해요', true); return; }
      d.open = !d.open; paint(); box.querySelector(`[data-wo="${d.dow}"]`).focus();
      const me = ++seq, r = await call(days.filter(x => !x.open).map(x => x.dow));
      if (me === seq && !r.error && r.data) showLeft(r.data);
    });
    if (A.storesLive && s) call(null).then(r => { if (r.error || !r.data || !root.isConnected) return; days = r.data.days; was = JSON.stringify(out()); root.hidden = false; paint(); showLeft(r.data); });
    return { paint, changed: () => { if (!days) return null; const o = out(); return JSON.stringify(o) === was ? null : o; } };
  }
  A.weekEdit = { html, bind };

  // 그날만 다르게: k 'day' 주간 · 'night' 야간, v 새 인원 (null 이면 요일 값으로)
  A.setNeed = async (ds, wp, k, v) => {
    const i = A.store.day(ds, wp), keep = x => i[x + 'Need'] === i[x + 'Base'] ? null : i[x + 'Need'], val = v != null && v === i[k + 'Base'] ? null : v;
    return await A.api.rpc('admin_set_day_plan', { p_admin_id: A.session.id, p_date: ds, p_workplace: wp, p_day: k === 'day' ? val : keep('day'), p_night: k === 'night' ? val : keep('night') }) !== false;
  };
}
