import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const vendorDir = path.join(root, 'public', 'vendor');
fs.mkdirSync(vendorDir, { recursive: true });

const files = [
  ['node_modules/sweetalert2/dist/sweetalert2.all.min.js', 'sweetalert2.all.min.js'],
  ['node_modules/chart.js/dist/chart.umd.js', 'chart.umd.js']
];
for (const [src, dest] of files) {
  const from = path.join(root, src);
  if (!fs.existsSync(from)) {
    console.error(`[vendor] missing ${src} — run npm install first`);
    process.exit(1);
  }
  fs.copyFileSync(from, path.join(vendorDir, dest));
  console.log(`[vendor] copied ${dest}`);
}
