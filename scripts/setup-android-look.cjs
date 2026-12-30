// Finishes the app icon and opening screen after `@capacitor/assets generate`,
// as the last step of `npm run android:add`.
//
// - The generated icon layers are drawn too small for modern phones and then
//   stretched, which blurs the logo, so draw them at full size here. The logo
//   is scaled to sit inside the circle that every launcher leaves visible.
// - The opening screen shows the name in the logo's letters, on the app's own
//   light or dark background.
// - Targets Android 15 instead of 16, and asks for the app not to be drawn
//   behind the clock, which Capacitor 6 can't make room for. Android 16 only
//   allows that for apps that target 15. A lower target would bring up a
//   warning that the app was made for an older Android.

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const root = path.join(__dirname, '..');
const android = path.join(root, 'android');
const res = path.join(android, 'app', 'src', 'main', 'res');

const BACKGROUND = '#000000';
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const LAYER_DP = 108;
const SAFE_RADIUS_DP = 33;

function edit(file, change) {
  const before = fs.readFileSync(file, 'utf8');
  const after = change(before);
  if (after === before) throw new Error(`[setup-android-look] Nothing to change in ${file}. Has Capacitor's template changed?`);
  fs.writeFileSync(file, after);
}

async function loadLogo() {
  const { data, info } = await sharp(path.join(root, 'resources', 'icon-foreground.png'))
    .trim().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let radius = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > 40) radius = Math.max(radius, Math.hypot(x - info.width / 2, y - info.height / 2));
    }
  }
  return { data, info, radius };
}

// Android shows only the middle 192dp circle of a 288dp picture.
async function openingScreen(mode, letters, background) {
  const scale = DENSITIES.xxxhdpi;
  const image = await sharp(path.join(root, 'public', letters)).resize({ width: 178 * scale }).png().toBuffer();
  const drawable = path.join(res, `drawable${mode}-xxxhdpi`);
  const values = path.join(res, `values${mode}`);
  fs.mkdirSync(drawable, { recursive: true });
  fs.mkdirSync(values, { recursive: true });
  await sharp({ create: { width: 288 * scale, height: 288 * scale, channels: 4, background: '#0000' } })
    .composite([{ input: image, gravity: 'centre' }])
    .png().toFile(path.join(drawable, 'opening_letters.png'));
  fs.writeFileSync(path.join(values, 'opening_background.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="opening_background">${background}</color>
</resources>
`);
}

async function main() {
  const { data, info, radius } = await loadLogo();
  for (const [density, scale] of Object.entries(DENSITIES)) {
    const width = Math.round(info.width * (SAFE_RADIUS_DP * scale) / radius);
    const logo = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).resize({ width }).png().toBuffer();
    const size = LAYER_DP * scale;
    await sharp({ create: { width: size, height: size, channels: 4, background: '#0000' } })
      .composite([{ input: logo, gravity: 'centre' }])
      .png().toFile(path.join(res, `mipmap-${density}`, 'ic_launcher_foreground.png'));
  }

  for (const name of ['ic_launcher', 'ic_launcher_round']) {
    fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', `${name}.xml`), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/logo_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`);
  }
  fs.writeFileSync(path.join(res, 'values', 'logo_background.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="logo_background">${BACKGROUND}</color>
</resources>
`);

  await openingScreen('', 'letters-light.png', '#FFFFFF');
  await openingScreen('-night', 'letters-dark.png', '#0B0D12');

  edit(path.join(res, 'values', 'styles.xml'), (xml) => xml.replace(
    '<item name="android:background">@drawable/splash</item>',
    `<item name="windowSplashScreenBackground">@color/opening_background</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/opening_letters</item>`
  ));
  edit(path.join(res, 'values', 'styles.xml'), (xml) => xml.replace(
    '<item name="android:background">@null</item>',
    `$&
        <item name="android:windowOptOutEdgeToEdgeEnforcement" tools:targetApi="35">true</item>`
  ).replace('<resources>', '<resources xmlns:tools="http://schemas.android.com/tools">'))
  edit(path.join(android, 'variables.gradle'), (gradle) => gradle.replace(/targetSdkVersion = \d+/, 'targetSdkVersion = 35'));
  console.log('[setup-android-look] Icon, opening screen and target version set.');
}

main().catch((err) => { console.error(err); process.exit(1); });
