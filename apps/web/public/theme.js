// Runs before first paint so the chosen theme never flashes. Kept external because the CSP forbids inline scripts.
try { var t = localStorage.getItem('festos-theme'); if (t) document.documentElement.dataset.theme = t; } catch (e) { void e; }
