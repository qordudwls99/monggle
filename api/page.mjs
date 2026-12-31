// 팀마다 다른 손님 주소 (moetable.com/<글자>). main.html 의 제목 · 미리보기 글만 바꿔서 보내요 (Vercel 함수, 패키지 없음).
// 카카오톡 같은 미리보기는 화면 코드를 돌리지 않고 처음 받은 글만 읽어서 서버가 넣어야 해요.
// 어떤 글자가 진짜 주소인지는 DB 만 알아요. 없는 주소와 아직 열지 않은 주소는 질의 하나로 똑같은 404 예요.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const HTML = readFileSync(join(process.cwd(), 'v2', 'main.html'), 'utf8');
const pick = k => (HTML.match(new RegExp(`${k}:\\s*'([^']+)'`)) || [])[1];
const API = process.env.PAGE_API || pick('SUPABASE_URL'), KEY = pick('SUPABASE_ANON_KEY');   // 화면에 이미 있는 공개 값
const SITE = 'https://www.moetable.com';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const send = (body, status, cache) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff' } });
const none = () => send('<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>404</title><body style="font-family:system-ui,sans-serif;text-align:center;padding:30vh 20px">페이지를 찾을 수 없어요</body></html>', 404, 'no-store');

// 자리마다 정확히 한 번 있어야 해요. main.html 이 바뀌어 못 찾으면 본점 글이 나가지 않게 멈춰요
export function render(html, t) {
  const url = esc(`${SITE}/${t.slug}`), title = esc(t.title || '출근표'), text = esc(t.og_text || '출근표와 이벤트'), img = t.og_image ? esc(t.og_image) : '', icon = t.icon_url ? esc(t.icon_url) : '';
  const put = (re, to) => { if ((html.match(new RegExp(re.source, 'g')) || []).length !== 1) throw new Error('main.html: ' + re.source); html = html.replace(re, () => to); };
  put(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  put(/<meta name="description"[^>]*>/, `<meta name="description" content="${text}" />`);
  for (const p of ['og:site_name', 'og:title', 'og:image:alt']) put(new RegExp(`<meta property="${p}"[^>]*>`), p === 'og:image:alt' && !img ? '' : `<meta property="${p}" content="${title}" />`);
  put(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${text}" />`);
  put(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}" />`);
  put(/<meta property="og:image"[^>]*>/, img ? `<meta property="og:image" content="${img}" />` : '');   // 그림이 없으면 본점 그림도 내보내지 않아요
  for (const p of ['og:image:width', 'og:image:height']) put(new RegExp(`<meta property="${p}"[^>]*>`), '');
  put(/<meta name="twitter:card"[^>]*>/, `<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}" />`);
  put(/<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${title}" />`);
  put(/<meta name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${text}" />`);
  put(/<meta name="twitter:image"[^>]*>/, img ? `<meta name="twitter:image" content="${img}" />` : '');
  put(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}" />`);
  put(/<meta name="apple-mobile-web-app-title"[^>]*>/, `<meta name="apple-mobile-web-app-title" content="${title}" />`);
  if (icon) { put(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${icon}" />`); put(/<link rel="apple-touch-icon"[^>]*>/, `<link rel="apple-touch-icon" href="${icon}" />`); }
  return html;
}

export async function GET(request) {
  const slug = new URL(request.url).searchParams.get('slug') || '';
  if (!/^[a-z0-9][a-z0-9-]{1,19}$/.test(slug)) return none();
  let rows;
  try {
    const r = await fetch(`${API}/rest/v1/rpc/guest_team`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ p_slug: slug }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    rows = await r.json();
  } catch (e) { return send('<!DOCTYPE html><meta charset="utf-8"><title>잠시 후 다시</title><body>불러오지 못했어요', 503, 'no-store'); }
  return rows.length ? send(render(HTML, rows[0]), 200, 'public, max-age=0, must-revalidate') : none();
}
