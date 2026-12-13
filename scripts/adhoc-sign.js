// electron-builder afterPack hook: ad-hoc sign the Mac app.
//
// We have no Apple Developer ID, so electron-builder skips signing (identity: null).
// Packaging still changes the Electron bundle, which leaves Electron's own signature
// broken. On Apple Silicon a broken signature makes macOS say the app "is damaged",
// with no way to open it. An ad-hoc signature (`codesign --sign -`) is free and
// valid, so Macs show the usual "unidentified developer" warning instead, which
// right-click → Open (or Privacy & Security → Open Anyway) gets past.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • ad-hoc signing  ${app}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};
