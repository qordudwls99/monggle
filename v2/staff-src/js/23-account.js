// 내 정보 (운영 staff.html 1120-1229): 사진 바꾸기(280 정사각 자르기 → 256×256 JPEG q0.85), 인스타(my_profile / set_my_instagram),
// PIN 바꾸기(6자리, 지금 PIN 칸 없음: set_my_pin), 푸시 켜기, 로그아웃. 임시 PIN 로그인이면 A.onTempPin 이 PIN 바꾸기를 열어요
{
  const A = window.App;
  const esc = A.esc;
  const D = 280, OUT = 256;   // 화면 자르기 칸 / 올릴 크기 (운영 CROP_D, S)

  // ── 사진 고르기 → 자르기 ──
  // logo: 매장 로고용. { color, onBlob } 을 주면 올리지 않고 자른 그림만 onBlob 으로 넘겨요
  function pickPhoto(onDone, logo) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    if (A.fresh) A.fresh.hold();   // 사진을 고르고 돌아오는 순간 새로고침되지 않게
    inp.onchange = () => {
      const file = inp.files && inp.files[0]; if (!file) return;
      const rd = new FileReader();
      rd.onload = () => {
        const img = new Image();
        img.onload = () => openCrop(img, onDone, logo);
        img.onerror = () => A.toast('이미지를 읽지 못했어요', true);
        img.src = rd.result;
      };
      rd.onerror = () => A.toast('파일을 읽지 못했어요', true);
      rd.readAsDataURL(file);
    };
    inp.click();
  }
  // 로고의 바탕색과, 글자가 동그라미 밖으로 나가지 않는 처음 크기 · 자리. 작게 그려서 테두리 색과 다른 곳만 로고로 봐요
  function logoFit(img, color) {
    const W = img.width, H = img.height, k = Math.min(1, 200 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, at = (x, y) => (y * w + x) * 4;
    const edge = [];
    for (let x = 0; x < w; x++) edge.push(at(x, 0), at(x, h - 1));
    for (let y = 0; y < h; y++) edge.push(at(0, y), at(w - 1, y));
    let clear = 0; for (let i = 3; i < px.length; i += 4) if (px[i] < 16) clear++;
    const alpha = clear > w * h * .01, mid = j => edge.map(i => px[i + j]).sort((a, b) => a - b)[edge.length >> 1], bg = [mid(0), mid(1), mid(2)];
    const off = i => Math.max(Math.abs(px[i] - bg[0]), Math.abs(px[i + 1] - bg[1]), Math.abs(px[i + 2] - bg[2]));
    const flat = alpha || edge.filter(i => off(i) < 30).length > edge.length * .92;
    // 테두리까지 그림이 찬 사진: 정사각에 가까우면 동그라미를 채우고, 길면 통째로 넣어요
    const all = { bg: `rgb(${bg})`, s: D / Math.hypot(W, H), cx: W / 2, cy: H / 2 };
    if (!flat) return Math.max(W, H) / Math.min(W, H) < 1.34 ? { ...all, s: Math.max(D / W, D / H) } : all;
    const pts = []; let x0 = w, x1 = -1, y0 = h, y1 = -1, lum = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = at(x, y); if (alpha ? px[i + 3] < 40 : off(i) < 40) continue;
      pts.push([x + .5, y + .5]); lum += (px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11) / 255;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    }
    if (!pts.length) return all;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.max(...pts.map(p => Math.hypot(p[0] - cx, p[1] - cy)), 1);
    const round = r < Math.max(x1 - x0, y1 - y0) / 2 * 1.06 && Math.min(x1 - x0, y1 - y0) > Math.max(x1 - x0, y1 - y0) * .9;   // 이미 둥근 로고는 꽉 채워요
    // 투명한 곳은 흰색. 로고가 흰색에 가까우면 안 보이니 매장 색
    return { bg: alpha ? (lum / pts.length > .82 ? color : '#fff') : all.bg, s: D / 2 * (round ? 1 : .88) / r * k, cx: cx / k, cy: cy / k };
  }
  function openCrop(img, onDone, logo) {
    const fit = logo && logoFit(img, logo.color), out = logo ? 512 : OUT, bg = fit ? fit.bg : '#fff';   // 투명한 PNG 가 검게 나오지 않게
    const cover = Math.max(D / img.width, D / img.height), least = fit ? Math.min(fit.s, D / Math.hypot(img.width, img.height)) : cover;
    const st = { img, base: least, zoom: fit ? fit.s / least : 1, x: 0, y: 0 }, most = fit ? Math.max(3 * st.zoom, 3 * cover / least) : 3;
    const sc = () => st.base * st.zoom;
    const center = () => { const [cx, cy] = fit ? [fit.cx, fit.cy] : [img.width / 2, img.height / 2]; st.x = D / 2 - cx * sc(); st.y = D / 2 - cy * sc(); };
    const clamp = () => {
      const w = img.width * sc(), h = img.height * sc();
      if (fit) { st.x = Math.min(D / 2, Math.max(D / 2 - w, st.x)); st.y = Math.min(D / 2, Math.max(D / 2 - h, st.y)); return; }   // 로고는 여백이 있어도 돼요
      st.x = Math.min(0, Math.max(D - w, st.x)); st.y = Math.min(0, Math.max(D - h, st.y));
    };
    let cv, ctx;
    const draw = () => { ctx.clearRect(0, 0, D, D); if (fit) { ctx.fillStyle = bg; ctx.fillRect(0, 0, D, D); } ctx.drawImage(img, st.x, st.y, img.width * sc(), img.height * sc()); };
    let busy = false;
    A.sheet({
      title: logo ? '로고 자르기' : '사진 자르기',
      html: `<div class="crop-wrap${logo ? ' logo' : ''}"><canvas class="crop-cv" width="${D}" height="${D}" aria-label="끌어서 자리 맞추기"></canvas><div class="crop-ring"></div></div>
        <label class="fld-l">크기<input type="range" class="crop-zoom" min="1" max="${most}" step="0.01" value="${st.zoom}" aria-label="사진 크기"></label>`,
      actions: [{ label: '취소' }, { label: '이 사진으로', kind: 'primary', onClick: (close, el) => {
        if (busy) return; busy = true;
        const c = document.createElement('canvas'); c.width = out; c.height = out;
        const g = c.getContext('2d'), r = out / D;
        g.fillStyle = bg; g.fillRect(0, 0, out, out); g.imageSmoothingQuality = 'high';
        g.drawImage(img, st.x * r, st.y * r, img.width * sc() * r, img.height * sc() * r);
        c.toBlob(async blob => {
          close();
          if (!blob) { A.toast('사진을 만들지 못했어요', true); return; }
          if (logo) { logo.onBlob(blob); return; }
          // uploadAvatar 가 올리기 + set_my_avatar + auth.update({avatar}) + 알림까지 해요
          const url = await A.api.uploadAvatar(blob);
          if (url === false) return;
          A.store.invalidateAll();
          await A.render({ keep: true });
          if (onDone) onDone(url);
        }, 'image/jpeg', logo ? 0.92 : 0.85);
      } }],
      onOpen: el => {
        cv = el.querySelector('.crop-cv'); ctx = cv.getContext('2d'); ctx.imageSmoothingQuality = 'high';
        center(); draw();
        const zoom = el.querySelector('.crop-zoom');
        zoom.oninput = () => {
          const prev = sc(); st.zoom = Number(zoom.value); const now = sc();
          st.x = D / 2 - (D / 2 - st.x) * (now / prev); st.y = D / 2 - (D / 2 - st.y) * (now / prev);
          clamp(); draw();
        };
        // 끌기: 포인터를 붙잡아서 바깥에서 놓아도 시트가 닫히지 않게
        let drag = null;
        cv.addEventListener('pointerdown', e => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { cv.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
        cv.addEventListener('pointermove', e => {
          if (!drag || e.pointerId !== drag.id) return;
          const k = D / cv.getBoundingClientRect().width;   // 좁은 화면에서는 캔버스가 작게 보여요
          st.x += (e.clientX - drag.x) * k; st.y += (e.clientY - drag.y) * k;
          drag.x = e.clientX; drag.y = e.clientY;
          clamp(); draw();
        });
        const end = e => { if (drag && e.pointerId === drag.id) { drag = null; try { cv.releasePointerCapture(e.pointerId); } catch (_) {} } };
        cv.addEventListener('pointerup', end);
        cv.addEventListener('pointercancel', end);
        cv.addEventListener('click', e => e.stopPropagation());
      },
    });
  }

  // ── 메이트유 로그인 뒤 사진 (2026-11-09 사장님) ──
  //    모에 · 메이트유 사진이 둘 다 있고 다르면 고르기, 모에에만 없으면 서버가 이미 가져왔어요, 둘 다 없으면 올리기(건너뛰기).
  //    고르거나 건너뛰면 이 기기에서는 다시 묻지 않아요 (메이트유 사진이 바뀌면 다시 골라요)
  const ASK = id => `photo_ask:${id}`;
  const askGet = id => { try { return localStorage.getItem(ASK(id)); } catch (e) { return null; } };
  const askSet = (id, v) => { try { localStorage.setItem(ASK(id), v); } catch (e) { /* 기억 못 해도 괜찮아요 */ } };
  async function afterMateyou() {
    const s = A.session; if (!s) return;
    const r = await A.api.direct('my_profile', { p_staff_id: s.id, p_pin: s.pin });
    if (r.error || !r.data || !r.data.mateyou || !A.session || A.session.id !== s.id) return;
    const cur = r.data.avatar_url || null, my = r.data.mateyou.avatar || null;
    if (cur !== (A.session.avatar || null)) A.auth.update({ avatar: cur });
    if (cur && my && cur !== my) { if (askGet(s.id) !== my) openCompare(cur, my); }
    else if (!cur && !my && askGet(s.id) !== 'skip') openUpload();
  }
  function openCompare(cur, my) {
    const s = A.session;
    let pick = 'cur', busy = false;
    const opt = (k, url, label, on) => `<button type="button" class="ph-opt${on ? ' on' : ''}" data-k="${k}" role="radio" aria-checked="${on}">${A.avatar({ name: s.name, avatar: url }, 'av ph-av')}<span>${label}</span></button>`;
    A.sheet({
      title: '프로필 사진',
      html: `<div class="ph-cmp" role="radiogroup" aria-label="프로필 사진">${opt('cur', cur, '지금 사진', true)}${opt('my', my, '메이트유 사진', false)}</div>`,
      actions: [{ label: '이 사진으로', kind: 'primary', onClick: async (close, el) => {
        if (busy) return;
        if (pick === 'cur') { askSet(s.id, my); close(); return; }
        const btn = el.querySelector('.sheet-a .primary');
        busy = true; if (btn) btn.setAttribute('aria-busy', 'true');
        const url = await A.api.rpc('use_mateyou_avatar', { p_staff_id: s.id });
        busy = false; if (btn) btn.removeAttribute('aria-busy');
        if (url === false || typeof url !== 'string') return;
        askSet(s.id, my);
        A.auth.update({ avatar: url });
        close();
        A.store.invalidateAll();
        await A.render({ keep: true });
        A.toast('사진을 바꿨어요');
      } }],
      onOpen: el => el.querySelectorAll('.ph-opt').forEach(b => b.addEventListener('click', () => {
        pick = b.dataset.k;
        el.querySelectorAll('.ph-opt').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
      })),
    });
  }
  function openUpload() {
    const s = A.session;
    A.sheet({
      title: '프로필 사진',
      html: `<div class="ph-one">${A.avatar({ name: s.name }, 'av ph-av')}</div>`,
      actions: [
        { label: '건너뛰기', onClick: close => { askSet(s.id, 'skip'); close(); } },
        { label: '사진 올리기', kind: 'primary', onClick: close => { pickPhoto(); close(); } },   // 파일 고르기는 누른 순간에 열어야 해요
      ],
    });
  }

  // ── PIN 바꾸기 (운영 1134-1141) ──
  function openPin({ note } = {}) {
    let busy = false;
    const submit = async (close, el) => {
      if (busy) return;
      const inp = el.querySelector('[data-pin]'), err = el.querySelector('.sheet-err'), v = inp.value.trim();
      if (!/^\d{6}$/.test(v)) { err.hidden = false; err.textContent = '숫자 6자리를 입력해 주세요'; inp.focus(); return; }
      const s = A.session; if (!s) { close(); A.auth.openLogin(); return; }
      busy = true; err.hidden = true;
      const r = await A.api.rpc('set_my_pin', { p_staff_id: s.id, p_new_pin: v });
      busy = false;
      if (r === false) return;
      inp.value = '';
      A.auth.update({ pin_temp: false });
      close();
      A.toast('PIN을 바꿨어요');
    };
    A.sheet({
      title: 'PIN 바꾸기',
      html: `${note ? `<p class="sheet-p">${esc(note)}</p>` : ''}
        <label class="fld-l">새 PIN<input class="fld ac-pin" data-pin inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password" placeholder="숫자 6자리"></label>
        <p class="sheet-note">다른 기기에서는 로그아웃돼요.</p><p class="sheet-err" hidden></p>`,
      actions: [{ label: '취소' }, { label: 'PIN 바꾸기', kind: 'primary', onClick: submit }],
      onOpen: (el, close) => {
        const inp = el.querySelector('[data-pin]');
        inp.focus();
        inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(close, el); } });
      },
    });
  }

  // ── 내 정보 시트 ──
  function open({ focus, note } = {}) {
    const s = A.session;
    if (!s) { A.auth.openLogin(); return; }
    let ig = '', igLoaded = false, myAv = null;
    // 메이트유 줄: 연결돼 있으면 이름 · 파트너+ (누를 것 없음), 아니면 '연결 안 됨' → 메이트유 연결
    const myRow = (m, failed) => m || failed
      ? `<div class="menu-row ro" data-m="my"><span class="ac-l">메이트유<small>${failed ? '불러오지 못했어요' : esc([m.name || '연결됨', m.pp === true ? '파트너+' : ''].filter(Boolean).join(' · '))}</small></span></div>`
      : `<button class="menu-row" data-m="my"><span class="ac-l">메이트유<small>연결 안 됨</small></span>${A.ICON.chev}</button>`;
    const html = `<div class="me-card"><span data-av>${A.avatar({ name: s.name, avatar: s.avatar }, 'me-av lg')}</span><div><b>${A.nm(s.name)}</b><span class="tag soft">${A.isSuper() && A.teamsLive ? '종합 관리자' : A.isAdmin() ? '관리자' : '직원'}</span></div></div>
      <div class="menu-list">
        <button class="menu-row" data-m="photo"><span>프로필 사진 바꾸기</span>${A.ICON.chev}</button>
        <button class="menu-row" data-m="myphoto" hidden><span>메이트유 사진 쓰기</span><span data-myav></span></button>
        <button class="menu-row" data-m="ig"><span class="ac-l">인스타그램<small data-ig>불러오는 중…</small></span>${A.ICON.chev}</button>
        ${A.MATEYOU_ON ? '<div class="menu-row ro" data-m="my"><span class="ac-l">메이트유<small>불러오는 중…</small></span></div>' : ''}
        <button class="menu-row" data-m="team" hidden><span class="ac-l">일하는 팀<small></small></span>${A.ICON.chev}</button>
        <button class="menu-row" data-m="pin"><span class="ac-l">PIN 바꾸기${s.pin_temp ? '<small class="ac-warn">임시 PIN</small>' : ''}</span>${A.ICON.chev}</button>
        <button class="menu-row" data-m="push"><span class="ac-l">푸시 알림<small data-push>확인 중…</small></span>${A.ICON.chev}</button>
        <button class="menu-row" data-m="guide"><span>사용법</span>${A.ICON.chev}</button>
      </div>`;
    const sh = A.sheet({
      title: '내 정보', html,
      actions: [{ label: '로그아웃', kind: 'danger', onClick: async c => {
        if (!await A.confirm({ title: '로그아웃할까요?', ok: '로그아웃', danger: true })) return;
        c(); A.auth.logout();
      } }],
      onOpen: el => {
        const igEl = el.querySelector('[data-ig]'), pushEl = el.querySelector('[data-push]'), phEl = el.querySelector('[data-m="myphoto"]');
        const showIg = () => { igEl.textContent = igLoaded ? (ig ? ig : '없음') : '불러오지 못했어요'; };
        const setAv = url => { const box = el.querySelector('[data-av]'); if (box) box.innerHTML = A.avatar({ name: s.name, avatar: url }, 'me-av lg'); };
        // 메이트유 줄 · '메이트유 사진 쓰기'(메이트유 사진이 있고 지금 사진과 다를 때만)
        const showMy = (d, failed) => {
          const row = el.querySelector('[data-m="my"]');
          if (row) {
            row.outerHTML = myRow(d && d.mateyou, failed);
            const b = el.querySelector('button[data-m="my"]');
            if (b) b.onclick = () => A.auth.connectMateyou();
          }
          const m = d && d.mateyou, cur = (d && d.avatar_url) || null;
          myAv = m && m.avatar && m.avatar !== cur ? m.avatar : null;
          phEl.hidden = !myAv;
          phEl.querySelector('[data-myav]').innerHTML = myAv ? A.avatar({ name: s.name, avatar: myAv }, 'av my-av') : '';
        };
        const loadIg = async () => {
          const cur = A.session; if (!cur) return;
          const r = await A.api.direct('my_profile', { p_staff_id: cur.id, p_pin: cur.pin });
          const okd = !r.error && r.data;
          if (okd) { ig = r.data.instagram || ''; igLoaded = true; }
          if (!document.contains(igEl)) return;
          showIg();
          if (!okd) { if (A.MATEYOU_ON) showMy(null, true); return; }
          // 다른 기기나 메이트유 로그인으로 사진이 바뀌었으면 이 기기도 맞춰요
          const av = r.data.avatar_url || null;
          if (A.session && av !== (A.session.avatar || null)) { A.auth.update({ avatar: av }); setAv(av); }
          if (A.MATEYOU_ON) showMy(r.data, false);
        };
        const loadPush = async () => { const on = await A.auth.pushOn(); if (document.contains(pushEl)) pushEl.textContent = on ? '이 기기 켜짐' : '꺼짐'; return on; };
        loadIg(); loadPush();
        el.querySelector('[data-m="photo"]').onclick = () => pickPhoto(url => {
          const box = el.querySelector('[data-av]');
          if (box && document.contains(box)) box.innerHTML = A.avatar({ name: s.name, avatar: url }, 'me-av lg');
          if (document.contains(phEl)) loadIg();   // 메이트유 사진 쓰기 줄을 다시 정해요
        });
        let myBusy = false;
        phEl.onclick = async () => {
          if (!myAv || myBusy) return;
          if (!await A.confirm({ title: '메이트유 사진으로 바꿀까요?', ok: '바꾸기' })) return;
          const cur = A.session; if (!cur) return;
          myBusy = true;
          const url = await A.api.rpc('use_mateyou_avatar', { p_staff_id: cur.id });
          myBusy = false;
          if (url === false || typeof url !== 'string') return;
          A.auth.update({ avatar: url });
          if (document.contains(phEl)) { setAv(url); myAv = null; phEl.hidden = true; }
          A.store.invalidateAll();
          await A.render({ keep: true });
          A.toast('사진을 바꿨어요');
        };
        el.querySelector('[data-m="ig"]').onclick = async () => {
          if (!igLoaded) await loadIg();
          if (!igLoaded) { A.toast('불러오지 못했어요. 잠시 후 다시 시도해 주세요', true); return; }   // 빈 값으로 덮어쓰지 않게
          const v = await A.prompt({ title: '인스타그램', label: '아이디 또는 링크', value: ig, placeholder: '예: hana_moe', ok: '저장' });
          if (v === null || v === ig) return;
          const cur = A.session; if (!cur) return;
          const r = await A.api.rpc('set_my_instagram', { p_staff_id: cur.id, p_insta: v });
          if (r === false) return;
          ig = v; if (document.contains(igEl)) showIg();
          A.store.invalidateAll();
          await A.render({ keep: true });
          A.toast(v ? '저장했어요' : '인스타를 지웠어요');
        };
        el.querySelector('[data-m="pin"]').onclick = () => openPin();
        if (A.teamPick) A.teamPick.row(el.querySelector('[data-m="team"]'), () => sh.close());
        el.querySelector('[data-m="guide"]').onclick = () => A.guide.open();
        el.querySelector('[data-m="push"]').onclick = async () => {
          await A.auth.enablePush();   // 켜져 있어도 다시 등록해요. 로그인을 새로 만들면 서버에서는 지워졌는데 기기에는 켜진 채로 남아요
          loadPush();
        };
      },
    });
    if (focus === 'pin') openPin({ note });
    return sh;
  }

  A.account = { open, afterMateyou, pickLogo: opt => pickPhoto(null, opt) };
  // 임시 PIN 으로 로그인했을 때 (04-auth afterLogin)
  A.onTempPin = () => open({ focus: 'pin', note: '임시 PIN으로 로그인했어요. 새 PIN을 정해 주세요.' });
}
