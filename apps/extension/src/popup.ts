/// <reference types="chrome" />

const addressOut = document.getElementById('address-out')!;
const diagnostics = document.getElementById('diagnostics')!;
const getAddressBtn = document.getElementById('get-address') as HTMLButtonElement;

interface CallRecord {
  ts: string;
  rttMs: number;
  initMs: number | null;
  swSpawnedAt: number | null;
  address: string;
}

const callHistory: CallRecord[] = [];

getAddressBtn.addEventListener('click', async () => {
  addressOut.textContent = 'Querying SW…';
  const t0 = performance.now();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_ADDRESS' });
    const rttMs = performance.now() - t0;
    if (response?.ok) {
      addressOut.textContent = response.address as string;
      callHistory.push({
        ts: new Date().toLocaleTimeString(),
        rttMs: Math.round(rttMs),
        initMs: typeof response.initMs === 'number' ? response.initMs : null,
        swSpawnedAt: typeof response.swSpawnedAt === 'number' ? response.swSpawnedAt : null,
        address: response.address as string,
      });
      renderDiagnostics();
    } else {
      addressOut.textContent = `SW error: ${response?.error ?? 'unknown'}`;
    }
  } catch (err) {
    addressOut.textContent = `Send error: ${err instanceof Error ? err.message : String(err)}`;
  }
});

function renderDiagnostics() {
  if (callHistory.length === 0) {
    diagnostics.textContent = 'no calls yet';
    return;
  }
  const lines: string[] = callHistory.map((h, i) => {
    const short = h.address ? `${h.address.slice(0, 10)}…${h.address.slice(-6)}` : '?';
    const initInfo = h.initMs !== null ? ` initMs=${h.initMs}` : '';
    return `#${i + 1} [${h.ts}] rtt=${h.rttMs}ms${initInfo} ? ${short}`;
  });

  // Lifecycle inference:
  if (callHistory.length >= 2) {
    const first = callHistory[0];
    const last = callHistory[callHistory.length - 1];

    // Address match across all calls?
    const allMatch = callHistory.every((h) => h.address === first.address);
    lines.push('');
    if (allMatch) {
      lines.push('<span class="ok">? All calls returned identical address (state continuity preserved)</span>');
    } else {
      lines.push('<span class="bad">? Address mismatch across calls — state NOT restored</span>');
    }

    // SW restart detection via swSpawnedAt
    const distinctSpawns = new Set(
      callHistory.map((h) => h.swSpawnedAt).filter((v) => v !== null)
    );
    if (distinctSpawns.size > 1) {
      lines.push(`<span class="ok">? SW respawned ${distinctSpawns.size - 1}× across calls (different swSpawnedAt) — lifecycle exercised</span>`);
    } else if (callHistory.length >= 3) {
      lines.push('<span class="warn">? SW has not been restarted across calls — terminate via devtools to exercise lifecycle</span>');
    }
    void last;
  }
  diagnostics.innerHTML = lines.join('<br>');
}
