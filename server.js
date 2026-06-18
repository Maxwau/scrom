const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const PORT = 4400;
const REVIEW_DIR = path.join(__dirname, '..', 'scorm-reviewer', 'review-results');
const CONTENT_DIR = path.join(__dirname, '..', 'scorm-reviewer', 'captured-content');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const WORK_DIR = path.join(__dirname, 'work');
const OUTPUT_DIR = path.join(__dirname, 'output');

// Ensure working directories exist
[UPLOAD_DIR, WORK_DIR, OUTPUT_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.zip': 'application/zip',
};

// Text file extensions to process during replacement
const TEXT_EXTENSIONS = new Set([
  'html','htm','xml','xhtml','js','mjs','cjs','css','txt','json','sco','svg',
  'vtt','xsd','dtd','manifest','opf','ncx','map','md','csv','ts','jsx','tsx'
]);

function servStatic(res, filePath) {
  const ext = path.extname(filePath);
  const mime = MIME[ext] || 'application/octet-stream';
  try {
    const data = fs.readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

// ── Parse a GL_Review_Project_N.txt into structured JSON ──────────────────────
function parseReviewFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split('\n');

  const project = { name: '', source: '', date: '', pages: 0, totalIssues: 0, severity: {}, categories: {}, pageOverview: [], findings: [] };

  // Header
  for (const line of lines) {
    const l = line.trim();
    if (l.startsWith('Project:')) project.name = l.replace('Project:', '').trim();
    if (l.startsWith('Source:')) project.source = l.replace('Source:', '').trim();
    if (l.startsWith('Review Date:')) project.date = l.replace('Review Date:', '').trim();
    if (l.startsWith('Pages Reviewed:')) project.pages = parseInt(l.replace('Pages Reviewed:', '').trim()) || 0;
    if (l.startsWith('Total Issues:')) project.totalIssues = parseInt(l.replace('Total Issues:', '').trim()) || 0;
    if (l.match(/\[!!\] HIGH/)) project.severity.high = parseInt(l.match(/:\s*(\d+)/)?.[1]) || 0;
    if (l.match(/\[! \] MEDIUM/)) project.severity.medium = parseInt(l.match(/:\s*(\d+)/)?.[1]) || 0;
    if (l.match(/\[  \] LOW/)) project.severity.low = parseInt(l.match(/:\s*(\d+)/)?.[1]) || 0;
  }

  // Categories
  let inCategories = false;
  for (const line of lines) {
    if (line.includes('ISSUES BY CATEGORY')) { inCategories = true; continue; }
    if (inCategories && line.trim() === '') break;
    if (inCategories) {
      const m = line.match(/^\s+(.+?)\s{2,}(\d+)\s*$/);
      if (m) project.categories[m[1].trim()] = parseInt(m[2]);
    }
  }

  // Page overview table
  let inPageTable = false;
  for (const line of lines) {
    if (line.includes('Page | Title')) { inPageTable = true; continue; }
    if (inPageTable && (line.trim() === '' || line.includes('═'))) break;
    if (inPageTable && !line.includes('─')) {
      const m = line.match(/\s+(\d+)\s+\|\s+(.+?)\s+\|\s+(\d+)\s+\|\s+(\d+)\s+\|\s+(\d+)\s+\|\s+(\d+)/);
      if (m) {
        project.pageOverview.push({
          page: parseInt(m[1]), title: m[2].trim(),
          high: parseInt(m[3]), medium: parseInt(m[4]), low: parseInt(m[5]), total: parseInt(m[6])
        });
      }
    }
  }

  // Findings
  let currentFinding = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const findingStart = line.match(/\+-- Finding #(\d+) \[(\w+)\]/);
    if (findingStart) {
      if (currentFinding) project.findings.push(currentFinding);
      currentFinding = { id: parseInt(findingStart[1]), severity: findingStart[2], what: '', where: '', original: '', correction: '', proposed: '', rule: '', section: '', source: '', guidelineText: '', page: 0, pageTitle: '' };
      continue;
    }
    if (currentFinding && line.includes('| WHAT IS WRONG:')) {
      currentFinding.what = line.replace(/.*\| WHAT IS WRONG:\s*/, '').trim();
    }
    if (currentFinding && line.includes('| WHERE (Location):')) {
      const loc = line.replace(/.*\| WHERE \(Location\):\s*/, '').trim();
      currentFinding.where = loc;
      const pm = loc.match(/Page (\d+) "(.+?)"/);
      if (pm) { currentFinding.page = parseInt(pm[1]); currentFinding.pageTitle = pm[2]; }
    }
    if (currentFinding && line.includes('| ORIGINAL TEXT:')) {
      currentFinding.original = line.replace(/.*\| ORIGINAL TEXT:\s*/, '').trim();
    }
    if (currentFinding && line.includes('| CORRECTION REQUIRED:')) {
      currentFinding.correction = line.replace(/.*\| CORRECTION REQUIRED:\s*/, '').trim();
    }
    if (currentFinding && line.includes('| PROPOSED CORRECTION:')) {
      currentFinding.proposed = line.replace(/.*\| PROPOSED CORRECTION:\s*/, '').trim();
    }
    if (currentFinding && line.includes('| REFERENCE RULE:')) {
      currentFinding.rule = line.replace(/.*\| REFERENCE RULE:\s*/, '').trim();
    }
    if (currentFinding && line.includes('| GUIDELINE SECTION:')) {
      currentFinding.section = line.replace(/.*\| GUIDELINE SECTION:\s*/, '').trim();
    }
    if (currentFinding && line.includes('| SOURCE DOCUMENT:')) {
      currentFinding.source = line.replace(/.*\| SOURCE DOCUMENT:\s*/, '').trim();
    }
    if (currentFinding && line.includes('| GUIDELINE TEXT:')) {
      currentFinding.guidelineText = line.replace(/.*\| GUIDELINE TEXT:\s*/, '').trim();
    }
  }
  if (currentFinding) project.findings.push(currentFinding);

  return project;
}

function parseSummaryFile() {
  const filePath = path.join(REVIEW_DIR, 'GL_REVIEW_SUMMARY.txt');
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw;
}

function getProjectList() {
  const files = fs.readdirSync(REVIEW_DIR).filter(f => f.match(/^GL_Review_Project_\d+\.txt$/));
  return files.map(f => {
    const num = parseInt(f.match(/Project_(\d+)/)[1]);
    return { file: f, num };
  }).sort((a, b) => a.num - b.num);
}

// ── Content files for reviewer ───────────────────────────────────────────────
function getContentFiles() {
  if (!fs.existsSync(CONTENT_DIR)) return [];
  const files = fs.readdirSync(CONTENT_DIR).filter(f => f.match(/^Project_\d+\.txt$/));
  return files.map(f => {
    const num = parseInt(f.match(/Project_(\d+)/)[1]);
    const raw = fs.readFileSync(path.join(CONTENT_DIR, f), 'utf8');
    const lines = raw.split('\n');
    const projectLine = lines.find(l => l.startsWith('Project:')) || '';
    const urlLine = lines.find(l => l.startsWith('URL:')) || '';
    const dateLine = lines.find(l => l.startsWith('Captured:')) || '';
    const pagesMatch = raw.match(/Total Pages:\s*(\d+)/);
    const charCount = raw.length;
    return {
      file: f,
      num,
      name: projectLine.replace('Project:', '').trim() || `Project ${num}`,
      url: urlLine.replace('URL:', '').trim(),
      captured: dateLine.replace('Captured:', '').trim(),
      pages: pagesMatch ? parseInt(pagesMatch[1]) : 0,
      size: charCount,
    };
  }).sort((a, b) => a.num - b.num);
}

// ── Replacer helpers ─────────────────────────────────────────────────────────
function rmDir(dirPath) {
  if (fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
}

function isTextFileByExt(fileName) {
  const ext = path.extname(fileName).replace('.', '').toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

function getAllFiles(dirPath, baseDir) {
  let results = [];
  const items = fs.readdirSync(dirPath);
  for (const item of items) {
    const full = path.join(dirPath, item);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results = results.concat(getAllFiles(full, baseDir));
    } else {
      results.push({ full, relative: path.relative(baseDir, full) });
    }
  }
  return results;
}

// ── Asset-safe replacement ───────────────────────────────────────────────────
// Replaces searchTerm in text but NOT inside asset references (src, href, url(),
// data-, action, poster, srcset attributes, or import/require paths).
// This prevents breaking links to images, scripts, stylesheets, media, etc.
const ASSET_ATTR_RE = /(?:src|href|action|poster|srcset|data-[\w-]+)\s*=\s*(?:"[^"]*"|'[^']*')|url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|(?:import|require)\s*\(\s*(?:"[^"]*"|'[^']*')\s*\)/gi;

function safeReplace(content, searchRegex, replaceTerm) {
  // 1. Find all asset reference spans to protect
  const protected = [];
  let m;
  const attrRe = new RegExp(ASSET_ATTR_RE.source, ASSET_ATTR_RE.flags);
  while ((m = attrRe.exec(content)) !== null) {
    protected.push({ start: m.index, end: m.index + m[0].length });
  }

  // 2. Replace only matches that are NOT inside protected spans
  let count = 0;
  const result = content.replace(searchRegex, (match, ...args) => {
    const offset = args[args.length - 2]; // offset is second-to-last arg
    const inProtected = protected.some(p => offset >= p.start && offset < p.end);
    if (inProtected) return match; // leave as-is
    count++;
    return replaceTerm;
  });

  return { result, count };
}

function safeCount(content, searchRegex) {
  const protected = [];
  let m;
  const attrRe = new RegExp(ASSET_ATTR_RE.source, ASSET_ATTR_RE.flags);
  while ((m = attrRe.exec(content)) !== null) {
    protected.push({ start: m.index, end: m.index + m[0].length });
  }

  let count = 0;
  let match;
  const re = new RegExp(searchRegex.source, searchRegex.flags);
  while ((match = re.exec(content)) !== null) {
    const inProtected = protected.some(p => match.index >= p.start && match.index < p.end);
    if (!inProtected) count++;
  }
  return count;
}

function performReplace(workDir, searchTerm, replaceTerm, caseSensitive, wholeWord) {
  const files = getAllFiles(workDir, workDir);
  const report = { totalFiles: files.length, scannedFiles: 0, modifiedFiles: 0, totalReplacements: 0, skippedBinary: 0, skippedAssetRefs: 0, details: [] };

  const flags = caseSensitive ? 'g' : 'gi';
  const escaped = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
  const regex = new RegExp(pattern, flags);

  for (const file of files) {
    if (!isTextFileByExt(file.relative)) {
      report.skippedBinary++;
      report.details.push({ file: file.relative, status: 'skipped', reason: 'binary/unsupported extension', replacements: 0 });
      continue;
    }

    try {
      const content = fs.readFileSync(file.full, 'utf8');
      report.scannedFiles++;

      // Count all raw matches vs safe (non-asset) matches
      const rawMatches = content.match(regex);
      const rawCount = rawMatches ? rawMatches.length : 0;

      if (rawCount > 0) {
        const { result: newContent, count } = safeReplace(content, new RegExp(pattern, flags), replaceTerm);
        const assetSkipped = rawCount - count;
        if (assetSkipped > 0) report.skippedAssetRefs += assetSkipped;

        if (count > 0) {
          fs.writeFileSync(file.full, newContent, 'utf8');
          report.modifiedFiles++;
          report.totalReplacements += count;
          report.details.push({ file: file.relative, status: 'modified', replacements: count, assetSkipped });
        } else {
          report.details.push({ file: file.relative, status: 'no-match', replacements: 0, note: `${assetSkipped} match(es) inside asset references (preserved)` });
        }
      } else {
        report.details.push({ file: file.relative, status: 'no-match', replacements: 0 });
      }
    } catch (e) {
      report.skippedBinary++;
      report.details.push({ file: file.relative, status: 'error', reason: e.message, replacements: 0 });
    }
  }

  return report;
}

function previewReplace(workDir, searchTerm, caseSensitive, wholeWord) {
  const files = getAllFiles(workDir, workDir);
  const results = { totalFiles: files.length, matchingFiles: 0, totalMatches: 0, skippedAssetRefs: 0, details: [] };

  const flags = caseSensitive ? 'g' : 'gi';
  const escaped = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
  const regex = new RegExp(pattern, flags);

  for (const file of files) {
    if (!isTextFileByExt(file.relative)) continue;
    try {
      const content = fs.readFileSync(file.full, 'utf8');
      const rawMatches = content.match(regex);
      if (rawMatches && rawMatches.length > 0) {
        // Count only safe (non-asset-reference) matches
        const safeMatchCount = safeCount(content, new RegExp(pattern, flags));
        const assetSkipped = rawMatches.length - safeMatchCount;
        if (assetSkipped > 0) results.skippedAssetRefs += assetSkipped;

        if (safeMatchCount > 0) {
          results.matchingFiles++;
          results.totalMatches += safeMatchCount;
          // Get context snippets from non-asset lines (first 5)
          const contextRegex = new RegExp(pattern, flags.replace('g', ''));
          const lines = content.split('\n');
          const snippets = [];
          for (let i = 0; i < lines.length && snippets.length < 5; i++) {
            if (contextRegex.test(lines[i])) {
              // Skip lines that are purely asset references
              if (/^\s*<(?:link|script|img|source|video|audio)\b/i.test(lines[i]) && !/>[^<]+</i.test(lines[i])) continue;
              snippets.push({ line: i + 1, text: lines[i].substring(0, 200) });
            }
          }
          results.details.push({ file: file.relative, count: safeMatchCount, assetSkipped, snippets });
        }
      }
    } catch { /* skip binary */ }
  }

  return results;
}

// ── Parse multipart form data (simple implementation) ────────────────────────
function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const contentType = req.headers['content-type'] || '';
      const boundaryMatch = contentType.match(/boundary=(.+)/);
      if (!boundaryMatch) { reject(new Error('No boundary')); return; }

      const boundary = boundaryMatch[1];
      const parts = {};
      const raw = buffer.toString('binary');
      const segments = raw.split('--' + boundary);

      for (const seg of segments) {
        if (seg === '--\r\n' || seg === '--' || seg.trim() === '') continue;
        const headerEnd = seg.indexOf('\r\n\r\n');
        if (headerEnd === -1) continue;
        const header = seg.substring(0, headerEnd);
        const body = seg.substring(headerEnd + 4, seg.endsWith('\r\n') ? seg.length - 2 : seg.length);

        const nameMatch = header.match(/name="([^"]+)"/);
        const filenameMatch = header.match(/filename="([^"]+)"/);

        if (nameMatch) {
          if (filenameMatch) {
            parts[nameMatch[1]] = { filename: filenameMatch[1], data: Buffer.from(body, 'binary') };
          } else {
            parts[nameMatch[1]] = body.trim();
          }
        }
      }
      resolve(parts);
    });
    req.on('error', reject);
  });
}

// ── JSON body parser ─────────────────────────────────────────────────────────
function parseJSON(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  // ── Reviewer API ───────────────────────────────────────────────────────────
  if (url.pathname === '/api/projects') {
    const projects = getProjectList();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(projects));
    return;
  }

  if (url.pathname === '/api/content-files') {
    const files = getContentFiles();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(files));
    return;
  }

  if (url.pathname.startsWith('/api/review/')) {
    const num = url.pathname.replace('/api/review/', '');
    const filePath = path.join(REVIEW_DIR, `GL_Review_Project_${num}.txt`);
    if (!fs.existsSync(filePath)) { res.writeHead(404); res.end('Not found'); return; }
    const data = parseReviewFile(filePath);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
    return;
  }

  if (url.pathname === '/api/summary') {
    const raw = parseSummaryFile();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ text: raw }));
    return;
  }

  // ── Replacer API ───────────────────────────────────────────────────────────
  if (url.pathname === '/api/replacer/upload' && req.method === 'POST') {
    try {
      const parts = await parseMultipart(req);
      if (!parts.zipFile || !parts.zipFile.data) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'No ZIP file uploaded' }));
        return;
      }

      // Clean working dirs
      rmDir(WORK_DIR);
      fs.mkdirSync(WORK_DIR, { recursive: true });

      const zipPath = path.join(UPLOAD_DIR, parts.zipFile.filename);
      fs.writeFileSync(zipPath, parts.zipFile.data);

      // Unzip using PowerShell
      execSync(`Expand-Archive -Path "${zipPath}" -DestinationPath "${WORK_DIR}" -Force`, { shell: 'powershell.exe' });

      const files = getAllFiles(WORK_DIR, WORK_DIR);
      const textFiles = files.filter(f => isTextFileByExt(f.relative)).length;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        filename: parts.zipFile.filename,
        totalFiles: files.length,
        textFiles,
        binaryFiles: files.length - textFiles,
      }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (url.pathname === '/api/replacer/preview' && req.method === 'POST') {
    try {
      const body = await parseJSON(req);
      const { searchTerm, caseSensitive, wholeWord } = body;
      if (!searchTerm) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'No search term' })); return; }
      const results = previewReplace(WORK_DIR, searchTerm, caseSensitive || false, wholeWord || false);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(results));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (url.pathname === '/api/replacer/replace' && req.method === 'POST') {
    try {
      const body = await parseJSON(req);
      const { searchTerm, replaceTerm, caseSensitive, wholeWord } = body;
      if (!searchTerm) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'No search term' })); return; }

      const report = performReplace(WORK_DIR, searchTerm, replaceTerm || '', caseSensitive || false, wholeWord || false);

      // Re-zip the package
      rmDir(OUTPUT_DIR);
      fs.mkdirSync(OUTPUT_DIR, { recursive: true });
      const outputZip = path.join(OUTPUT_DIR, 'scorm-package-updated.zip');
      execSync(`Compress-Archive -Path "${WORK_DIR}\\*" -DestinationPath "${outputZip}" -Force`, { shell: 'powershell.exe' });

      report.outputFile = 'scorm-package-updated.zip';
      report.outputSize = fs.statSync(outputZip).size;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(report));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (url.pathname === '/api/replacer/download') {
    const outputZip = path.join(OUTPUT_DIR, 'scorm-package-updated.zip');
    if (!fs.existsSync(outputZip)) { res.writeHead(404); res.end('No processed package available'); return; }
    const data = fs.readFileSync(outputZip);
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="scorm-package-updated.zip"',
      'Content-Length': data.length
    });
    res.end(data);
    return;
  }

  if (url.pathname === '/api/replacer/report') {
    const outputZip = path.join(OUTPUT_DIR, 'scorm-package-updated.zip');
    if (!fs.existsSync(outputZip)) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'No report available. Run Replace All first.' })); return; }
    // Return the last report (stored in memory is fine for single-user)
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Use the replace endpoint to get the report.' }));
    return;
  }

  // ── Static files ───────────────────────────────────────────────────────────
  let filePath;
  if (url.pathname === '/' || url.pathname === '/index.html') {
    filePath = path.join(__dirname, 'index.html');
  } else if (url.pathname === '/replacer/' || url.pathname === '/replacer/index.html') {
    filePath = path.join(__dirname, 'replacer', 'index.html');
  } else if (url.pathname.startsWith('/replacer/')) {
    filePath = path.join(__dirname, 'replacer', url.pathname.replace('/replacer/', ''));
  } else if (url.pathname === '/reviewer/' || url.pathname === '/reviewer/index.html') {
    filePath = path.join(__dirname, 'reviewer', 'index.html');
  } else if (url.pathname.startsWith('/reviewer/')) {
    filePath = path.join(__dirname, 'reviewer', url.pathname.replace('/reviewer/', ''));
  } else {
    filePath = path.join(__dirname, url.pathname);
  }

  servStatic(res, filePath);
});

server.listen(PORT, () => {
  console.log(`\n  ┌─────────────────────────────────────────────┐`);
  console.log(`  │  SCORM Buddy running at http://localhost:${PORT}  │`);
  console.log(`  └─────────────────────────────────────────────┘\n`);
});
