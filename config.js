// Where the portal runner lives.
// "" = the runner serves this page itself (http://127.0.0.1:8787 or the Funnel address).
// On GitHub Pages it must be the Tailscale Funnel address (no slash at the end).
window.RUNNER_URL = (location.hostname.endsWith("github.io")) ? "https://tate.tail98ff3c.ts.net" : "";
