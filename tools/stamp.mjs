// Gives every script and stylesheet an address that changes with its content, so browsers never run an old copy.
// npm run stamp writes the versions into index.html, --check only reports whether they are current.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const page = new URL('index.html', root);

/**
 * Adds the content version to a file address.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} file Path from the project root.
 * @returns {string} For example js/car.js?v=1a2b3c4d.
 */
function versioned(file) {
  return `${file}?v=${createHash('sha256').update(readFileSync(new URL(file, root))).digest('hex').slice(0, 8)}`;
}

const scripts = [...readdirSync(new URL('js/', root)).filter((f) => f.endsWith('.js')).sort().map((f) => `js/${f}`), 'vendor/three.min.js'];
const imports = Object.fromEntries(scripts.map((f) => [`./${f}`, `./${versioned(f)}`]));
const before = readFileSync(page, 'utf8');
const after = before
  .replace(/href="style\.css[^"]*"/, `href="${versioned('style.css')}"`)
  .replace(/(<script type="importmap">)[\s\S]*?(<\/script>)/, `$1\n${JSON.stringify({ imports }, null, 2)}\n$2`)
  .replace(/src="js\/app\.js[^"]*"/, `src="${versioned('js/app.js')}"`);

if (!process.argv.includes('--check')) writeFileSync(page, after);
else if (before !== after) {
  console.error('index.html points to old file versions. Run: npm run stamp');
  process.exit(1);
}
