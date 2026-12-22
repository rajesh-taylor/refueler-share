// Harness stand-in for Cloudflare Turnstile. ?ts=click makes it ask for a click; ?ts=slow passes
// after 4 s; ?ts=frames passes after 60 animation frames, so never if the browser has stopped
// drawing the gate (22 Dec 2026); ?ts=silent never answers; ?ts=fail fails the first check (error-callback) and passes after reset();
// ?ts=clickfail asks for a click, fails it once, then as ?ts=click (Share-Snags-4);
// ?ts=blocked never defines window.turnstile, like a blocked script (Share-Copy-2).
// The box sits on a text line, as Cloudflare's does, so the gate's fit is tested (2 Dec 2026).
(function () {
  const mode = new URLSearchParams(location.search).get('ts') || 'pass';
  if (mode === 'blocked') return;
  let n = 0, failed = false;
  const widgets = {};
  function run(id) {
    const { el, o } = widgets[id];
    el.innerHTML = '';
    const box = document.createElement('div');
    box.style.cssText = 'height:65px;border:1px dashed currentColor;opacity:.6;display:inline-block;overflow:hidden;padding:0 16px;font:14px/63px sans-serif;cursor:pointer;width:100%;box-sizing:border-box';
    const pass = () => { box.textContent = '✓ Success! (stub)'; o.callback && o.callback('stub-token-' + id + '-' + Date.now()); };
    const failOnce = () => {
      if (failed) { pass(); return; }
      failed = true;
      o['error-callback'] && o['error-callback']('stub-error');
    };
    if (mode === 'click' || mode === 'clickfail') {
      o['before-interactive-callback'] && o['before-interactive-callback']();
      box.textContent = '☐ Verify you are human (stub)'; box.onclick = mode === 'click' ? pass : failOnce; el.appendChild(box);
    } else if (mode === 'fail' && !failed) {
      failed = true;
      setTimeout(() => o['error-callback'] && o['error-callback']('stub-error'), 2500);
    } else if (mode === 'silent') {
      return;
    } else if (mode === 'frames') {
      let left = 60;
      requestAnimationFrame(function tick() { if (--left) requestAnimationFrame(tick); else pass(); });
    } else {
      if (o.appearance !== 'interaction-only') { box.textContent = 'Verifying… (stub)'; el.appendChild(box); }
      setTimeout(pass, mode === 'slow' ? 4000 : 600);
    }
  }
  window.turnstile = {
    render(el, o) { const id = 'ts' + (++n); widgets[id] = { el, o }; run(id); return id; },
    reset(id) { if (widgets[id]) run(id); },
    remove(id) { delete widgets[id]; },
    getResponse() { return null; },
  };
})();
