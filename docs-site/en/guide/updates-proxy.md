# Auto Updates & Proxy

Folio includes a cryptographically signed auto-updater designed to stay unobtrusive while working reliably behind proxies and restricted networks.

---

## 1. Silent Background Checks

- **Check for Updates on Startup** is enabled by default (toggle anytime under **Preferences → General**).
- About **3 seconds** after the desktop app launches, Folio quietly checks for a newer release in the background without slowing startup or interrupting your workflow.
- When an update is available, a subtle **`↑ vX.Y.Z`** pill appears on the **Welcome screen** and **Document Header**. Click it to jump straight to Preferences, inspect the release notes, and decide whether to install.

---

## 2. Quiet Auto-Install & Draft Guard

Starting in `v0.7.0`, Windows updates use **quiet installation mode (`quiet` + `currentUser`)**:

1. **Unsaved-draft protection**: Before restarting to install an update, Folio checks for unsaved edits across all open tabs and prompts you so no local draft is ever lost.
2. **Live progress & safe cancellation**: The Settings panel displays a live download progress bar, with cancellation and timeout protection built into update checks.
3. **Zero-wizard silent upgrade**: Once downloaded and signature-verified, Folio closes cleanly, upgrades silently in the background (no repetitive NSIS installer clicks), and relaunches into the new version within seconds.

::: info Upgrade Transition Note
The installation mode is governed by the **currently running** client version. When upgrading from `v0.6.0` to `v0.7.0`, you will see the legacy passive progress bar one last time. Once `v0.7.0` is installed, every future upgrade (`v0.7.0+`) runs completely silently.
:::

---

## 3. Post-Update "What's New" Dialog

On your first launch after upgrading via the auto-updater or running a newer installer over an existing install, Folio displays a **What's New** release card:

- Shows a `vOld → vNew` upgrade badge at the top
- Organizes highlights cleanly into **New Features**, **Experience & Visual Polish**, and **Bug Fixes**
- Appears only once per upgrade—never interrupts fresh installs or secondary windows
- Want to revisit release highlights later? Click **What's New** under **Preferences → General → App Updates** anytime.

---

## 4. Network Proxy Settings

If your network has slow or restricted access to GitHub Releases:

1. Open **Preferences (<kbd>Ctrl+,</kbd>) → General → App Updates**.
2. Enter your local proxy URL in **Update Proxy (Optional)**, for example:
   - `http://127.0.0.1:7890`
   - `http://127.0.0.1:10809`
3. Leave the field blank to follow your Windows system proxy settings automatically, then click **Check for updates**.
