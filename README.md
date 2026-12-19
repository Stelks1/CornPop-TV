# CornPop TV

A desktop IPTV player for Windows 10 and 11 (64-bit). Connect your own Xtream-compatible provider to watch live TV, movies and series. No channels, account or subscription are included.

## Get started

1. [Download CornPop TV for Windows](https://github.com/Stelks1/CornPop-TV/releases/latest/download/CornPop-TV-Windows-x64.zip) or browse [all releases](https://github.com/Stelks1/CornPop-TV/releases).
2. Right-click the ZIP, choose **Extract All**, and open **CornPop TV.exe**.
3. Select **Connect your provider** and paste your Xtream playlist URL or enter your server address, username and password.

Playback requires an internet connection and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The app opens in its own window. The packaged app includes Python.

## Multiview

Watch up to **four channels at once**. The layout adjusts to show only the streams you're watching. With three channels, you can keep the main game large on the left and follow two others on the right.

![Multiview layouts with two screens side by side, three screens with a larger left pane, and four screens in a two-by-two grid](docs/multiview.svg)

1. Start a channel and select **Multiview** above the player.
2. Select **Add screen**, then choose another channel. Repeat for a third or fourth stream.
3. Select **Listen** on the screen you want to hear. The other streams stay muted.

Drag **Move** onto another screen to swap their positions, or click **Move** on each of the two screens. To change just one channel, choose its screen under **Play selection in**, then pick a new channel.

Press **T** for **Theater mode** to expand all active screens together. Press **Esc** to leave theater mode. **Exit multiview** closes the extra streams and keeps Screen 1.

Your provider's simultaneous connection limit determines how many streams you can play.

## Screenshots

These screenshots show the Windows app with fictional channels and programs. Your provider supplies the actual lineup.

### Live TV

Search channels by name, filter by category, or select the heart on a channel to add it to **Favorites**.

![CornPop TV library with a category sidebar, the player, and favorite channels marked with yellow hearts](docs/screenshots/library.png)

### TV guide

Use **Search programs on now** to find a live show across channels. Select a listing for details, then choose **Watch channel**.

![TV guide showing eight channels, a two-hour schedule, and details for the selected program](docs/screenshots/guide.png)

### Manage categories

Choose **Manage** in the sidebar to hide groups separately for live TV, movies, and series. Use **Hidden only** to restore them.

<img src="docs/screenshots/categories.png" width="520" alt="Category manager with two groups hidden and a search field">

## Playback controls

- Move a stream to a resizable pop-out with its own volume controls.
- Select **Clip 30s** to save the available last 30 seconds of live TV as an MP4 in Downloads.

## Privacy

The [v1.2.0 download](https://github.com/Stelks1/CornPop-TV/releases/tag/v1.2.0) keeps its original profile location. The following paths apply to builds from the current source.

| Windows build | Profile folder |
| --- | --- |
| Run from source or standard EXE | `%LOCALAPPDATA%\CornPop TV` |
| Shared ZIP | `%LOCALAPPDATA%\CornPop TV Beta` |

Close the previous version before opening an updated shared build. On first launch, the app moves your previous shared profile if the Beta folder doesn't already exist.

Windows protects the saved provider login for your user account. Select **Disconnect and forget provider** to remove it. Keep playlist URLs, credentials and profile files out of bug reports.

The app runs a local server on the loopback interface and fetches media and listings from your provider. Use HTTPS when available. Only access and record content you have permission to use.

## Run from source

From the repository root in PowerShell with 64-bit Python 3.13 installed, run

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-build.txt
.\.venv\Scripts\python.exe app\desktop.py
```

## Build and test

Build the standard desktop executable in `dist` with

```powershell
.\.venv\Scripts\python.exe -m PyInstaller --noconfirm "packaging\CornPop TV.spec"
```

To create the Windows distribution with its own profile and bundled notices, run

```powershell
.\.venv\Scripts\python.exe packaging\build_friends.py
```

This writes `dist\CornPop TV - Friends.zip`. The GitHub download uses the filename `CornPop-TV-Windows-x64.zip`.

The profile tests use temporary folders. The guide and packaged app tests use a simulated local provider. The last test requires the distribution ZIP and Node.js 22 or newer.

```powershell
.\.venv\Scripts\python.exe tests\test_profiles.py
.\.venv\Scripts\python.exe tests\test_epg.py
.\.venv\Scripts\python.exe tests\check_friends.py
```

See the [player guide](app/README.txt) for playback details. Third-party notices are in [app/licenses](app/licenses) and [app/public/vendor](app/public/vendor).
