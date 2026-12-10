// 만든 이미지 보내기: 휴대폰은 공유 시트(navigator.share), 안 되면 파일로 내려받아요.
// 출근표 이미지(33-export.js)와 한눈에 이미지(14-glance.js, 여러 장)가 써요. 예전 한 달 출근표(html2canvas)는 2026-11-02 에 출근표 이미지로 합쳤어요.
{
  const A = window.App;

  async function deliver(blob, name) {
    const file = new File([blob], name, { type: 'image/png' });
    // 휴대폰: 공유 시트 → '이미지 저장' 또는 단톡방
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    // 컴퓨터: 바로 내려받기
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    A.toast('이미지를 저장했어요');
  }

  // 여러 장: 휴대폰은 공유 시트 하나에 모두(카톡에 한 번에), 안 되면 차례로 내려받아요. 컴퓨터는 모두 내려받아요.
  const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  async function deliverMany(blobs, names) {
    if (blobs.length === 1) return deliver(blobs[0], names[0]);
    const files = blobs.map((b, i) => new File([b], names[i], { type: 'image/png' }));
    if (isPhone() && navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    for (let i = 0; i < blobs.length; i++) {
      const url = URL.createObjectURL(blobs[i]);
      const a = document.createElement('a'); a.href = url; a.download = names[i];
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
      if (i < blobs.length - 1) await new Promise(r => setTimeout(r, 300));   // 브라우저가 한꺼번에 막지 않게 조금씩
    }
    A.toast(`이미지 ${blobs.length}장을 저장했어요`);
  }

  A.capture = { deliver, deliverMany };
}
