// Fills in ios/App/App/Info.plist: why the app asks for each permission
// (iOS closes an app that asks without a reason), the Google sign-in
// redirect, and what may carry on in the background. Runs automatically as
// part of `npm run ios:add`, the iPhone twin of the add-*.cjs scripts.

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const plistPath = path.join(root, 'ios', 'App', 'App', 'Info.plist');

if (!fs.existsSync(plistPath)) {
  console.error(`[setup-ios] Info.plist not found at ${plistPath}`);
  console.error('[setup-ios] Did "cap add ios" run successfully first?');
  process.exit(1);
}

let xml = fs.readFileSync(plistPath, 'utf8');
if (xml.includes('NSCameraUsageDescription')) {
  console.log('[setup-ios] Info.plist already set up, skipping.');
  process.exit(0);
}

const { dependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const { appId } = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
// Live ride positions add this plugin, which reports location with the screen off.
const backgroundLocation = '@capacitor-community/background-geolocation' in dependencies;

const LOCATION = 'Know My Bike uses your location to show your speed, place you on the ride map and add your position to an SOS.';
const strings = {
  NSCameraUsageDescription: 'Know My Bike uses the camera to photograph your bike, bills and documents.',
  NSPhotoLibraryUsageDescription: 'Know My Bike lets you pick photos of your bike, bills and documents.',
  // The app never saves to the library, but the camera plugin refuses to open without this.
  NSPhotoLibraryAddUsageDescription: 'Know My Bike can save photos you take in the app.',
  NSMicrophoneUsageDescription: 'Know My Bike uses the microphone so your riding group can hear you on a call.',
  NSLocationWhenInUseUsageDescription: LOCATION,
  NSCriticalMessagingUsageDescription: 'Know My Bike texts your location to your emergency contacts when you press SOS.',
};
const background = ['audio']; // keeps a ride call going with the screen locked
if (backgroundLocation) {
  strings.NSLocationAlwaysAndWhenInUseUsageDescription =
    'Know My Bike shares your position with your riding group, also while the screen is off.';
  background.push('location');
}

const entries = [
  ...Object.entries(strings).map(([key, text]) => `<key>${key}</key>\n\t<string>${text}</string>`),
  `<key>UIBackgroundModes</key>\n\t<array>${background.map((m) => `<string>${m}</string>`).join('')}</array>`,
  '<key>CFBundleURLTypes</key>\n\t<array><dict>' +
    `<key>CFBundleURLName</key><string>${appId}</string>` +
    `<key>CFBundleURLSchemes</key><array><string>${appId}</string></array>` +
    '</dict></array>',
  // Only standard HTTPS is used, so App Store uploads needn't ask each time.
  '<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>',
];

// Portrait only on iPhone, like public/manifest.json.
xml = xml.replace(
  /(<key>UISupportedInterfaceOrientations<\/key>\s*<array>)[\s\S]*?(<\/array>)/,
  '$1<string>UIInterfaceOrientationPortrait</string>$2'
);

const end = xml.lastIndexOf('</dict>');
if (end === -1) {
  console.error('[setup-ios] Could not find the end of Info.plist');
  process.exit(1);
}
xml = `${xml.slice(0, end)}${entries.map((e) => `\t${e}\n`).join('')}${xml.slice(end)}`;
fs.writeFileSync(plistPath, xml);
console.log('[setup-ios] Added permissions, sign-in redirect and background modes to Info.plist');
