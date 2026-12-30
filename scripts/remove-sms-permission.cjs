// Leaves the SMS permission out of the Android app, unless AUTO_SMS=1 is set.
//
// In India and some other countries, Google Play Protect refuses to install
// apps from a file or browser when it sees them as a fraud risk, and an app
// that sends texts looks like one. Without the permission, SOS opens the
// phone's messages app with the text ready, and crash detection is off,
// because it can't tell anyone by itself. A Google Play release can turn
// both back on with AUTO_SMS=1.
//
// Runs as part of `npm run android:add` (see package.json).

const fs = require('fs');
const path = require('path');

if (process.env.AUTO_SMS === '1') {
  console.log('[remove-sms-permission] AUTO_SMS=1, keeping the SMS permission.');
  process.exit(0);
}

const manifestPath = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
let xml = fs.readFileSync(manifestPath, 'utf8');
if (!xml.includes('xmlns:tools=')) {
  xml = xml.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
}
// The full-screen alarm is only for a detected crash.
const removed = ['SEND_SMS', 'USE_FULL_SCREEN_INTENT']
  .map((name) => `    <uses-permission android:name="android.permission.${name}" tools:node="remove" />\n`).join('');
xml = xml.replace('</manifest>', `${removed}</manifest>`);
if (!xml.includes('tools:node="remove"') || !xml.includes('xmlns:tools=')) throw new Error('[remove-sms-permission] Could not edit AndroidManifest.xml');
fs.writeFileSync(manifestPath, xml);
console.log('[remove-sms-permission] SMS permission left out.');
