// Update checks against the public downloads repo.
//
// Windows: electron-updater downloads the new installer in the background and
//          installs it when the app is closed, so a service is never interrupted.
// Mac:     unsigned Mac apps cannot replace themselves, so we only tell the
//          operator a new version exists and link to the right .dmg.
//
// Checks happen when the app opens and every few hours, and only matter when the
// laptop has internet; offline, they fail quietly.
const { app, net, shell } = require('electron');

const RELEASES_REPO = 'dukeof-tech/bible-ai-projector-releases';
const RELEASES_PAGE = `https://github.com/${RELEASES_REPO}/releases/latest`;
const FIRST_CHECK_MS = 15 * 1000;
const RECHECK_MS = 4 * 60 * 60 * 1000;

function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

class Updater {
  constructor(onChange) {
    this.onChange = onChange;
    // BIBLE_AI_FAKE_VERSION lets a developer pretend to run an older version to test the banner.
    this.current = process.env.BIBLE_AI_FAKE_VERSION || app.getVersion();
    this.status = { state: 'idle', current: this.current };
    this.useNativeUpdater = process.platform === 'win32' && app.isPackaged && !process.env.BIBLE_AI_FAKE_VERSION;
    this.autoUpdater = null;
  }

  set(patch) {
    this.status = { ...this.status, ...patch, current: this.current };
    this.onChange(this.status);
  }

  start() {
    if (!app.isPackaged && !process.env.BIBLE_AI_FAKE_VERSION) {
      this.set({ state: 'dev', message: 'Update checks run in the installed app.' });
      return;
    }
    if (this.useNativeUpdater) this._setupNative();
    setTimeout(() => this.check(false), FIRST_CHECK_MS);
    setInterval(() => this.check(false), RECHECK_MS);
  }

  _setupNative() {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.logger = null;
    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking' }));
    autoUpdater.on('update-not-available', () => this.set({ state: 'none', checkedAt: Date.now() }));
    autoUpdater.on('update-available', (info) => this.set({ state: 'downloading', version: info.version, progress: 0 }));
    autoUpdater.on('download-progress', (p) => this.set({ state: 'downloading', progress: Math.round(p.percent || 0) }));
    autoUpdater.on('update-downloaded', (info) => this.set({ state: 'ready', version: info.version }));
    autoUpdater.on('error', (err) => this._failed(err, this._manual));
    this.autoUpdater = autoUpdater;
  }

  async check(manual) {
    this._manual = manual;
    if (this.status.state === 'dev') return this.status;
    if (this.status.state === 'ready' || this.status.state === 'downloading') return this.status;
    if (this.autoUpdater) {
      try {
        await this.autoUpdater.checkForUpdates();
      } catch (err) {
        this._failed(err, manual);
      }
      return this.status;
    }
    this.set({ state: 'checking' });
    try {
      const res = await net.fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'bible-ai-projector-updater' },
      });
      if (res.status === 404) return this.set({ state: 'none', checkedAt: Date.now() }), this.status;
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const release = await res.json();
      const latest = String(release.tag_name || '').replace(/^v/, '');
      if (latest && compareVersions(latest, this.current) > 0) {
        const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
        const ext = process.platform === 'darwin' ? '.dmg' : process.platform === 'win32' ? '.exe' : '';
        const asset = (release.assets || []).find((a) => a.name.endsWith(ext) && (ext !== '.dmg' || a.name.includes(arch)));
        this.set({ state: 'available', version: latest, url: asset ? asset.browser_download_url : release.html_url || RELEASES_PAGE, notes: release.body || '' });
      } else {
        this.set({ state: 'none', checkedAt: Date.now() });
      }
    } catch (err) {
      this._failed(err, manual);
    }
    return this.status;
  }

  _failed(err, manual) {
    const offline = /ENOTFOUND|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ENETUNREACH|ETIMEDOUT|ERR_NETWORK/i.test(String(err && err.message));
    // Being offline during a service is normal; only say so when the operator asked.
    this.set({
      state: manual ? 'error' : 'idle',
      message: offline ? 'No internet connection — try again when the laptop is online.' : `Could not check for updates (${err.message}).`,
    });
  }

  /** Windows: restart now to install. Mac: open the download. */
  install() {
    if (this.status.state === 'ready' && this.autoUpdater) {
      setImmediate(() => this.autoUpdater.quitAndInstall(false, true));
      return true;
    }
    if (this.status.url) {
      shell.openExternal(this.status.url);
      return true;
    }
    shell.openExternal(RELEASES_PAGE);
    return false;
  }
}

module.exports = { Updater, compareVersions, RELEASES_REPO };
