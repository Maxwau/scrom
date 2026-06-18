(function () {
  'use strict';

  const zipInput = document.getElementById('zipInput');
  const uploadArea = document.getElementById('uploadArea');
  const uploadStatus = document.getElementById('uploadStatus');
  const searchTermEl = document.getElementById('searchTerm');
  const replaceTermEl = document.getElementById('replaceTerm');
  const caseSensitiveEl = document.getElementById('caseSensitive');
  const wholeWordEl = document.getElementById('wholeWord');
  const reviewBtn = document.getElementById('reviewBtn');
  const replaceBtn = document.getElementById('replaceBtn');
  const resultsPanel = document.getElementById('resultsPanel');
  const resultsContent = document.getElementById('resultsContent');
  const downloadPanel = document.getElementById('downloadPanel');
  const downloadInfo = document.getElementById('downloadInfo');
  const downloadReportBtn = document.getElementById('downloadReportBtn');

  let uploadedFile = null;
  let lastReport = null;

  // ─── Upload ────────────────────────────────────────────────
  uploadArea.addEventListener('click', () => zipInput.click());
  uploadArea.addEventListener('dragover', e => { e.preventDefault(); uploadArea.classList.add('dragover'); });
  uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
  uploadArea.addEventListener('drop', e => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) handleFile(e.dataTransfer.files[0]);
  });
  zipInput.addEventListener('change', () => { if (zipInput.files.length > 0) handleFile(zipInput.files[0]); });

  async function handleFile(file) {
    if (!file.name.toLowerCase().endsWith('.zip')) {
      showStatus('error', 'Please upload a .zip file.');
      return;
    }

    showStatus('loading', `Uploading and extracting "${file.name}"...`);

    const formData = new FormData();
    formData.append('zipFile', file);

    try {
      const res = await fetch('/api/replacer/upload', { method: 'POST', body: formData });
      const data = await res.json();

      if (data.error) {
        showStatus('error', `Error: ${data.error}`);
        return;
      }

      uploadedFile = data;
      showStatus('success', `
        <strong>✓ Package extracted successfully</strong><br>
        <span>File: ${esc(data.filename)}</span><br>
        <span>Total files: ${data.totalFiles} (${data.textFiles} text, ${data.binaryFiles} binary)</span>
      `);

      reviewBtn.disabled = false;
      replaceBtn.disabled = false;
    } catch (e) {
      showStatus('error', `Upload failed: ${e.message}`);
    }
  }

  function showStatus(type, html) {
    uploadStatus.hidden = false;
    uploadStatus.className = `status-box ${type}`;
    uploadStatus.innerHTML = html;
  }

  // ─── Review (Preview) ─────────────────────────────────────
  reviewBtn.addEventListener('click', async () => {
    const search = searchTermEl.value.trim();
    if (!search) { alert('Enter a search term.'); return; }

    reviewBtn.disabled = true;
    reviewBtn.textContent = 'Searching...';

    try {
      const res = await fetch('/api/replacer/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          searchTerm: search,
          caseSensitive: caseSensitiveEl.checked,
          wholeWord: wholeWordEl.checked,
        }),
      });
      const data = await res.json();

      resultsPanel.hidden = false;
      renderPreview(data, search);
    } catch (e) {
      resultsPanel.hidden = false;
      resultsContent.innerHTML = `<div class="status-box error">Preview failed: ${esc(e.message)}</div>`;
    } finally {
      reviewBtn.disabled = false;
      reviewBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg> Review`;
    }
  });

  function renderPreview(data, search) {
    if (data.totalMatches === 0) {
      const assetNote = data.skippedAssetRefs > 0
        ? `<br><small style="color:var(--warning)">⚠ ${data.skippedAssetRefs} occurrence(s) found inside asset references (src, href, url) — these will be preserved to avoid breaking links.</small>`
        : '';
      resultsContent.innerHTML = `
        <div class="status-box" style="background:#f1f5f9;border-left:4px solid var(--muted)">
          No replaceable matches found for "<strong>${esc(search)}</strong>" in ${data.totalFiles} files.${assetNote}
        </div>`;
      return;
    }

    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const highlightRe = new RegExp(`(${escaped})`, caseSensitiveEl.checked ? 'g' : 'gi');

    const assetWarning = data.skippedAssetRefs > 0
      ? `<div class="status-box" style="background:var(--warning-light);border-left:4px solid var(--warning);margin-bottom:1rem;font-size:0.84rem">
          <strong>⚠ ${data.skippedAssetRefs} occurrence(s) inside asset references will be preserved</strong> (src, href, url attributes) to avoid breaking links.
        </div>`
      : '';

    resultsContent.innerHTML = `
      ${assetWarning}
      <div class="results-summary">
        <div class="rs-card"><div class="rs-val" style="color:var(--accent)">${data.totalMatches}</div><div class="rs-label">Replaceable Matches</div></div>
        <div class="rs-card"><div class="rs-val">${data.matchingFiles}</div><div class="rs-label">Files with Matches</div></div>
        <div class="rs-card"><div class="rs-val">${data.totalFiles}</div><div class="rs-label">Total Files Scanned</div></div>
      </div>
      <div style="max-height:400px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm)">
        <table class="results-table">
          <thead><tr><th>File</th><th>Matches</th><th>Preview</th></tr></thead>
          <tbody>
            ${data.details.map(d => `
              <tr>
                <td style="font-family:monospace;font-size:0.8rem;word-break:break-all">${esc(d.file)}${d.assetSkipped ? `<br><small style="color:var(--warning)">${d.assetSkipped} in asset refs (preserved)</small>` : ''}</td>
                <td><strong>${d.count}</strong></td>
                <td>
                  ${d.snippets.length > 0 ? `
                    <div class="snippet-list">
                      ${d.snippets.map(s => `<div class="snip-line"><span class="line-num">L${s.line}</span>${highlight(esc(s.text), search)}</div>`).join('')}
                    </div>
                  ` : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // ─── Replace All ───────────────────────────────────────────
  replaceBtn.addEventListener('click', async () => {
    const search = searchTermEl.value.trim();
    const replace = replaceTermEl.value;
    if (!search) { alert('Enter a search term.'); return; }

    if (!confirm(`Replace all occurrences of "${search}" with "${replace}" across the entire SCORM package?`)) return;

    replaceBtn.disabled = true;
    replaceBtn.textContent = 'Replacing...';

    try {
      const res = await fetch('/api/replacer/replace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          searchTerm: search,
          replaceTerm: replace,
          caseSensitive: caseSensitiveEl.checked,
          wholeWord: wholeWordEl.checked,
        }),
      });
      const report = await res.json();

      if (report.error) {
        resultsPanel.hidden = false;
        resultsContent.innerHTML = `<div class="status-box error">Error: ${esc(report.error)}</div>`;
        return;
      }

      lastReport = report;
      resultsPanel.hidden = false;
      renderReport(report, search, replace);

      // Show download panel
      downloadPanel.hidden = false;
      downloadInfo.innerHTML = `
        <strong>scorm-package-updated.zip</strong>
        <span>${formatBytes(report.outputSize)} · ${report.totalReplacements} replacements in ${report.modifiedFiles} files</span>
      `;
    } catch (e) {
      resultsPanel.hidden = false;
      resultsContent.innerHTML = `<div class="status-box error">Replace failed: ${esc(e.message)}</div>`;
    } finally {
      replaceBtn.disabled = false;
      replaceBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg> Replace All`;
    }
  });

  function renderReport(report, search, replace) {
    const modified = report.details.filter(d => d.status === 'modified');
    const skipped = report.details.filter(d => d.status === 'skipped');
    const noMatch = report.details.filter(d => d.status === 'no-match');

    const assetNote = report.skippedAssetRefs > 0
      ? `<div class="status-box" style="background:var(--warning-light);border-left:4px solid var(--warning);margin-top:0.8rem;font-size:0.84rem">
          <strong>⚠ ${report.skippedAssetRefs} occurrence(s) inside asset references were preserved</strong> (src, href, url attributes) — links remain intact.
        </div>`
      : '';

    resultsContent.innerHTML = `
      <div class="status-box success">
        <strong>✓ Replacement complete!</strong> — "${esc(search)}" → "${esc(replace)}"
      </div>
      ${assetNote}
      <div class="results-summary" style="margin-top:1rem">
        <div class="rs-card"><div class="rs-val" style="color:var(--success)">${report.totalReplacements}</div><div class="rs-label">Replacements Made</div></div>
        <div class="rs-card"><div class="rs-val" style="color:var(--accent)">${report.modifiedFiles}</div><div class="rs-label">Files Modified</div></div>
        <div class="rs-card"><div class="rs-val">${report.scannedFiles}</div><div class="rs-label">Files Scanned</div></div>
        <div class="rs-card"><div class="rs-val" style="color:var(--muted)">${report.skippedBinary}</div><div class="rs-label">Binary Skipped</div></div>
        ${report.skippedAssetRefs > 0 ? `<div class="rs-card"><div class="rs-val" style="color:var(--warning)">${report.skippedAssetRefs}</div><div class="rs-label">Asset Refs Preserved</div></div>` : ''}
      </div>
      <div style="max-height:350px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);margin-top:0.8rem">
        <table class="results-table">
          <thead><tr><th>File</th><th>Status</th><th>Replacements</th></tr></thead>
          <tbody>
            ${modified.map(d => `<tr><td style="font-family:monospace;font-size:0.8rem">${esc(d.file)}${d.assetSkipped ? `<br><small style="color:var(--warning)">${d.assetSkipped} asset ref(s) preserved</small>` : ''}</td><td class="status-modified">Modified</td><td><strong>${d.replacements}</strong></td></tr>`).join('')}
            ${skipped.slice(0, 10).map(d => `<tr><td style="font-family:monospace;font-size:0.8rem">${esc(d.file)}</td><td class="status-skipped">Skipped</td><td>—</td></tr>`).join('')}
            ${skipped.length > 10 ? `<tr><td colspan="3" style="color:var(--muted);font-size:0.8rem;text-align:center">...and ${skipped.length - 10} more binary/skipped files</td></tr>` : ''}
          </tbody>
        </table>
      </div>
    `;
  }

  // ─── Download Report ───────────────────────────────────────
  downloadReportBtn.addEventListener('click', () => {
    if (!lastReport) { alert('No report available.'); return; }

    const lines = [];
    lines.push('═'.repeat(80));
    lines.push('  SCORM PACKAGE REPLACEMENT REPORT');
    lines.push('═'.repeat(80));
    lines.push(`  Date:             ${new Date().toISOString()}`);
    lines.push(`  Search Term:      "${searchTermEl.value}"`);
    lines.push(`  Replace With:     "${replaceTermEl.value}"`);
    lines.push(`  Case Sensitive:   ${caseSensitiveEl.checked ? 'Yes' : 'No'}`);
    lines.push(`  Whole Word:       ${wholeWordEl.checked ? 'Yes' : 'No'}`);
    lines.push('');
    lines.push('─'.repeat(80));
    lines.push('  SUMMARY');
    lines.push('─'.repeat(80));
    lines.push(`  Total Files:         ${lastReport.totalFiles}`);
    lines.push(`  Text Files Scanned:  ${lastReport.scannedFiles}`);
    lines.push(`  Files Modified:      ${lastReport.modifiedFiles}`);
    lines.push(`  Binary Skipped:      ${lastReport.skippedBinary}`);
    lines.push(`  Total Replacements:  ${lastReport.totalReplacements}`);
    lines.push('');
    lines.push('─'.repeat(80));
    lines.push('  FILE DETAILS');
    lines.push('─'.repeat(80));

    for (const d of lastReport.details) {
      if (d.status === 'modified') {
        lines.push(`  [MODIFIED] ${d.file} — ${d.replacements} replacement(s)`);
      } else if (d.status === 'skipped') {
        lines.push(`  [SKIPPED]  ${d.file} — ${d.reason || 'binary'}`);
      } else if (d.status === 'no-match') {
        lines.push(`  [NO MATCH] ${d.file}`);
      }
    }

    lines.push('');
    lines.push('═'.repeat(80));

    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'replacement-report.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // ─── Helpers ───────────────────────────────────────────────
  function esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function highlight(text, term) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${escaped})`, caseSensitiveEl.checked ? 'g' : 'gi');
    return text.replace(re, '<mark>$1</mark>');
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }
})();
