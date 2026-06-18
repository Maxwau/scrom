(function () {
  'use strict';

  // ─── DOM ────────────────────────────────────────────────────
  const projectListEl = document.getElementById('projectList');
  const summaryView = document.getElementById('summaryView');
  const projectView = document.getElementById('projectView');
  const statsGrid = document.getElementById('statsGrid');
  const summaryTableWrap = document.getElementById('summaryTableWrap');
  const guidelinesInfo = document.getElementById('guidelinesInfo');
  const projectHeader = document.getElementById('projectHeader');
  const projectStats = document.getElementById('projectStats');
  const findingsContainer = document.getElementById('findingsContainer');
  const categoryFilter = document.getElementById('categoryFilter');
  const pageFilter = document.getElementById('pageFilter');
  const filterBar = document.getElementById('filterBar');
  const summaryBtn = document.getElementById('summaryBtn');

  let allProjects = [];
  let currentProject = null;
  let currentSeverityFilter = 'all';

  // ─── Init ──────────────────────────────────────────────────
  async function init() {
    const res = await fetch('/api/projects');
    allProjects = await res.json();
    renderSidebar();
    loadSummary();
  }

  // ─── Content Files ─────────────────────────────────────────
  async function loadContentFiles() {
    const res = await fetch('/api/content-files');
    const files = await res.json();
    const section = document.getElementById('contentFilesSection');

    section.innerHTML = `
      <div class="content-files-panel">
        <h3><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-right:6px"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>Recorded Content Files</h3>
        <p class="cf-subtitle">${files.length} course content files captured for review</p>
        <div class="cf-grid">
          ${files.map(f => `
            <div class="cf-card" data-num="${f.num}">
              <div class="cf-card-header">
                <span class="cf-num">${f.num}</span>
                <span class="cf-name">${escHtml(f.name)}</span>
              </div>
              <div class="cf-meta">
                <span>${f.pages} pages</span>
                <span>${(f.size / 1024).toFixed(1)} KB</span>
                ${f.captured ? `<span>${new Date(f.captured).toLocaleDateString()}</span>` : ''}
              </div>
              ${f.num <= 12 ? `<span class="cf-status cf-ok">✓ Reviewed</span>` : `<span class="cf-status cf-skip">⚠ Skipped</span>`}
            </div>
          `).join('')}
        </div>
      </div>
    `;

    section.querySelectorAll('.cf-card').forEach(card => {
      card.addEventListener('click', () => {
        const num = parseInt(card.dataset.num);
        if (num <= 12) loadProject(num);
      });
    });
  }

  // ─── Sidebar ───────────────────────────────────────────────
  function renderSidebar() {
    projectListEl.innerHTML = allProjects.map(p =>
      `<li data-num="${p.num}"><span>Project ${p.num}</span><span class="badge">${p.num}</span></li>`
    ).join('');

    projectListEl.querySelectorAll('li').forEach(li => {
      li.addEventListener('click', () => loadProject(parseInt(li.dataset.num)));
    });
  }

  function setActiveSidebar(num) {
    projectListEl.querySelectorAll('li').forEach(li => {
      li.classList.toggle('active', parseInt(li.dataset.num) === num);
    });
  }

  // ─── Summary View ──────────────────────────────────────────
  async function loadSummary() {
    showView('summary');
    projectListEl.querySelectorAll('li').forEach(li => li.classList.remove('active'));

    // Load content files listing
    loadContentFiles();

    // Load all project data to build summary
    const projectData = await Promise.all(
      allProjects.map(p => fetch(`/api/review/${p.num}`).then(r => r.json()))
    );

    const totals = { high: 0, medium: 0, low: 0, total: 0, projects: projectData.length };
    projectData.forEach(p => {
      totals.high += p.severity.high || 0;
      totals.medium += p.severity.medium || 0;
      totals.low += p.severity.low || 0;
      totals.total += p.totalIssues || 0;
    });

    // Stats cards
    statsGrid.innerHTML = `
      <div class="stat-card total"><div class="stat-label">Total Issues</div><div class="stat-value">${totals.total}</div></div>
      <div class="stat-card high"><div class="stat-label">High Severity</div><div class="stat-value">${totals.high}</div></div>
      <div class="stat-card medium"><div class="stat-label">Medium Severity</div><div class="stat-value">${totals.medium}</div></div>
      <div class="stat-card low"><div class="stat-label">Low Severity</div><div class="stat-value">${totals.low}</div></div>
      <div class="stat-card"><div class="stat-label">Projects Reviewed</div><div class="stat-value">${totals.projects}</div></div>
    `;

    // Summary table
    summaryTableWrap.innerHTML = `
      <table class="summary-table">
        <thead>
          <tr>
            <th>Project</th>
            <th>Pages</th>
            <th><span class="severity-dot high"></span>High</th>
            <th><span class="severity-dot medium"></span>Medium</th>
            <th><span class="severity-dot low"></span>Low</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          ${projectData.map((p, i) => `
            <tr>
              <td class="clickable" data-num="${allProjects[i].num}">${p.name || 'Project ' + allProjects[i].num}</td>
              <td>${p.pages}</td>
              <td>${p.severity.high || 0}</td>
              <td>${p.severity.medium || 0}</td>
              <td>${p.severity.low || 0}</td>
              <td><strong>${p.totalIssues}</strong></td>
            </tr>
          `).join('')}
          <tr style="background:#f8fafc;font-weight:700;">
            <td>TOTAL</td>
            <td>—</td>
            <td>${totals.high}</td>
            <td>${totals.medium}</td>
            <td>${totals.low}</td>
            <td>${totals.total}</td>
          </tr>
        </tbody>
      </table>
    `;

    summaryTableWrap.querySelectorAll('.clickable').forEach(td => {
      td.addEventListener('click', () => loadProject(parseInt(td.dataset.num)));
    });

    // Guidelines checked
    const guidelines = [
      'Limit passive voice / S-V-O agreement',
      'No jargon, humor, idioms, colloquial',
      'No all-caps emphasis',
      'Sentence case for titles/headings',
      'Capitalize list items',
      'List parallelism',
      'No sentence start with numeral',
      'Spell out ordinal numbers',
      'Spell out numbers under 10',
      'Spelling accuracy',
    ];

    guidelinesInfo.innerHTML = `
      <h3>Guidelines Checked</h3>
      <ul class="guidelines-list">
        ${guidelines.map(g => `<li><span class="check-icon">✓</span> ${g}</li>`).join('')}
      </ul>
    `;
  }

  // ─── Project View ──────────────────────────────────────────
  async function loadProject(num) {
    setActiveSidebar(num);
    showView('project');

    const res = await fetch(`/api/review/${num}`);
    currentProject = await res.json();

    // Header
    projectHeader.innerHTML = `
      <h1>${currentProject.name || 'Project ' + num}</h1>
      <p class="view-subtitle">
        ${currentProject.pages} pages reviewed · ${currentProject.totalIssues} issues found
        ${currentProject.date ? ' · Reviewed: ' + currentProject.date : ''}
      </p>
    `;

    // Stats
    projectStats.innerHTML = `
      <div class="mini-stat"><div class="ms-val" style="color:var(--danger)">${currentProject.severity.high || 0}</div><div class="ms-label">High</div></div>
      <div class="mini-stat"><div class="ms-val" style="color:var(--warning)">${currentProject.severity.medium || 0}</div><div class="ms-label">Medium</div></div>
      <div class="mini-stat"><div class="ms-val" style="color:var(--accent)">${currentProject.severity.low || 0}</div><div class="ms-label">Low</div></div>
      <div class="mini-stat"><div class="ms-val">${currentProject.totalIssues}</div><div class="ms-label">Total</div></div>
      <div class="mini-stat"><div class="ms-val">${currentProject.pages}</div><div class="ms-label">Pages</div></div>
    `;

    // Populate filters
    populateFilters();
    currentSeverityFilter = 'all';
    filterBar.querySelectorAll('.filter-chip').forEach(c => c.classList.toggle('active', c.dataset.severity === 'all'));

    renderFindings();
  }

  function populateFilters() {
    // Categories
    const cats = [...new Set(currentProject.findings.map(f => getCategoryFromWhat(f.what)))].sort();
    categoryFilter.innerHTML = '<option value="all">All Categories</option>' +
      cats.map(c => `<option value="${c}">${c}</option>`).join('');

    // Pages
    const pages = [...new Set(currentProject.findings.map(f => f.page))].sort((a, b) => a - b);
    pageFilter.innerHTML = '<option value="all">All Pages</option>' +
      pages.map(p => `<option value="${p}">Page ${p}</option>`).join('');
  }

  function getCategoryFromWhat(what) {
    if (what.includes('Passive voice')) return 'Passive Voice';
    if (what.includes('Filler word') || what.includes('Vague term') || what.includes('Jargon') || what.includes('jargon')) return 'Jargon & Style';
    if (what.includes('all-caps') || what.includes('ALL CAPS')) return 'Capitalization';
    if (what.includes('title case') || what.includes('Heading') || what.includes('sentence case')) return 'Capitalization';
    if (what.includes('Capitalize') || what.includes('capitalize')) return 'Capitalization';
    if (what.includes('Number') || what.includes('number') || what.includes('numeral') || what.includes('Ordinal') || what.includes('ordinal')) return 'Numbers';
    if (what.includes('misspelling') || what.includes('Spelling')) return 'Spelling';
    if (what.includes('idiom') || what.includes('Idiom')) return 'Idioms';
    return 'Other';
  }

  function getFilteredFindings() {
    let findings = currentProject.findings;

    if (currentSeverityFilter !== 'all') {
      findings = findings.filter(f => f.severity === currentSeverityFilter);
    }

    const cat = categoryFilter.value;
    if (cat !== 'all') {
      findings = findings.filter(f => getCategoryFromWhat(f.what) === cat);
    }

    const page = pageFilter.value;
    if (page !== 'all') {
      findings = findings.filter(f => f.page === parseInt(page));
    }

    return findings;
  }

  function renderFindings() {
    const findings = getFilteredFindings();

    if (findings.length === 0) {
      findingsContainer.innerHTML = `
        <div class="empty-state">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
          <p>No findings match the current filters.</p>
        </div>
      `;
      return;
    }

    // Group by page
    const byPage = {};
    findings.forEach(f => {
      const key = f.page || 0;
      if (!byPage[key]) byPage[key] = { title: f.pageTitle || 'Unknown', findings: [] };
      byPage[key].findings.push(f);
    });

    // Category distribution chart
    const catCounts = {};
    findings.forEach(f => {
      const c = getCategoryFromWhat(f.what);
      catCounts[c] = (catCounts[c] || 0) + 1;
    });
    const maxCat = Math.max(...Object.values(catCounts));

    let html = `
      <div class="category-chart">
        <h3>Issue Distribution</h3>
        ${Object.entries(catCounts).sort((a, b) => b[1] - a[1]).map(([cat, count]) => `
          <div class="cat-bar-row">
            <span class="cat-bar-label">${cat}</span>
            <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${(count / maxCat) * 100}%"></div></div>
            <span class="cat-bar-count">${count}</span>
          </div>
        `).join('')}
      </div>
    `;

    // Page sections
    const pageKeys = Object.keys(byPage).map(Number).sort((a, b) => a - b);
    for (const pageNum of pageKeys) {
      const section = byPage[pageNum];
      html += `
        <div class="page-section">
          <div class="page-section-header">
            <span class="page-badge">Page ${pageNum}</span>
            <h3>${escHtml(section.title)}</h3>
            <span style="margin-left:auto;font-size:0.8rem;color:var(--muted)">${section.findings.length} issue${section.findings.length > 1 ? 's' : ''}</span>
          </div>
          ${section.findings.map(f => renderFindingCard(f)).join('')}
        </div>
      `;
    }

    findingsContainer.innerHTML = html;

    // Expand/collapse handlers
    findingsContainer.querySelectorAll('.card-top').forEach(top => {
      top.addEventListener('click', () => {
        top.closest('.finding-card').classList.toggle('expanded');
      });
    });
  }

  function renderFindingCard(f) {
    return `
      <div class="finding-card">
        <div class="card-top">
          <span class="severity-badge ${f.severity}">${f.severity}</span>
          <div class="card-summary">
            <div class="finding-what">${escHtml(f.what)}</div>
            <div class="finding-where">${escHtml(f.where)}</div>
          </div>
          <svg class="expand-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
        </div>
        <div class="card-details">
          <div class="detail-row">
            <span class="detail-label">Original Text</span>
            <div class="detail-value"><div class="original-text">${escHtml(f.original)}</div></div>
          </div>
          <div class="detail-row">
            <span class="detail-label">Correction</span>
            <div class="detail-value">${escHtml(f.correction)}</div>
          </div>
          ${f.proposed ? `
          <div class="detail-row">
            <span class="detail-label">Proposed Fix</span>
            <div class="detail-value"><div class="proposed-text">${escHtml(f.proposed)}</div></div>
          </div>` : ''}
          <div class="detail-row">
            <span class="detail-label">Reference</span>
            <div class="detail-value">
              <div class="rule-ref">
                <span class="rule-name">${escHtml(f.rule)}</span><br>
                <span style="color:var(--muted);font-size:0.78rem">${escHtml(f.section)} — ${escHtml(f.source)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ─── Helpers ───────────────────────────────────────────────
  function showView(name) {
    summaryView.classList.toggle('active', name === 'summary');
    projectView.classList.toggle('active', name === 'project');
  }

  function escHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ─── Events ────────────────────────────────────────────────
  summaryBtn.addEventListener('click', loadSummary);

  filterBar.querySelectorAll('.filter-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      currentSeverityFilter = chip.dataset.severity;
      filterBar.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      renderFindings();
    });
  });

  categoryFilter.addEventListener('change', renderFindings);
  pageFilter.addEventListener('change', renderFindings);

  // ─── Start ─────────────────────────────────────────────────
  init();
})();
