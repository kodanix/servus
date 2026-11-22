// Run from the repository root after npm ci. Inventory is source-reviewable.
import fs from 'node:fs';
import path from 'node:path';

const lock = JSON.parse(fs.readFileSync('frontend/package-lock.json', 'utf8'));
const inventory = Object.entries(lock.packages)
  .filter(([name]) => name.startsWith('node_modules/'))
  .map(([name, value]) => ({
    name: name.replace(/^node_modules\//, ''), version: value.version,
    license: value.license || 'See package notices', development: !!value.dev,
  })).sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync('docs/frontend-dependencies.json', JSON.stringify(inventory, null, 2) + '\n');
const notices = ['THIRD-PARTY NOTICES\nBundled runtime libraries and font. Each retains its license.\n'];
for (const { name } of inventory.filter(item => !item.development)) {
  const directory = path.join('frontend/node_modules', name);
  const filename = fs.readdirSync(directory).find(file => /^licen[sc]e(\.txt|\.md)?$/i.test(file));
  if (!filename) throw new Error(`Missing license notice for ${name}`);
  notices.push(`\n--- ${name} ---\n\n${fs.readFileSync(path.join(directory, filename), 'utf8')}`);
}
fs.writeFileSync('frontend/public/third-party-notices.txt', notices.join('\n'));
console.log(`Recorded ${inventory.length} dependencies and bundled runtime notices.`);
