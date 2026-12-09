// Apply the saved appearance before first paint (System / Light / Dark / Terminal / Parano1d World / Cyber, plus Paranoid orange).
// Terminal is the Dark structure with its own tokens: data-theme=dark plus data-look=terminal (same as the website and iOS).
(function () {
  var c = 'system', para = false; try { c = localStorage.getItem('p1w-theme') || 'system'; para = localStorage.getItem('p1w-paranoid') === 'on'; } catch (e) {}
  if (c === 'cyber' && localStorage.getItem('p1w-theme-v2') !== '1') { try { localStorage.setItem('p1w-theme', 'world'); } catch (e) {} c = 'world'; }
  try { localStorage.setItem('p1w-theme-v2', '1'); } catch (e) {}
  var mode = (c === 'cyber' || c === 'world') ? c : (c === 'dark' || (c === 'system' && !(window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches))) ? 'dark' : 'light';
  if (c === 'terminal') mode = 'dark';
  var r = document.documentElement; r.setAttribute('data-theme', mode); if (c === 'terminal') r.setAttribute('data-look', 'terminal'); r.setAttribute('data-theme-choice', c); if (mode === 'cyber' || mode === 'world') r.setAttribute('data-mono', '');
  if (para) r.setAttribute('data-paranoid', 'on');
})();
