// Keeps the app's saved data on the phone. By default Android copies it to
// the owner's Google Drive backup and to any new phone, and that includes the
// sign-in session. Runs as part of `npm run android:add` (see package.json).

const fs = require('fs');
const path = require('path');

const main = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
const manifestPath = path.join(main, 'AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error(`[harden-manifest] AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

// Android 12 and later ignore allowBackup for phone-to-phone transfers and
// read these rules instead.
const domains = ['root', 'file', 'database', 'sharedpref', 'external'];
const excludes = domains.map((d) => `        <exclude domain="${d}" path="." />`).join('\n');
fs.mkdirSync(path.join(main, 'res', 'xml'), { recursive: true });
fs.writeFileSync(path.join(main, 'res', 'xml', 'data_extraction_rules.xml'), `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
${excludes}
    </cloud-backup>
    <device-transfer>
${excludes}
    </device-transfer>
</data-extraction-rules>
`);

const wanted = {
  'android:allowBackup': 'false',
  'android:fullBackupContent': 'false',
  'android:dataExtractionRules': '@xml/data_extraction_rules',
  'android:usesCleartextTraffic': 'false',
};

let xml = fs.readFileSync(manifestPath, 'utf8');
if (!/<application\b/.test(xml)) {
  console.error('[harden-manifest] Could not find <application> in AndroidManifest.xml');
  process.exit(1);
}
xml = xml.replace(/<application\b[^>]*>/, (tag) => {
  let out = tag;
  for (const name of Object.keys(wanted)) out = out.replace(new RegExp(`\\s+${name}="[^"]*"`), '');
  const attrs = Object.entries(wanted).map(([name, value]) => ` ${name}="${value}"`).join('');
  return out.replace('<application', `<application${attrs}`);
});
fs.writeFileSync(manifestPath, xml);
console.log('[harden-manifest] Turned off backups and unencrypted traffic');
