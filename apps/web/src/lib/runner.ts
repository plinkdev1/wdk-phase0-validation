import type { TestResult } from '@wdk-phase0/shared';

/**
 * Append a single test result to the given container.
 * Includes a `data-test-id` attribute so we can target it in dev tools.
 */
export function renderResult(result: TestResult, container: HTMLElement): void {
  const icon =
    result.status === 'pass' ? '?' :
    result.status === 'fail' ? '?' :
    result.status === 'skipped' ? '??' : '?';

  const wrapper = document.createElement('article');
  wrapper.className = `test-result test-result--${result.status}`;
  wrapper.setAttribute('data-test-id', result.id);

  const duration = result.durationMs != null
    ? ` (${result.durationMs.toFixed(0)} ms)`
    : '';

  wrapper.innerHTML = `
    <h2>${icon} Test ${result.id} — ${escapeHtml(result.name)}</h2>
    <p><strong>Status:</strong> ${escapeHtml(result.status)}${duration}</p>
    ${result.evidence ? `<p><strong>Evidence:</strong> <code>${escapeHtml(result.evidence)}</code></p>` : ''}
    ${result.notes ? `<details><summary>Notes / stack</summary><pre>${escapeHtml(result.notes)}</pre></details>` : ''}
  `;
  container.appendChild(wrapper);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return c;
    }
  });
}
