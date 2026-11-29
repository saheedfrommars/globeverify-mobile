/**
 * Sync Digital Asset Links JSON to the GlobeVerify website.
 *
 * Preferred source: JSON snippet from Google Play Console
 *   Release → Setup / App integrity → App signing → Digital Asset Links
 *
 * Optional EAS upload-key fingerprint (add to fingerprints array if needed):
 *   eas credentials -p android → Keystore → view SHA256 Fingerprint
 *
 * Usage:
 *   node scripts/sync-assetlinks.mjs
 *   node scripts/sync-assetlinks.mjs "C:\path\to\assetlinks.json"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_NAME = 'com.globeverify.app';
const DEFAULT_INPUT = path.join(process.env.USERPROFILE || '', 'Downloads', 'assetlinks.json');
const WEBSITE_OUTPUT = path.resolve(
  __dirname,
  '../../frontend-globeverify/public/.well-known/assetlinks.json',
);
const MOBILE_OUTPUT = path.resolve(__dirname, '../public/.well-known/assetlinks.json');

const inputPath = path.resolve(process.argv[2] || DEFAULT_INPUT);

if (!fs.existsSync(inputPath)) {
  console.error(`Missing file: ${inputPath}`);
  console.error('Download the Digital Asset Links JSON from Google Play Console, or pass a path.');
  process.exit(1);
}

let data;
try {
  data = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
} catch (e) {
  console.error('Invalid JSON:', e.message);
  process.exit(1);
}

if (!Array.isArray(data) || data.length === 0) {
  console.error('assetlinks.json must be a non-empty JSON array');
  process.exit(1);
}

const entry = data[0];
if (entry?.target?.package_name && entry.target.package_name !== PACKAGE_NAME) {
  console.error(
    `package_name is "${entry.target.package_name}", expected "${PACKAGE_NAME}". Check app.json android.package.`,
  );
  process.exit(1);
}

entry.target.package_name = PACKAGE_NAME;

const fps = entry.target?.sha256_cert_fingerprints;
if (!Array.isArray(fps) || fps.length === 0) {
  console.error('sha256_cert_fingerprints must be a non-empty array');
  process.exit(1);
}

const cleaned = fps
  .map((f) => String(f).trim().toUpperCase())
  .filter((f) => f && !f.includes('REPLACE_'));

if (cleaned.length === 0) {
  console.error('No valid fingerprints after removing placeholders. Use Play Console App signing JSON.');
  process.exit(1);
}

entry.target.sha256_cert_fingerprints = [...new Set(cleaned)];

if (!entry.relation?.includes('delegate_permission/common.handle_all_urls')) {
  entry.relation = [
    'delegate_permission/common.handle_all_urls',
    ...(entry.relation || []),
  ];
}

const output = JSON.stringify([entry], null, 2) + '\n';

for (const out of [WEBSITE_OUTPUT, MOBILE_OUTPUT]) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, output, 'utf8');
  console.log(`Wrote ${out}`);
}

console.log(`Fingerprints (${entry.target.sha256_cert_fingerprints.length}):`);
for (const fp of entry.target.sha256_cert_fingerprints) {
  console.log(`  ${fp}`);
}
console.log('\nNext: deploy frontend-globeverify, then Play Console → Create website association.');
