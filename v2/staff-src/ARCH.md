# v2 staff page: architecture and contract

`/v2/staff.html` rebuilds the redesigned staff page (prototype: `.ui-design/review-staff/proto/`) on the **real backend**. Production `/staff.html` and `/` stay untouched.

- Inventory of production behaviour: `.ui-design/v2-plan/staff-inventory.md`. It lists every RPC, view, storage and push call with `staff.html` line numbers. **Production `staff.html` is the behaviour contract.** Port its logic; never invent RPC names or params.
- Design rules: `.ui-design/system/DESIGN.md`. Builder rules from the prototype: `.ui-design/review-staff/proto/CONTRACT.md`.

## Files and build

```
v2/
  main.html                 customer page (done)
  staff.html                BUILD OUTPUT; never edit by hand
  assets/logo-{devil,maid,matsuri}.jpg
  staff-src/
    build.mjs               node v2/staff-src/build.mjs          -> v2/staff.html
                            node v2/staff-src/build.mjs --dev    -> .ui-design/v2-dev/staff.html (with dev/harness.js)
    head.html               <head> and the body shell (#app, #top, #screen, #tabbar, #toast)
    css/*.css               concatenated in name order into one <style>
    js/*.js                 concatenated in name order into one <script type="module">
    dev/harness.js          dev build only; must never reach v2/staff.html
```

- **One file at runtime.** The user wants a single HTML file. `build.mjs` inlines everything. It has no dependencies (Node 18+ stdlib only).
- **Every JS file is a block** (`{ … }`) so its top-level names stay private. Each file shares only through `window.App`. Only `js/00-config.js` may contain the `import` line, and the build hoists it to the top.
- **Asset paths:** logos are `assets/logo-*.jpg`, relative to `/v2/`. Icons and favicons are absolute (`/favicon-32.png`, `/apple-touch-icon.png`, `/icon-192.png`). Include `<meta name="robots" content="noindex, nofollow">`. Do not link a manifest: an install from v2 would otherwise open the old app.
- **Service worker:** register `/sw.js`, the same as production. Push clicks still open `/staff.html`; that is acceptable for now.

## Globals (window.App)

| module | owns |
|---|---|
| `00-config.js` | `import {createClient}`, the `CONFIG` URL and anon key (copied from production `staff.html`; already public), `VAPID_PUBLIC`, `App.supa` |
| `01-api.js` | `App.api.rpc`, `App.api.direct`, `App.api.notify`, `App.api.uploadAvatar`, error text |
| `02-store.js` | `App.store` (cached reads, see below) |
| `03-core.js` | helpers, `App.sheet` / `App.confirm` / `App.prompt` / `App.toast`, tabs, `App.screen` / `App.view`, `App.render` with a sequence guard, hash deep link, pull-to-refresh, top bar, tab bar |
| `04-auth.js` | `App.session`, login sheet, `upgradeSession`, `pin_temp` forced change, logout, push banner, install bar |
| `10-day.js` | schedule shell (view switch, chips, date bar, calendar sheet) + 일별 + admin edit tools |
| `11-views.js` | 주간, 월간, 야간 |
| `12-capture.js` | `deliver`: share on phones, download elsewhere (the html2canvas monthly sheet was removed 2026-11-02) |
| `13-drag.js` | desktop drag to move or delete (width ≥ 980, admin, 전체) |
| `20-swap.js`, `21-mine.js` | 대타 board with comments; 내 근무 |
| `22-bell.js`, `23-account.js` | bell sheet (admin derived items + personal notifications); 내 정보 (photo crop/upload, MateYou photo, IG, MateYou link row, PIN, push, logout) |
| `30-submit.js`, `29-period.js` | 시프트 제출: by month, or by N-week period (see "Submission periods") |
| `31-admin.js` | sheets and writes of 관리 (since 2026-12-31 the screens are drawn by `40`–`43`, which call them through `A.adminActs`): month status (submit open/close, publish), night questions with tallies (shown as 야간 일정; delete confirm names the date and store and counts the answers it removes, no name list), submission status, staff management (no add staff since 2026-11-09: new staff join via MateYou), 근무 추가 form, bulk temp PIN |
| `32-admin-tools.js` | builder matrix, submission matrix, hope calendar, 근무일수, 야간 list, per-person answers, 희망자 배정 sheet |
| `33-export.js` | 출근표 이미지 for everyone (admin menu and the 월간 button): 2주 per store, 1주 and 1일 combined, story and post |
| `34-guest.js` | guest → staff conversion |

## Session and auth (must match production exactly)

- **Session record.** `localStorage['shift_session']` holds JSON `{id, name, is_admin, avatar, pin, pin_temp}`.
  - `pin` holds the session token `tk_…`, never a PIN. Never log, print or display it.
  - Legacy sessions whose `pin` does not start with `tk_` go through `upgradeSession` via `staff_signin`, as production does.
- **Login.** Call `staff_signin(p_name, p_pin)` with the real 6-digit PIN typed by the user. The inventory §2 lists the results and the error texts:
  - empty array → "이름 또는 PIN이 올바르지 않아요"
  - `err` → show that text
  - `pin_temp` → force the 내 정보 PIN change.
- **메이트유로 로그인** (`supabase-v2-mateyou.sql`, 2026-11-07). The login sheet's 메이트유 button stores a random `state` in `localStorage.mateyou_state` and goes to `https://www.mateyou.me/connect/moetable?state=…&return=…`. 메이트유 signs a one-time HS256 ticket (2 minutes, 파트너+ only) and sends the user back to `#mateyou=<ticket>`. `auth.boot` reads it before tab routing, removes it from the URL, checks that the ticket's `state` matches, then calls `mateyou_signin(p_ticket)`:
  - `token` → logged in
  - `link` → the 메이트유 연결 sheet, either 'PIN으로 연결' (`mateyou_link(p_link, p_name, p_pin)`, wrong PINs count toward the same 5-try lock) or '새로 가입' (`mateyou_join(p_link, p_name)`, Korean nickname of 1–8 syllables, no PIN, never admin)
  - `err` → toast

  The DB verifies the signature with the vault secret `mateyou_link_secret`.
  - The link stores a fingerprint of the PIN (`mateyou_pin_tag`). If the PIN changes (by the staff member, an admin reset, or clearing it), the link is void and the next MateYou login asks for the link again.
  - On the iPhone home-screen app, mateyou.me opens in a separate in-app browser with its own storage.
    - That page finds no matching state, so it calls `mateyou_signin(ticket, p_verifier=null)`. The DB parks the result under the state for 5 minutes and returns a random 4-digit code, which the page shows as '앱에 넣을 숫자'.
    - The app opens the '메이트유 로그인' code sheet in two cases: right away for '웹에서 로그인', because that page opens on top of the app; and for the MateYou app, only when the user comes back after being away for more than 1.5 seconds. That way, if the app isn't installed, the login sheet and its '웹에서 로그인' button stay put. The sheet also reopens on relaunch while the state is fresh. The user types the code, and `mateyou_claim(state, code)` hands over the result. After 5 wrong codes the parked result is deleted.
    - The code is what stops a login started by someone else's link from being collected by whoever sent the link.
    - On Android the tab shares storage, so the app just adopts the stored session when it becomes visible.
    - Only an iPhone browser outside the app parks and shows a code. Any other browser whose state doesn't match gets a toast and makes no RPC call.
  - PKCE-style binding. When the login sheet opens, the browser makes a secret `v` (64 hex) and keeps it in `mateyou_state` next to `s`. Only `state = sha256(v)[:32]` goes to MateYou. Redeeming a ticket (`mateyou_signin(p_ticket, p_verifier)`) or a parked hand-off (`mateyou_claim(p_verifier, p_code)`) requires `v`, so an intercepted ticket is useless anywhere else.
  - Where the button goes depends on the device (`myLinks` / `myTarget`).
    - Android: `intent://connect/moetable?…;scheme=mateyou;package=com.mateyou.app`. If the app is missing, Chrome follows `S.browser_fallback_url` to the www web page.
    - iPhone: `mateyou://connect/moetable?…`. A page can't tell whether the app is installed, so the sheet also has a '웹에서 로그인' button.
    - Desktop: the www web page.
    - The MateYou app returns with `Linking.openURL(redirect)`, which opens Safari or Chrome. The rest of the flow is unchanged.
  - `App.MATEYOU_APP` (`00-config.js`) switches phones to the MateYou app (`mateyou://` / `intent://`). It is true since 2026-11-09, when the owner confirmed the MateYou EAS Update that adds `/connect/moetable`. Desktop and other devices still use the www web page, and iOS also offers 웹에서 로그인. Dev harness: `&myapp=1`.
  - The button renders only when `App.MATEYOU_ON` (`00-config.js`) is true. It is off until the MateYou server and the DB functions are live. In the dev harness, `&myon=1` turns it on.
  - 파트너+ and the admin exception (2026-11-09, owner decision). Tickets carry the real `pp`. When `pp` is false, only a moetable admin can link or log in through MateYou; a non-admin gets '파트너+만 메이트유로 로그인할 수 있어요.' and 새로 가입 needs `pp=true`. `mateyou_signin` / `mateyou_claim` return `pp`, and the 메이트유 연결 sheet hides the 새로 가입 tab when it is false (dev harness: `&my=nopp`; a name containing '관리' links).
  - Partner+ sync. MateYou signs the full list of current partner+ members (`typ 'pp_sync'`, vault `mateyou_push_secret`) on every change and every 10 minutes, and calls `mateyou_partner_sync(p_token)`. moetable sets `staff.mateyou_pp`. A linked non-admin who is not partner+ is suspended: all sessions are deleted and `staff_signin` refuses the PIN with '파트너+가 해제돼 로그인할 수 없어요. 관리자에게 문의하세요.'. The suspension lifts by itself on the next sync that lists them or on a `pp=true` MateYou login. An admin PIN reset voids the link and so also lifts it. Empty lists and older `ts` are refused. Contract: `.ui-design/mateyou-login/SYNC-CONTRACT.md`.
  - MateYou name and photo (2026-11-09, owner decision "사진 없을 때만 자동"). Tickets also carry `nm` (MateYou name) and `img` (MateYou-hosted profile photo URL or null). The DB keeps them in `staff.mateyou_name` / `staff.mateyou_avatar` and fills `avatar_url` only when it is empty or already a MateYou photo; an uploaded photo is never replaced. Old tickets without the keys change nothing. `my_profile` returns `mateyou: {name, pp, avatar}` only while the link is valid (PIN tag unchanged), else null.
  - 내 정보 (`23-account.js`) shows a 메이트유 row: linked → name · 파트너+ (static row); not linked → '연결 안 됨', which calls `App.auth.connectMateyou()` (iPhone app mode opens a small 메이트유 연결 sheet with 웹에서 연결; other devices go straight to MateYou). The return opens the usual 메이트유 연결 sheet (이름 · PIN). '메이트유 사진 쓰기' appears when the MateYou photo differs from the current photo and calls `use_mateyou_avatar` (the server picks the URL). Opening 내 정보 also syncs this device's session photo with `my_profile.avatar_url`. A logged-in home-screen app that returns from the MateYou app reopens the code entry. Dev harness: `&myp=linked|noname|noimg|admin`.
  - Photo after a MateYou login or link (2026-11-09, owner request). About 2.4 s after the login (once the welcome toast is gone), `App.account.afterMateyou()` reads `my_profile`. If both photos exist and differ, a 프로필 사진 sheet shows 지금 사진 / 메이트유 사진 side by side and 이 사진으로 keeps or switches (`use_mateyou_avatar`). If only MateYou has one, the DB already copied it, so nothing opens. If neither has one, a sheet offers 사진 올리기 (the normal crop and upload) or 건너뛰기. A choice or skip is remembered per device in `photo_ask:<staff id>` (the MateYou URL, or `skip`), so it asks again only when the MateYou photo changes. It is skipped when the login used a temporary PIN, because the PIN change opens first. Dev harness: `&my=linked&myp=linked&av=1` (compare), `&my=linked&myp=noimg` (upload).
- **Logout.** Call `staff_signout`, then remove the key.
- **First-use guide** (2026-11-09, owner picked option 3 of `.ui-design/proposals-staff/tutorial/` round 2). `js/24-guide.js` + `css/21-guide.css`. A spotlight dims the screen and lights one element at a time (z-index 70: above the bars, below sheets and toasts). It runs by itself twice, once per device: the first time a signed-in render settles, one step on `#whoBtn` (사용법 is there); the first time 제출 shows the pick form (`#sbGo` and `.sb-d` present), three steps (first row, its 상관없음 · 불가, 제출하기). Seen tours are kept in `guide:<staff id>` (JSON list, no DB change). Core `render()` calls `App.guide.after()` after it attaches a screen; the guide waits while a sheet, a toast, a hidden page or `App.guide.hold(ms)` is active (MateYou login holds 4.5 s for the photo sheet) and skips temporary-PIN sessions. 내 정보 › 사용법 opens topics: 스케줄 보기 and 근무 제출 replay the spotlight (근무 제출 falls back to text when the form is not shown); 대타 and 앱 설치 · 알림 are short numbered text (the 내 근무 topic was dropped 2026-12-29; 대타 covers it). The 제출 form no longer carries the caption under its title.
- **MateYou link band** (2026-11-09, step 1 of moving login to MateYou only; full switch when more than 90% are linked). `#myBar` shows on app open or after login when `my_profile.mateyou` is empty (not on a temporary PIN). It hides the push band for that open. 연결 runs `connectMateyou()`. Closing it rests for 3 days (`my_link_dismiss`, a timestamp). The admin staff list shows 메이트유 연결 N% (rounded down) and a 미연결 filter from `admin_staff_directory.mateyou`. Step 2 (same day): the admin 직원 추가 button and sheet are gone (new staff join through 메이트유로 로그인 → 새로 가입, `mateyou_join`). The login sheet puts 메이트유로 로그인 first as the one dark primary button, a separator, then 이름 · PIN with a single gray 로그인 action (no 취소; X closes). It does not focus the name field when MateYou is on.
- **New-screen switch** (2026-11-11, owner: keep the `/staff.html` link, let each device choose). A head script in v1 `/staff.html` sends the device to `/v2/staff.html` (keeping query and hash) when `localStorage.ui_v2 === '1'`. `?ui=new` turns it on and `?ui=old` turns it off; the param is stripped. v1 shows a 새 화면으로 바꿔 볼까요? band (closing it sets `ui_v2_x`) and a 마이페이지 button. v2 내 정보 › 예전 화면으로 clears `ui_v2`, sets `ui_v2_x` and goes to `/staff.html`. Storage is per device, and an iOS home-screen app has its own storage.
- **New-design notice sheet** (2026-11-11, owner: push people to the new design like a notice, with 오늘 그만 보기). v1 `/staff.html` and `/` open a bottom sheet (`#uiNtModal`: 공지 · big 새 화면/디자인으로 보기 · 오늘 그만 보기 · 닫기) 600 ms after load. 오늘 그만 보기 stores the device's local date (`YYYY-M-D`) in `ui_v2_notice` (staff) or `ui_v2_main_notice` (guest); 닫기, backdrop and Esc close it for this visit only. Going back from v2 (예전 화면으로 / 예전 디자인으로) or `?ui=old` also stores today, so the sheet does not reappear right after opting out.
- **Address stays `/staff.html` and `/`** (2026-11-11, owner: saved links must keep working after the merge). The first script in `v2/staff.html` and `v2/main.html` runs when the page is opened at `/v2/staff.html` or `/v2/main.html`. It turns the device's flag on (`ui_v2` / `ui_v2_main`) and `history.replaceState`s the address to `/staff.html` or `/`, keeping query and hash. Bookmarks, home-screen icons and copied links therefore get the v1 address. Because the document URL changes, every v2 asset path is absolute (`/v2/assets/...`); do not add relative paths. The MateYou `return` is still `/v2/staff.html`. **When v2 replaces v1**, add permanent redirects `/v2/staff.html` → `/staff.html` and `/v2/main.html` → `/` (keeping the query), so links that already hold `/v2/` (guest share links, push notification URLs, links shared by hand) keep working.
- **Other storage keys** (same as production): `push_ask_dismiss`, `install_dismiss`, `noti_seen_ids`.
- **Anonymous use is allowed.** Schedule views and the 대타 board list work logged out. Actions open the login sheet. 내 근무 and 제출 show a login prompt. The top bar shows "로그인" when logged out and the avatar circle when logged in.
- **Stale sessions.** If an RPC error says the token is invalid ("PIN이 올바르지 않습니다" or similar), clear the session and ask to log in again. Production ignores this (bug). When a logged-in page comes back into view (at most once a minute), `App.api.check()` calls `my_profile` so a session deleted on the server (for example by the partner+ sync) logs out without waiting for a write.
- **`is_admin`.** It comes from the signin row. Admin UI is a convenience; the server enforces every `admin_*` RPC.

## `App.api`

- `rpc(fn, args, {ok, quiet})` mirrors production `rpc()` (staff.html 1072-1079):
  - No session → open the login sheet and return `false`.
  - Calls `supa.rpc(fn, {...args, p_pin: session.pin})`. The caller passes `p_staff_id` or `p_admin_id` = `session.id`, exactly as production does per RPC.
  - On error, toast `message.replace(/^.*?:\s*/, '')` and return `false`.
  - On success, toast `ok` if given and return `data ?? true`.
  - It does not re-render; screens call `App.store.invalidate…` and then `App.render({keep:true})`.
- `notify(body)` invokes the `notify` edge function, fire-and-forget like production, with `staff_id` and `token` added. Use only the bodies production uses until the v2 notify changes are deployed.
- `uploadPhoto(blob)` puts a JPEG in the `avatars` bucket and returns its URL or `false` (it shows the error toast). Store logos use it.
- `uploadAvatar(blob)` uses the `avatars` bucket with path `<id>-<Date.now()>.jpg` (JPEG, ≤1MB), then `set_my_avatar`.

## `App.store` (reads; all anon views unless noted)

Month-window cache. A render does `await App.store.ensure(from, to)` and then reads synchronously. Writes invalidate.

- `ensure(from, to)` loads, for the date range: `shift_view`, `closure_view`, `night_view`, `day_event_view`, `night_member_view`, and `application_view` (open applications). It also loads `schedule_status_view` once, plus the staff directory: `staff_directory`, or `admin_staff_directory` for admins.
- `day(ds, wp)` returns:
  ```
  {ds, wp, closed, event,
   shifts:[Shift], slots:[Shift & {applicants:[{appId, staffId, name}]}],
   night: {hours, members:[Night]} | null, draft}
  ```
  - `event` comes from `day_event_view`. Production's day view reads shift memo, which is a bug.
  - `hours` is the raw `night_view.hours` text and must be shown as is. Production stores free text such as `주간 16:00~23:00 · 야간 23:00~익일 05:00`. Never rewrite it from parsed selects unless the admin edits it.
- **`Shift`** = `{id, date, wp, name, staffId, guest, insta, avatar, start, end, memo, status, empty}`.
  - `empty` = no staff and no guest. That is an open slot, shown as 빈 자리 / 부족.
  - `status` `'seeking_sub'` = 대타 구하는 중.
- **`Night`** = `{id, date, wp, name, staffId, guest, insta, avatar, short}`. `short` = name '부족' with no staff, a placeholder.
- `isDraft(ds)` is true when the month is unpublished. `status(ym)` = `{published, submit_open}`; a month with no row = published and closed (the DB sends a row for every later month, see Private reads).
- **Hiding draft months.** Non-admins never see draft months in any view, including 내 근무 (production bug: 내 근무 leaked them).
- **Other reads:** `swaps({status})`, `comments(ids)`, `myShifts()` (day shifts and night memberships from today, published only), `submission(ym)`, `nightQuestions(ym)`, `answers(ym)`. Use the exact views and filters from inventory §1.2.

## Screens, views and rendering

- The registration API is the same as the prototype: `App.screen(key, {render(el)})` and `App.view(key, {title, isNow, now, step, render, chips})`. Render functions may be `async`.
- `App.render()` carries a sequence token. A render that finishes after a newer one has started must not touch the DOM (this fixes the production fast prev/next race).
- **Tabs:** 스케줄 · 대타 · 내 근무 · 제출, plus 관리 for admins. The bell is in the top bar (admins: derived items; everyone: personal notifications once the DB feature is live).
  - Hash deep links: `#schedule|swaps|mine|submit|admin`, with `#swaps` kept for production compatibility.
- **Weeks start on Sunday**, matching the approved customer v2. The default store filter is 전체.
- **Month navigation** uses `new Date(y, m+dir, 1)` (production setMonth bug fixed).
- **Week and month under 전체** show events and night members (production bug fixed).

## Behaviour decisions

Where the prototype and production differ, production wins unless a decision below or the user says otherwise.

- **PIN** is 6 digits everywhere. Changing it has no current-PIN field (`set_my_pin` takes no current PIN).
- **Submission**
  - Every day of the month is listed (as in production). Unselected days are **not** sent (as in production); the confirm copy says they stay empty. Night answers may stay blank (user, 2026-10-28).
  - The DB values are `'메이드'|'데빌'|'마츠리'|'상관없음'|'출근불가능'` for days and `'가능'|'불가능'` for nights.
- **Swaps**
  - A decided swap removes the owner's shift (user, 2026-10-28).
  - The deadline is 16:00 on the work date, computed on the client as production does.
- **휴무** deletes that day's shifts in production. Until the v2 DB change (non-destructive closure) is live, the confirm copy must say so.
- **Applying to empty slots** (`apply_slot` / `cancel_application`) is re-enabled; production had the UI disconnected. Verify that both RPCs exist live before shipping.
- **Every native `alert`/`prompt`/`confirm` is a sheet.**
- **Never** use yellow, gold or amber, gradients (except the Instagram glyph), emoji, or outlined destructive buttons. Use one primary per view or sheet. Floors are always 3층 데빌 → 2층 메이드 → 1층 마츠리.

## DB changes (approved in principle 2026-10-28; SQL must be shown and approved before applying)

These are drafted in `supabase-v2.sql` and `supabase-functions/notify`. **The client must work before and after they land.** Detect a missing RPC from its error and hide the dependent UI.

1. **Personal notifications.** A `staff_notifications` table with `my_notifications` / `mark_my_notifications_read` RPCs.
   - Rows are written by approve/reject application, `accept_sub` (to the requester), publish (to all staff), and an admin "다시 알림 보내기" for missing submitters.
   - Push goes to those staff through new `notify` event types whose recipients are resolved on the server.
2. **PIN reset.** `admin_reset_pin` returns a random one-time 6-digit temp PIN to the admin and sets `pin_temp`. The staff member must change it at next login.
3. **Non-destructive 휴무.** Turning a day off moves that day's shifts to a backup, and turning it back on restores them. Every existing reader keeps working unchanged.

## Verification

- **Dev harness** (`--dev`) intercepts every write: `supa.rpc` except read RPCs, `functions.invoke`, and storage upload. It logs `{fn, args}` (the token redacted) to `window.__calls` and returns stub success. Reads go to live views (the public data the customer page already shows).
  - `?as=admin|staff|out` fakes a session.
  - Admin-only read RPCs and `my_*` read RPCs are stubbed.
- **Parity check:** for each write action, v2 must call the same RPC with the same parameter names as production (inventory §1.1).
- **Checks:** `node --check` on each JS file, `node v2/staff-src/build.mjs` succeeds, and a headless click-through on the dev build.

## Core API as built (L0, 2026-10-28)

`A = window.App`. Read `js/03-core.js` and `js/04-auth.js` for the details. The notes below are the rules that trip people up.

### `A.api`

- `rpc(fn, args, {ok, quiet})` returns exactly `false` on failure; on success it returns `data ?? true`. **Test the result with `=== false`**, because a successful call can return `0`.
- `direct(fn, args)` returns `{data, error, text}` and adds no `p_pin`.
- `notify(body)`, `uploadAvatar(blob)` (returns the url or `false`), `errText`.

### `A.store`

- `ensure(from, to)` returns a `Promise<bool>`.
- Synchronous reads: `day(ds, wp)`, `isDraft`, `status(ym)`, `staff()`.
- Other loaders: `loadStatus()`, `openMonths()`, `directory({fresh})`.
- Cache control: `invalidate(from, to)`, `invalidateAll()`.
- Async reads:
  - `swaps({status, requesterId, shiftId, since, limit})`
  - `comments(ids)` (grouped by request id)
  - `myShifts()` (Shift or Night items with a `night` flag)
  - `submission(ym)` → `{qkey: choice}`
  - `nightQuestions(ym)`, `answers(ym)`
- For a non-admin, `day()` blanks the content of draft months and returns only `draft: true`.

### Overlays and helpers

- `sheet({title, html, actions, onOpen, onClose})`, `confirm({…, danger})`, `prompt({title, text, label, value, placeholder, inputmode, maxlength, validate, ok, cancel})` → `Promise<string|null>`, `toast(msg, err)`.
- Helpers: `today`, `sundayOf`, `ymShift`, `igUrl`, `avatar(name | {name, avatar}, cls, url)`, plus the prototype helpers and `ICON`.

### Screens and navigation

- `screen(key, {render(el, {keep})})`, `view(key, def)`, `render({keep})` → `Promise<bool>`.
- `go(tab, {date, view, wp})`, `goDay(ds, wp)`, `isAdmin()`.
- `state.role` is `admin`, `staff` or `out`.
- Tab keys: `schedule`, `swaps` (with `#swap` as an alias), `mine`, `submit`, `admin`.
- `render(el)` receives a detached element:
  - Query inside it with `el.querySelector`; `A.$` is for shell nodes only.
  - Set the theme with `el.dataset.theme`.

### `A.session` and `A.auth`

- `A.auth` exposes `openLogin`, `require` (→ `Promise<bool>`), `logout`, `expire`, `update`, `enablePush`, `pushOn` and `maybeAskPush`.
- Hooks other modules fill in: `A.bell.mount(btn)`, `A.account.open()`, `A.onTempPin`.

## Cross-module contract (L1)

Each name below is owned by exactly one file. Callers must guard every call (`A.x?.y?.(…)`), because builders work in parallel.

| name | owner | what |
|---|---|---|
| `A.draftBar(ds)`, `A.lockedMonth()`, `A.bindDraft(root)` | 10-day.js | Draft banner with 공개하기 (`admin_set_published`), and the locked-month empty state. |
| `A.editShift(shift)`, `A.addShift(ds, wp)` | 10-day.js | Admin shift sheets (staff/guest/empty, start/end). |
| `A.night.openAdd(ds, wp)`, `A.night.remove(member)` | 11-views.js | Night member sheet: staff, guest, 부족, and 가능 submitters of the covering night question. Remove asks for confirmation first. `ensureNightOn` checks for errors. |
| `A.swap.request(shift)` | 20-swap.js | 대타 구하기 sheet (`request_sub`, with a polite reminder when the person has ≥2 requests in the last 15 days). After success it calls `notify` to the admins. |
| `A.features` = `{v2db:false}`, `A.featuresReady` (Promise) | 22-bell.js | Probes `my_notifications` once after login. If the RPC is missing, `v2db` stays false. Gate every v2-DB feature on `A.features.v2db`. |
| `A.bell` | 22-bell.js | Bell items. Admins get open applications (수락/거절), open swaps and the last completed swaps, with unread state from `noti_seen_ids`. Everyone gets personal notifications when `v2db` is on. |
| `A.account.open({focus:'pin'})`, `A.onTempPin` | 23-account.js | 내 정보: photo crop and upload, IG, PIN (6 digits), push, logout. |
| `A.adminTools.open(kind, ym)`, `A.adminTools.openHopes(ds, wp)` | 32-admin-tools.js | `kind` is one of `builder`, `matrix`, `hopecal`, `counts`, `nights` or `person:<staffId>`. |
| `A.guest.convert(name)` | 34-guest.js | Guest → staff conversion. |
| `A.capture.deliver(blob, name)` | 12-capture.js | Shares on phones and downloads elsewhere. `A.capture.open` (monthly sheet) was removed 2026-11-02; the 월간 button opens `A.exportImg` instead. |
| `A.exportImg.open({ wp, ds })`, `A.exportImg.render(o)` | 33-export.js | 출근표 이미지 for everyone: draws live data on `assets/export-*.jpg` to a canvas. Non-admins see `A.lockedMonth()` when the range touches an unpublished month. Backgrounds and slots are in its `LAYOUT` table. |
| `A.drag.bind(root)` | 13-drag.js | Desktop drag to another floor or to the trash. |

### Data rule for writes

After a successful write, call `A.store.invalidate(ds, ds)` (or `invalidateAll()`), then `await A.render({keep:true})`, then toast. Never send `notify` with an `event` body unless `A.features.v2db` is true. The deploy order is: notify function first, then the SQL.

### Night hours are free text

Show `night.hours` raw. Edit it with `A.prompt`, prefilled with the current text; when none exists, prefill the production default `주간 16:00~23:00 · 야간 23:00~익일 05:00`.

### 휴무 copy

- When `v2db` is false: "이 날 근무 N명이 지워져요".
- When `v2db` is true: "휴무를 풀면 근무가 복구돼요".

## L1 additions (2026-10-28, before the screen builders)

### Schedule views (owner of the shell: 10-day.js)
- `A.view(key, {title(d), isNow(d), now:[tagText, btnText], step(d, dir) → Date, chips?: false, render(listEl, {ds, wp, admin, edit})})`. The registry is `A.views[key]`.
- To smoke-test a view without the shell, call it directly: `const d = document.createElement('div'); document.getElementById('screen').append(d); await App.views.week.render(d, {ds:'2026-10-28', wp:'전체', admin:true, edit:false})`.
- **Shift elements** (rows in day, names in week) carry `data-shift-id`, `data-date` and `data-wp`. Night members carry `data-night-id`.
- After rendering, day and week call `A.drag?.bind?.(listEl)`. `13-drag.js` activates only for admin, viewport ≥ 980 and wp 전체.

### Live RPC facts (pg_proc, read-only, 2026-10-28)
- All 44 production RPCs exist with the inventory parameter names, plus `p_pin`. `apply_slot(p_staff_id, p_pin, p_shift_id)` and `cancel_application(p_staff_id, p_pin, p_shift_id)` exist.
- `admin_guest_to_staff` does **not** exist live; it is repo-only. Guest → staff must port production's multi-call path (staff.html 2270-2310).
- `my_notifications`, `mark_my_notifications_read`, `admin_reset_pin` and `admin_remind_submission` do not exist yet (`supabase-v2.sql`, not applied). Gate every use on `A.features.v2db`. The first deploy will most likely run with `v2db = false`.
  - `my_notifications(p_staff_id, p_pin, p_limit)` → rows `{id, kind, title, body, link:{tab, date?, workplace?, ym?, app_id?, request_id?}, created_at, read_at}`. The kinds are `application_approved`, `application_rejected`, `swap_taken`, `schedule_published` and `submission_reminder`.
  - `mark_my_notifications_read(p_staff_id, p_pin, p_ids | null)` → int.
  - `admin_reset_pin(p_admin_id, p_pin, p_target_id)` → the 6-digit temp PIN text. Show it once to the admin; never log it.
  - `admin_remind_submission(p_admin_id, p_pin, p_ym)` → int (people notified).

### Progress bar (user decision 2026-10-28)
- The admin submission count uses `.segbar` (in `01-staff.css`). It has one cell per person, or ten 10% cells above 30 people.
- The bar takes the class `lo` under 40%, `mid` from 40% to 79%, and `hi` from 80%. Its colours are `--red`, `--orange` and `--green`.
- Port the markup from the prototype's `segbar()` in `proto/js/admin.js`. The 제출 tab's day count keeps `.prog`.

### Dev builds for parallel work
- `node v2/staff-src/build.mjs --dev --out <name> --only <prefixes>` writes `.ui-design/v2-dev/<name>/staff.html`. It includes JS 00–04 plus the files whose names start with the prefixes, and all CSS.
- Open it at `http://127.0.0.1:4340/.ui-design/v2-dev/<name>/staff.html?as=admin`.
- Harness flags:
  - `as=admin|staff|out`
  - `id`, `name`
  - `temp=1`
  - `fail=stale`
  - `db=old`: the v2 DB functions return "function not found", as on live today.
- Each builder owns its CSS file: `10-day.css`, `11-views.css`, `20-people.css`, `30-admin.css`, `32-tools.css`. Shared CSS (`00-moe-system.css`, `01-staff.css`) belongs to the coordinator. Report any needed change instead of editing it.

### Staff list for large rosters (user, 2026-10-28)
The live directory has about 90 people. The 관리 staff list therefore uses:
- One-line 52px rows.
- A `.seg` filter: 전체 / 확인 필요 (locked, no PIN or temp PIN) / 관리자.
- Sort order: name only (가나다). Superseded on 2026-10-28: 확인 필요 first, then admins. 확인 필요 = locked, or neither a PIN nor a MateYou link (since 2026-12-31: people who join with MateYou have no PIN and need none, shown as 메이트유); temp PIN is not shown because most staff have one.
- **가입일, 마지막 로그인, 파트너+ 해제** (2026-12-31, `supabase-v2-staff-info.sql`). `admin_staff_info` returns `joined_at`, `login_at` and `pp_off`; `02-store.js` calls it next to `admin_staff_directory` and merges by id. Without the function the column, the two values and the tag simply do not show. 가입일 is `staff.created_at`, the day the person was registered here (people moved over in June carry the move date), so never label it 입사일. 마지막 로그인 is the newest remaining session: someone who stays signed in looks older than they are, and a PIN change or reset clears it (없음). `pp_off` repeats the block condition in `staff_signin`: a valid MateYou link with 파트너+ off stops the PIN too, admins are never blocked. Those people count as 확인 필요. A super admin gets everyone, a team admin gets the people of the teams they run, waiting people are left out. The table sorts 가입일 newest first; phone rows show it only for the first 7 days.
- **Profile photos** (2026-12-31, `02-photo.js`, `supabase-v2-photos.sql`). A photo is an `<img>` over the first letter and shows only after it has loaded, so a slow or failed photo is a letter, never an empty circle. A failed address is tried again after 2, 8 and 30 seconds, then when the page becomes visible or the network returns. `build.mjs` copies the same file into `v2/main.html` between the photo markers; edit only `js/02-photo.js`. Directory functions return no photo, so `A.store.photoOf(id)` reads `staff_photos()` (people of the teams I can see); pass `{ name, id }` to `A.avatar` and leave `id` out for guests. MateYou photos follow without a login: the 10-minute partner list may carry `img: { member id: address or null }`, and `_mateyou_follow_img` writes it only when it differs from the last MateYou photo and the person has no photo or a MateYou one. Uploaded photos never change. Sign-up photos from Google, X and Discord count as MateYou photos and are used by address; nothing is copied to our storage.
- **같은 날 두 매장** (2026-12-31, `28-twice.js`, no new SQL). One person in two stores on the same day shift is a clash unless both shifts have different start times (same test as `_shift_once`). Night shifts never count. Another team's shift counts only when that team's month is public (`A.store.look`); it carries no time, so a start time on our own shift settles it. Every single put (근무 넣기, 빈자리 채우기, 신청 수락, 희망 칩, 희망자 검색, 옮기기, 끌기, 대타 대신 넣기) goes through `A.twice.put`: it asks 옮기기 / 둘 다 넣기 and never blocks. 옮기기 is one `admin_set_assignments` row, which keeps the time and memo and returns undo rows; 둘 다 넣기 asks for both start times. Painting and bulk fills do not ask; the grid rings the cell in red and 할 일 lists it from today to the end of next month (`o.twice`, `D.twicePane`). Pickers show the other store beside the name (`A.twice.where`), or 다른 근무 when the store is not visible.
- Under 전체 with no search, the first 8 rows plus "나머지 N명 보기".
- Search by name or 초성.

The prototype source is `proto/js/admin.js` `staffSec()`/`staffRows()`. Preview it with `?many=90`.

## Staff picker (core, 2026-10-28)
- `A.staffPick({staff, sel, attr, wrap, label})` returns a search field plus a scrolling list of staff (sorted 가나다, 초성 search). It replaces the `<select>` in 근무 넣기/고치기 (10-day) and 근무 추가 (31-admin).
- The chosen id goes into a hidden input carrying `attr`, so callers still read `.value`. `wrap` lands on the outer div, for the `data-p`/`data-for` show and hide toggles.
- Call `A.bindStaffPick(el)` in `onOpen`. `A.cho` and `A.nameHit(name, q)` are the shared 초성 helpers.

## 출근표 짜기 merged into the schedule (2026-10-28)
- Superseded 2026-11-02: there is no edit toggle. Admins always get the edit layout in 일별, and tapping a 주간 or 월간 cell, or the ⋯ on a 야간 row, opens `A.dayEdit(ds, wp)`: `renderDayList` drawn into a sheet, repainted after every schedule render. Staff tap through to 일별 as before.
- Added 2026-11-02 (owner: member and event editing must work in 주간 and 월간): admin 주간 and 월간 cells also show ＋데이 (or the event name), ＋근무 and ＋희망, and every name opens `A.memberMenu(kind, ds, id)`, the same menu as the 일별 ⋯ (`kind` 's' day shift, 'n' night member). Tapping empty space in a cell still opens `A.dayEdit`.
- In 일별, each store section ends with a 희망 block when someone can still be added: chips of people who chose that store and are not in it yet, then 상관없음 people (shown faded) who are not placed anywhere that day. This is the same rule as production 희망자 넣기.
- A tap calls `admin_assign_from_submission` with one id, then `done()`. If the person already works in another store that day, that store's name is shown in small red text on the chip.
- Answers are cached per month for 60 s in 10-day.
- The 희망자 floor-tool button is removed. The month view's ＋희망 still opens `A.adminTools.openHopes`.
- In 관리, "출근표 짜기" is now 스케줄에서 짜기 plus 표로 한 번에 짜기. 근무 한 칸 추가 (`openShiftAdd`) is removed; it duplicated '+ 사람 넣기' in the schedule.

## Bottom sheet (core, 2026-10-28)
- `A.sheet` DOM: `.modal` > `.modal-c` > `.sheet-top` (`.grab` + `.sheet-h` with `.sheet-x`) + `.sheet-b` (the scroller) + `.sheet-a` (pinned actions). Code that needs the sheet's scroll position reads `.sheet-b`, not `.modal-c`.
- `close()` runs `onClose`, settles promises and restores focus synchronously. The element gets `.closing` (`pointer-events:none`) and is removed after the slide-out, so "is a sheet open?" checks must use `#app > .modal:not(.closing)`.
- Drag to close: the `.sheet-top` pointer events always drag. A touch pull on `.sheet-b` works only at scrollTop 0, and never on `input, textarea, select, .spk-list, .pick-list, .tl-body, .crop-cv, [data-nopull]`, nested scrollers or `.tl-sheet`. Add `data-nopull` to any new gesture area.

## Login gate (core, 2026-10-29)

The user asked for this: staff without a login can't enter at all.

- **Logged out.** `render()` draws only `renderGate()`:
  - a lock icon and "직원 전용";
  - a 로그인 button and a link to `/v2/main.html`;
  - no tabs (`body.gated` hides `#tabbar`).
- **On boot** the login sheet opens automatically.
- **The hash is kept** (for example `#swaps`), so that tab opens after login. Logout and an expired token both return to the gate.
- **This is a screen gate only.** The public views (`swap_view`, `swap_requests`, `swap_comments`, `shift_view`) are still anon-readable at the DB.

## Guest label option (2026-10-29, the SQL needs approval before it is applied)

The user asked for this: a person typed in by name (because they aren't in the staff list yet) need not show as "게스트" on the guest page.

- **SQL:** `supabase-v2-guest-label.sql`. It adds a `show_guest` column (default true) to `shifts` and `night_members`. Both views make `is_guest` respect it and append `show_guest`. A new RPC, `admin_set_guest_label(p_admin_id, p_pin, p_date, p_workplace, p_name, p_show)`, sets it by date, store and name, for both day shifts and night members. The existing add and update RPCs are unchanged.
- **Client:** `02-store` maps `gname` (an entry typed in by name) and `showGuest`. It sets `A.guestLabel` once a row carries `show_guest`, so all of the UI below stays hidden until the SQL is applied.
- **Where the UI appears:**
  - The shift sheet has a checkbox in the 게스트 panel.
  - The night add list has a "'X' 게스트 표시 없이 넣기" row.
  - Row menus have a "'게스트' 표시 끄기/하기" item.
  - Moving a hidden entry between day and night re-applies the hidden label (`keepLabel`).
- **What uses `gname` instead of `guest`:** kind detection, 직원으로 바꾸기 and the convert flow, so hidden entries still behave as typed-in names.

## Stores from the DB and hiding (2026-12-30)
- **Source of truth:** table `stores`, read through `store_view` (`supabase-v2-stores.sql`). `A.store.loadStores()` runs before every screen render (cached; refetched when the admin state changes or after `invalidateAll`) and calls `A.setStores(rows)`, which refills `A.FLOORS` and `A.THEMES` **in place**. Never copy `A.FLOORS` at module load; call it inside the render.
- **Fallback:** when `store_view` is missing the three built-in stores are used, `A.storesLive` is false, the 매장 section is hidden and new RPC params are not sent.
- **Store data lives only in the DB.** Do not add store names, colours or logos to the code.
- **Who sees hidden rows:** the ten public views drop them. `00-config.js` adds the header `x-moe-token` (session token) to every signed-in GET under `/rest/v1/` only, not to RPCs or the notify function (its CORS list would reject it). `_req_admin()` checks the token and `staff.is_admin` on every query. No header means hidden.
- **Views need `security_barrier=true`.** Without it a guest can probe names with a filter that raises an error. Keep it when a view is replaced.
- Staff RPCs answer for a hidden store exactly as for an id that does not exist. `_add_notifications` skips non-admins; `notify` returns `sent: 0` for comments on a hidden store's request.
- `admin_set_assignment` keeps hidden-store shifts unless `p_all` is true, so an old open page cannot delete rows it cannot see.
- Helpers: `A.isHidden`, `A.openStores()`, `A.hasNight`, `A.nightStores()`, `A.hidTag` (plain text 가림), `A.optName`, `A.floorName`, `A.ro` (로/으로).
- **Images that leave the app** (한눈에, 출근표 이미지) never contain a hidden store, even for admins. Stores without background art get a plain table in their own colour; the three-store art is unchanged.
- **Logos** (2026-12-31, `supabase-v2-store-logo.sql`). An uploaded `stores.logo_url` wins on every screen; without one the three built-in stores use their asset and the others a letter. `A.logo(wp)` returns the one to show, `A.ownLogo(wp)` only an uploaded one, `A.baseLogo(wp, color)` the fallback. `admin_update_store` takes `logo_url` in `p_patch` (null removes it; a missing key leaves it, so old pages are safe) and accepts only our `avatars` bucket. The crop sheet is the profile one in logo mode (`A.account.pickLogo`): it finds the logo against the border colour and starts with all of it inside the circle. The 1-week and 1-day three-store art keeps its shared logo.
- **Colours** (2026-12-31). Any colour may be saved in `stores.color`. `A.palette(color, dark)` derives every other colour (band text, ink, soft background, chip, border) and picks shades until text reaches 4.5:1 and borders 3:1; `v2/main.html` holds the same function, so change both. CSS uses `--acc-on`, `--acc-line`, `--band-tint`, `--band-edge` and `--ev-ink` with the old values as fallbacks. The three built-in stores keep their hand-made palette until their DB colour differs from it; the art behind their exported images never changes colour. Picker: `js/25-color.js`.
- **Weekly headcount** (2026-12-31, `supabase-v2-store-week.sql`). `store_week` holds one row per store and weekday (open, day need, night need); no row means open with no need, which is how the three built-in stores stay unchanged. `store_day_plan` overrides one date. The gap is computed, never stored: `A.store.day()` adds `virtual` slots (and virtual night 부족) up to `dayNeed` / `nightNeed` for today onward, after counting people and hand-made empty rows. When staff apply to a virtual slot, `apply_open_slot` creates one empty shift and lists it in `auto_slots`; such rows only count inside the gap. A virtual slot has a string id, so never pass it to an RPC.
- **Weekly closed days.** Order: `closures`, then `store_day_plan.open`, then the weekday. A date that already has a shift or a night is never treated as a weekly closed day, so changing the weekdays hides nothing. Screens read `closure_view` and `rest_day_view` together; do not merge them, because the guest page uses the last `closure_view` date as its limit. `day().rest` marks a weekly one. Stores listed in `week_store_view` use the table: there an open day without shifts is not 휴무 (guest week, month and day, and exported images); the other stores keep the old rule. The trigger `rest_day_block` rejects shifts, nights, night questions and submissions on those days. Guests never receive the need numbers. Editor: `js/26-week.js`.
- **Known limit:** `Prefer: count=planned` returns the planner's estimate, so someone who already knows a name could guess a rough row count. Left as is.
- `staff_directory()` leaves out staff whose shifts are all in hidden stores. A new person with no shift yet is still listed by name.

## Private reads (2026-12-30, `supabase-v2-private-reads.sql`, applied some days after the page that sends the token)
- Unpublished months (shifts, closures, events, nights, night members, applications): admins only. Swaps, comments, applications and night questions: signed-in staff. `submission_answer_view`: admins only; staff read their own answers with `my_submission`.
- `_req_staff()` is true for any live session token in `x-moe-token`. A missing or dead token reads as a guest and returns empty rows, never an error, so an empty list can also mean the header was not sent.
- `store.loadStatus()` drops a cached month when it turns published, because a staff member may have cached it empty.
- A guest can no longer step into an unpublished month that already has shifts: the page takes its last day from `shift_view`, which now ends at the last published month.
- **A month with no status row** is public up to `_open_until()` ('2027-01') and unpublished after it. `schedule_status_view` also returns those later months (24 ahead) as `published=false`, so the pages need no rule of their own. Opening submissions no longer publishes a month.
- **Night answers on resubmit:** the form sends every night question, cleared ones as `''`. When no `n:` key arrives at all, `submit_shift` takes it for an old page that could not read the questions and keeps the stored night answers.
- **One person, one day, one store, once:** the trigger `_shift_once()` on `shifts` and `night_members` refuses a second row from any function, and an edit that clears or equals the start times of a split shift (`supabase-v2-event-source.sql`; the time of a pair that already overlaps can still be edited); `admin_import_shifts` skips such rows and returns how many as `skipped`. Two shifts with different start times are a split shift and pass, and reopening a closed day restores its rows as they were. An open old page shows an admin empty unpublished months, which is how doubles got in.
- **Events live in `day_events` only** (`supabase-v2-event-source.sql`): `shift_view.memo` is read from it by date and store. `shifts.memo` is still written but no page reads it, so moving a shift no longer carries an event along. A later file that recreates `shift_view` must keep that line.
- **Photo list:** the policy `avatars_read` on `storage.objects` is dropped, so nobody can list the bucket with the public key. Uploads need only `avatars_insert`, and public URLs do not check policies (tested on storage-api 1.112.1). Do not add code that lists files or uploads with `upsert`.
- To undo, use the release script's rollback. Running `supabase-v2-stores.sql` again only undoes the read limits and the night-answer rule. After running that file for any other reason, run this one again.
- The emergency page (`?ui=old`) and the dev harness do not send a real token: swaps, night questions and submissions are empty there.

## Teams (2026-12-30, `supabase-v2-teams.sql`)
- **Model:** a store belongs to one team (`stores.team_id`), a person to one or more (`team_members`, role `staff` or `admin`). `staff.is_admin` now means 종합 관리자 (sees every team) and nothing else.
- **Where access is decided:** views only through `_req_scope()` / `_req_teams()`, functions only through `_need_store`, `_need_admin` + `_can_store`, `_need_person`, `_need_super`, `_admin_team`, `_sees_store`, `_my_team`. A missing gate on an admin function locks team admins out; a missing gate on a view or a staff function **opens another team**.
- **Before adding or changing a function or view:** give it a kind in `tests/teams/registry.json`, then run `node tests/teams/run.mjs --mutate` and `tests/teams/server.mjs` (needs docker only). An unregistered function or view fails the run.
- **Another team's thing answers exactly like a missing one**, text included. Refusals about a person (two teams, an admin, a 종합 관리자) are always 「종합 관리자에게 문의해 주세요」.
- **Months:** `team_months` per team. No row means `teams.month_default_public` (true only for the home team). The home team is also written to `schedule_status` for rollback. `schedule_status_view` gives one row per month for the caller's default team.
- **Old pages** send no team: reading, deleting and inserting submissions all use the same default team; a store of another team in the answers is refused with a reload message.
- **Client:** `A.teamsLive`, `A.teams()`, `A.teamId()` (the team on screen), `A.useTeam(id)`, `A.isAdmin()` (admin of the team on screen), `A.anyAdmin()`, `A.isSuper()`, `A.canEdit(wp)`, `A.teamOf(wp)`, `A.teamArg()` (spread into RPC args; empty before the SQL is applied). `A.FLOORS`, `store.staff()`, `store.status()` and saved images cover the team on screen only. 대타, 내 근무 and the bell can hold both teams, so pass the store: `isDraft(ds, wp)`. Do not pass `isDraft` straight to `some()`; the index would arrive as `wp`.
- **Hidden store** now means hidden from guests and other teams. Its own team sees it once the month is published, and the 한눈에 image includes it, marked 「공개 전」, after a confirm. The Instagram image still leaves it out.
- **Teams and roles never touch the login** (2026-12-31, owner; replaces "new access means a new login"). Joining or leaving a team, or becoming a team admin or 종합 관리자, keeps the PIN, sessions, MateYou link and push subscriptions, because many people work in both teams. `admin_set_member` and `admin_set_role` always return null. Only 「PIN 초기화」 changes a PIN, and only a 종합 관리자 may change the PIN of someone in two teams or of an admin. Leaving the last team ends the sessions. `_fresh_login` is left in the DB unused; do not call it.
- **Sign-up** (`mateyou_join`) sets `staff.waiting`; team admins see only the name and can add the person. People removed from a team are not waiting and are not shown to other teams.
- **Guest address:** `/<slug>` → `vercel.json` rewrite → `api/page.mjs`, which puts the team's title and preview text into `v2/main.html`. The page sends `x-moe-team`. Which slugs exist is known only to the DB; unknown and not-yet-open slugs give the same 404 with `no-store`. If a `<meta>` line in the head of `main.html` changes, `render()` throws; `server.mjs` catches it.
- **A lone 종합 관리자 must stay linked to MateYou:** five wrong PINs from anyone who knows the name lock the PIN login; MateYou sign-in ignores the lock.
- **Locked-out 종합 관리자:** run SQL from the owner's machine. Unlock: `update staff set locked = false, failed_attempts = 0 where id = …;`. Still cannot sign in: `update staff set is_admin = true where id = …;` on a team admin who can, then reset the PIN on screen.
- **Two guest addresses** (2026-12-31, owner). `teams.on_home` ("본점 주소에도 보이기", 관리 > 팀) shows a team's open stores to guests at the home address as well; its own address shows only its own. It changes guest reads only. `_req_teams()` keeps `is_default` to one team so `schedule_status_view` has one row per month. `main.html` judges a month per store's team (`draftMonths.has(ym, wp)`); under 전체 a month is hidden only when every visible team has it unpublished. Logged out, `staff.html` shows those stores without a team switch.
- **Splitting while the new store is already open:** the first run copies what guests see now: `on_home` on, the store code as the address, and this month's and later publish/submit states. Answers that chose that store move to the new team; a person outside the team keeps theirs unseen until they join.
- **Self-refresh** (`25-fresh.js`): an open staff page reloads when `staff.html` has a new ETag or when teams appear in the DB. It checks on return and every 3 minutes, and waits while a sheet is open, a submission is being picked, text is being typed or the screen was touched in the last 20 seconds.
- **Weekly headcount and teams:** `supabase-v2-teams.sql` redefines who may read and change it. Guests get `rest_day_view` and `week_store_view` for the stores their address shows; `staff_day_plan` returns only stores of the caller's teams, and unpublished months only to that team's admins (`_store_month`); `apply_open_slot` answers another team's store, an unknown store and an unpublished month alike. The counting (`_day_plan`, `_rest_day`) and the block trigger have no team rule of their own. Order in the DB: store-week, private-reads, teams. Do not run an earlier file again after a later one.
- **Picks survive a reload:** 제출 keeps what is being picked in `sessionStorage.submit_picks`. When teams first appear, picks made before are moved to the home team without the choices for stores that left it.
- **Other teams' stores in 스케줄, view only** (2026-12-31, owner). 일별 · 주간 · 월간 · 야간 also show the stores of other teams, after the current team's. The page reads them **as a guest** (`guestRead` in `02-store.js`: no token, no slug), so the server rules for guests decide what comes: published months only, and only teams with `on_home`. It asks for guest columns only, without shift ids, open slots or 부족 rows. `A.looking(wp)` is true for such a store, `A.lookStores()` lists them, `A.store.look(ds, wp)` returns the day. Cells carry `data-look` instead of `data-drop-wp` and no ids, so no tool, drag or menu can act on them. 한눈에, 내 근무, 제출, images and 관리 use `A.FLOORS` and stay with the current team.
- **Choosing teams after a MateYou login** (2026-12-31, owner; `27-teampick.js`, `supabase-v2-team-pick.sql`). `photoNext` in `04-auth.js` calls `A.teamPick.next()` before the photo sheet. `my_team_choices` says whether to ask: every login while the person has no team, once otherwise (closing the sheet counts). `join_teams` adds the person as `staff` at once, keeps their login, and writes a `team_joined` row for that team's admins (pushed by `notify`). Later from 내 정보 > 일하는 팀; nobody can leave by themselves.
  - Only a session MateYou created may choose: `_mateyou_session` records it in `mateyou_sessions`, and `_mateyou_verify` checks that and the live link. A PIN session opens MateYou first and the sheet comes after. Sessions made before the SQL must sign in again.
  - Removals are remembered twice: `team_removed` (staff id) and `team_removed_members` (MateYou member id, no reference to `staff`). A person whose staff row was deleted, or whose link was dropped after a PIN change, can sign up again as a new staff row, and the member id still keeps them out of that team. `mateyou_members` records every member id a staff row was ever linked to, because `_mateyou_resolve` clears `staff.mateyou_member_id`. Triggers on `team_members` and `staff` do the writing, so `admin_set_member` can be redefined freely; an admin adding the person back clears both marks. A direct call for such a team gets the same error as for a hidden or missing one.
  - Someone removed from one team may still choose another by themselves (owner: working in both is common). When nothing is left to choose the screen says 팀 배정을 기다리는 중이에요.
  - 관리 > 뺀 사람 (`admin_removed`, `admin_restore_member`): a team admin puts back someone removed from their own team, as staff, with the PIN and login unchanged. `A.teamPick.removed(el)` appends the section to any admin screen; `43-adm-people.js` calls it at the end of 직원 for one team.
  - Ship order: this SQL first, then `notify`, then the page. Run it after `supabase-v2-teams.sql`; either order with `supabase-v2-admin.sql`.
  - 내 근무 reads both teams and sorts by date, day shift before night.

## Admin screens (2026-12-31, `40-adm.js` … `43-adm-people.js`, `css/40-adm.css`)
- **Shape:** 할 일 (daily work, finished in place) plus a workbench (근무표). One column on phones; menu, main and side pane from 1024px. `A.adm.panel(key, title, draw)` opens the side pane when wide and a sheet on phones; never open a sheet for something the pane can hold.
- **Scope:** `A.adm.isAll()` is 모든 팀, only for a 종합 관리자 with two or more teams. Creating a team, moving a store and choosing admins exist only there. A team admin with one team sees no team name, switch or lock: things they lack are absent, not disabled.
- **Counting:** `A.adm.summary()` works out each team's vacancies, requests, month stage and the one most urgent thing (`topOf`). It reads `A.store.day`, so weekly headcount and hand-made slots are already included.
- **Grid (`42`):** state lives in `G`; edits paint at once, queue for 0.4s, then go out in one `admin_set_assignments` call. There is no per-cell fallback: without that function a save fails, says so and the cells go back. **The SQL goes out before the page, and comes back after it.**
  - Each team and month has its own save line (`lineOf`: queue, timer, undo stack, last cells known to be on the server), so a save always carries the team and month it was painted on. `flush()` returns one promise that ends when the line is empty, including cells painted while it was sending.
  - `live()` is the only gate for edits: the grid on screen must be the current team and month, loaded, and not being redrawn or undone. While another team or month loads, the old screen gets `.ad-wait`.
  - `load()` returns null when any read fails. An empty grid would let a brush or 가져오기 move people who are already placed. A grid that was there stays, with 「불러오지 못했어요」, and refuses edits (`G.off`).
  - 채우기 and 가져오기 re-read the month before counting and again after the confirm, because other admins work on the same month.
  - Repainting goes through `redraw()`, which returns focus to the same cell; exactly one cell has `tabindex="0"`.
- **A failed read is never zero.** `allAnswers`, `nightQuestions` and `swaps` return `[]` with `.failed`; `summary()` and `pool()` return null; the page shows `D.failBox()` with 「다시 불러오기」.
- **New server functions** (`supabase-v2-admin.sql`, after `supabase-v2-teams.sql`) are probed through `admin_log` (`probe`); all go in and out in one transaction, so one probe covers them. While they are missing the related buttons and the 기록 menu do not render. A dropped connection is not an answer: it asks again.
- **Saving the grid never deletes and re-inserts a shift.** `admin_set_assignments` leaves a shift that is already in that store, moves one by changing its store only (an open swap post is cancelled, not deleted), fills a hand-made empty slot or the person's own request first, and keeps removed rows in `shift_trash`. It returns `undo`: rows the page sends back as they are. Do not build an undo in the page. `admin_set_assignment` (old pages) uses the same `_put_day`.
- **Locks:** (team, month) → `admin_set_day_off:<date>:<store>` → `stores` → `shifts`, through `_lock_days`. Read `closures` after taking them.
- **Activity log:** written only by `_log`, `_log_wp`, `_log_person`. A new `admin_*` function must call one of them or be listed under `logs.no` in `tests/teams/registry.json`, or the test fails. The body holds kinds and values; `43-adm-people.js` turns them into sentences, so a new kind needs a line there. A 종합 관리자 outside the team shows as 「종합 관리자」 to team admins.
- **Undoing the SQL:** `supabase-v2-admin-rollback.sql` restores the function definitions first and leaves the tables. Put the old page back first, because the new grid cannot save without the new SQL. Running `supabase-v2-teams.sql` again after the admin SQL stops with an error on `team_month_view`; that is the guard.
- **퇴사 처리** (2026-12-31, owner; `supabase-v2-leave.sql`). Nothing is deleted: past shifts and the name stay, the login is locked, and putting the person back in a team opens it again with the same PIN and MateYou link.
  - A person has left when they have no team, are not `waiting` and are not a 종합 관리자. The server decides this only in `_left(staff)`; `directory()` in `02-store.js` marks the same people `left`. `A.store.everyone()` leaves them out, `A.store.gone()` returns them (종합 관리자 only). There is no column for it.
  - Every way in checks `_left`: `_verify`, `_mateyou_verify`, `_req_teams`, `staff_signin`, `mateyou_link`, `_mateyou_resolve`, `_mateyou_link_member`. **Anyone redefining one of these must keep that line**; `run.mjs` calls every function as a person who left. The reason is told only after a correct PIN or a MateYou login.
  - Removing someone from their last team locks them the same way, but keeps their sessions, so moving a person between teams in either order never signs them out. `admin_leave_staff` also deletes the sessions. A 종합 관리자 without a team must get one before stepping down.
  - `admin_delete_staff` refuses when any shift, night or closed-day backup names the person.
  - `_shift_member` (trigger) lets only team members into shifts from today on. A shift restored by reopening a closed day comes back as an open slot when its person has left the team, except today's shift that was kept on purpose; `_swap_member` closes the swap posts and requests that come back with it. Leaving clears future work in **every** team, not only the current ones.
  - 빼기 and 퇴사 처리 ask 「오늘 근무 남기기 / 비우기」 when there is a shift today (`p_keep_today`); bulk removal and team changes always keep it. An account that never worked is offered 계정 지우기 first, because leaving it as 퇴사 blocks its MateYou account from linking to the person's real one.
  - Guests get no photo or Instagram of someone who left (`shift_view`, `night_member_view`); staff still do. 근무자 찾기 starts with people who work this month or later, and a typed name finds the others.
  - The grid, 일수 and the spreadsheet add people who worked that month but are no longer in the team (`G.gone`, `G.rows`), read-only. Count people with `G.people`, draw them with `G.rows`. A team admin sees 「뺀 사람」, never 「퇴사」, because whether someone still works in another team is not theirs to know.
  - Ship order: SQL, `notify`, page. Undo: page first, then `supabase-v2-leave-rollback.sql`. Re-running the older admin, team-pick or teams SQL while this is in stops with an error.
- **Who has to submit** (2026-12-31, owner; `supabase-v2-submits.sql`). `team_members.submits` is separate from the role and set per team; a person who is off can still submit, and shows for that month once they do.
  - Two more groups are not counted as missing, computed on every read and never stored: `rest` (쉬는 중: in the team for 8 weeks or more with no trace in the last 8) and `block` (로그인 막힘: the conditions of `staff_signin`). The server decides both in `_unasked()`; what counts as a trace is only in `_recent_staff()` (when in doubt, add a trace: it hides fewer people).
  - `admin_remind_submission` leaves out the same people, so 미제출 and the number sent are equal. **Any new list or count must use `A.store.asked(people, sent, team)`**, not `people.filter(...)`.
  - Pickers and grid rows leave out `A.store.quiet(p)` (off or resting) and show them when the name is typed. A person who has a shift that month always keeps the grid row. Blocked people stay in pickers and rows, because they may still work.
  - **숨긴 사람** (직원, one tab): resting people, plus 뺀 사람 for a team or 퇴사 for 모든 팀. They leave the 직원 count, 확인 필요, 미연결, the MateYou link rate and the locked list, but a typed name finds them from any tab. `admin_remind_mateyou_link` skips resting people too; the menu counts exactly who receives it. Past days show work only (grid, calendar), and past nights fold; nothing is dropped from the data.
  - Changed with `admin_set_submits` (`A.adminActs.setSubmits`, with undo). It writes nothing else. Ship order: SQL, page. Undo: page first, then the rollback file; the chosen values stay.
  - Dev: `?demo=teams&off=1`, and `&as=off` for a manager who does not submit.
- **Answers** are read in pages of 1,000 (`allAnswers`); a 105-person month has about 3,000 rows. `store.answers()` pages the same way.
- **Dev:** `?demo=teams&as=super|home|new|crew` runs on two invented teams in memory (`dev/teams-demo.js`), never the live DB. `&teams=5`, `&need=0`, `&db=now` (new functions missing), `&db=noteam` (before the team split), `&fail=<rpc>`, `&slow=<ms>`, `&bar=0`.


## Same names (2026-12-31, owner; `supabase-v2-same-name.sql`)
- **Rule:** names may repeat, but among people with the same name only one may have a PIN; the rest sign in with MateYou only. `staff_name_pin_key` (unique name where pin is not null) and the trigger `_staff_pin_seat` hold it, whichever function sets the PIN. The seat belongs to the lowest id. A person with a PIN cannot be renamed to an existing name. A person who has left does not hold the seat: it is freed when someone else sets a PIN.
- **Sign-in stays a single lookup:** `staff_signin` and `mateyou_link` look only at rows with a PIN, so there is never a choice to show before login. Dropping the old unique constraint without this change locks PIN users out.
- **The SQL patches existing definitions** (`sn_patch`: replace one line of the current definition, stop if the line is not there) instead of restating them, so work by other files in the same functions survives. Older files (teams, mateyou, team-pick, admin and its rollback) stop when a repeated name exists.
- **Joining:** the new page calls `mateyou_join_same`; without `p_same` it only reports `same`. The sheet asks 내 계정이에요 (goes to the PIN link with the name filled in) or 다른 사람이에요. This keeps a PIN user from creating a second account by mistake. `mateyou_join` and `admin_rename_staff` still refuse, so old pages never create a repeated name.
- **Telling people apart:** `same_names()` returns, only for repeated names the caller can see, the main store (or the join date), the join date and the photo. Stores come through `shift_view`, so hidden stores and unpublished months stay out. It is one of the two rpcs that carry the token header (`00-config.js`). Notifications and logs keep the plain name; the reader's page adds the tag from the id.
- **Client:** `02-store.js` turns the name into `하나(마츠리)` as it reads (`nameOf`), so every list, toast and confirm is covered without extra work. `raw` is the plain name on directory rows (use it to compare or edit). Inside a store cell use `A.cellNm(p)` / `A.cellText(p)`: plain name, plus the join date when the cell holds two. `A.nm(name)` renders the tag as small text; before 「님」 use `A.esc`. `A.avatar(name)` finds the photo of a tagged name by itself. Public images use `p.cell`.
- **Second account made by mistake:** `admin_merge_staff` moves shifts, nights, answers, applications, swaps and teams to the earlier person with the same name, then deletes the account.
- **Undo:** `supabase-v2-same-name-rollback.sql` works only while no name repeats. After that use `supabase-v2-same-name-stop.sql`, which stops new ones and leaves everyone able to sign in.

## Submission periods: monthly or every N weeks, per team (2026-12-31, `supabase-v2-periods.sql`)

The owner asked for two-week submission, per team. A team with no row in `submit_rules` is monthly and nothing about it changes: same queries, same HTML. Never write a store's or a team's name in code for this.

- **Data.** `submit_rules` (from, to, weeks, deadline days), `submit_periods` (only periods someone touched: closed or reopened, deadline, published), `submit_sends` (who sent which period). A period is a date range. `submission_answers` is never rewritten: answers are found by date, and `ym` is always the month of that date, so a period across two months has rows in both.
- **Open and close.** A period opens by itself N weeks before it starts and is due `due_before` days before. A passed deadline does not close it. It closes when an admin closes it, publishes it, or it starts. No cron: `_periods()` computes it on read, with the day changing at 06:00.
- **Visibility.** A date under a rule is visible only when its period is published, even if the month is published. A date outside every rule follows the month (`team_months`). The seven views, `_store_month` and `staff_day_shorts` share that rule.
- **Who sent.** Monthly teams: any answer in the month. Period teams: `submit_sends`, because someone who had sent a whole month has only the first half of a period that crosses it.
- **Changing the unit** (`admin_set_submit_rule`, top admin): only after the last touched period. Shifts already visible stay visible, hidden ones stay hidden; a period holding both is refused. Emergency return to months: `select _submit_rule_clear(<team id>)` in the SQL editor.
- **Client.** `A.unit` (02-store.js) treats both with one key: `2027-02` is a month, `2027-01-15` is the period starting that day. `days / name / shift / next / of / at` take either. Days before a team's first period stay a short "month" (`1/1~1/14`); if that team has no shift there it is not open yet, so no vacancies are counted. `29-period.js` draws the submit screen and the 제출 단위 sheet. When the period asks about nights, the screen has two groups, 주간 (all weeks) then 야간 (one row per night), each with its own 미선택 count; a line marks where the week changes. Without nights there are no group titles. The month form uses the same two titles. The admin grid, tools and publish sheets take the same key.
- **Views call functions as the reader.** `submit_period_view` must go through `_req_periods()`; calling `_periods()` in a view fails for anon.
- **Tests.** `tests/teams/period.mjs` (after `run.mjs`). Demo: `?demo=teams&unit=2w&day=15` (also `unit=m`, `unit=first`, `nights=3`, `nights=0`, `db=noperiod`).
- **Deploy order:** notify → SQL → pages → choose the unit in 팀 설정. Nothing changes until the last step.
