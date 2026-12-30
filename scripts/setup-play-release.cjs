// Turns the generated Android project into the Google Play version. Run after
// `AUTO_SMS=1 npm run android:add`, with VERSION_CODE and VERSION_NAME set.
//
// - Google Play needs new apps to target Android 16 (API 36).
//   ScreenEdgesPlugin makes room for the clock and buttons there.
// - Every upload needs a higher VERSION_CODE than the one before.
// - Leaves out the full-screen alarm permission. Play gives it only to alarm
//   and calling apps. A crash still sounds the alarm and shows a notification
//   with "I'm OK, cancel".
//
// The result is not signed. The signing key must never be in this repository.

const fs = require('fs');
const path = require('path');

const android = path.join(__dirname, '..', 'android');
const { VERSION_CODE, VERSION_NAME } = process.env;
if (!/^[1-9]\d*$/.test(VERSION_CODE || '')) throw new Error('[setup-play-release] Set VERSION_CODE to a whole number.');
if (!/^\d+(\.\d+)*$/.test(VERSION_NAME || '')) throw new Error('[setup-play-release] Set VERSION_NAME, for example 1.0.0.');

function edit(file, ...changes) {
  let text = fs.readFileSync(file, 'utf8');
  for (const [pattern, replacement] of changes) {
    if (!pattern.test(text)) throw new Error(`[setup-play-release] ${pattern} not found in ${file}`);
    text = text.replace(pattern, replacement);
  }
  fs.writeFileSync(file, text);
}

edit(path.join(android, 'variables.gradle'),
  [/targetSdkVersion = \d+/, 'targetSdkVersion = 36'],
  [/compileSdkVersion = \d+/, 'compileSdkVersion = 36']);
edit(path.join(android, 'app', 'build.gradle'),
  [/versionCode \d+/, `versionCode ${VERSION_CODE}`],
  [/versionName "[^"]*"/, `versionName "${VERSION_NAME}"`]);

const manifest = path.join(android, 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.readFileSync(manifest, 'utf8').includes('xmlns:tools=')) {
  edit(manifest, [/<manifest /, '<manifest xmlns:tools="http://schemas.android.com/tools" ']);
}
edit(manifest, [/<\/manifest>/, '    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" tools:node="remove" />\n</manifest>']);
console.log(`[setup-play-release] Google Play version ${VERSION_NAME} (${VERSION_CODE}).`);
