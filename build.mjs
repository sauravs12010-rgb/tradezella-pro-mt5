import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DIST_DIR = path.join(__dirname, 'dist');
const CSS_FILES = [
  'src/styles/tokens.css',
  'src/styles/global.css',
  'src/styles/components.css',
  'src/styles/layout.css',
];

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

function resolveBunBinary() {
  try {
    const resolved = execFileSync('which', ['bun'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (resolved) return resolved;
  } catch {
    // Not on PATH
  }
  const home = process.env.HOME;
  if (home) {
    const candidate = path.join(home, '.bun', 'bin', 'bun');
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

async function copyDirIfExists(srcDir, destDir) {
  if (!existsSync(srcDir)) return;
  await fs.mkdir(destDir, { recursive: true });
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirIfExists(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function build() {
  const started = Date.now();
  const bunBin = resolveBunBinary();
  if (!bunBin) {
    console.error(
      '[build] Error: `bun` binary not found in PATH or ~/.bun/bin/bun.\n' +
        '        Install Bun (https://bun.sh) and retry `npm run build`.'
    );
    process.exit(1);
  }

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  // 1. Bundle & minify TypeScript entrypoint using bun build (zero external deps)
  const entryPath = path.join(__dirname, 'src', 'main.ts');
  const outJsPath = path.join(DIST_DIR, 'app.js');
  execFileSync(
    bunBin,
    [
      'build',
      entryPath,
      `--outfile=${outJsPath}`,
      '--target=browser',
      '--format=esm',
      '--minify',
      '--sourcemap=none',
    ],
    { cwd: __dirname, stdio: 'inherit' }
  );

  // 2. Concatenate design system CSS files in exact cascade order
  const cssParts = [];
  for (const rel of CSS_FILES) {
    const abs = path.join(__dirname, rel);
    const content = await fs.readFile(abs, 'utf8');
    cssParts.push(`/* === ${rel} === */\n${content}`);
  }
  const outCssPath = path.join(DIST_DIR, 'styles.css');
  await fs.writeFile(outCssPath, cssParts.join('\n\n'), 'utf8');

  // 3. Copy & normalize index.html into dist/index.html with cache-busting build version
  const buildId = Date.now().toString(36);
  let html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');
  if (!html.includes('href="/styles.css"')) {
    html = html.replace('</head>', `    <link rel="stylesheet" href="/styles.css?v=${buildId}" />\n  </head>`);
  } else {
    html = html.replace('href="/styles.css"', `href="/styles.css?v=${buildId}"`);
  }
  html = html.replace(
    /<script\s+type="module"\s+src="\/src\/main\.tsx?"\s*><\/script>/i,
    `<script type="module" src="/app.js?v=${buildId}"></script>`
  );
  if (!html.includes('src="/app.js')) {
    html = html.replace('</body>', `    <script type="module" src="/app.js?v=${buildId}"></script>\n  </body>`);
  } else {
    html = html.replace('src="/app.js"', `src="/app.js?v=${buildId}"`);
  }
  const outHtmlPath = path.join(DIST_DIR, 'index.html');
  await fs.writeFile(outHtmlPath, html, 'utf8');

  // 4. Copy public/ assets if present
  await copyDirIfExists(path.join(__dirname, 'public'), DIST_DIR);

  const [jsStat, cssStat, htmlStat] = await Promise.all([
    fs.stat(outJsPath),
    fs.stat(outCssPath),
    fs.stat(outHtmlPath),
  ]);

  console.log(
    `[build] TradeZella built cleanly in ${Date.now() - started}ms:\n` +
      `  dist/app.js      ${formatBytes(jsStat.size)}\n` +
      `  dist/styles.css  ${formatBytes(cssStat.size)}\n` +
      `  dist/index.html  ${formatBytes(htmlStat.size)}`
  );
}

build().catch((err) => {
  console.error('[build] Build failed:', err);
  process.exit(1);
});
