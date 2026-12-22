// Paper or Carbon before the first paint, from this browser only (never a cookie).
try { document.documentElement.dataset.theme = localStorage.getItem('rs-theme') === 'paper' ? 'paper' : 'carbon'; } catch { /* Carbon */ }
