# CornPop TV

A desktop IPTV player for Windows 10 and 11 (64-bit). Connect your own Xtream-compatible provider to watch live TV, movies and series. No channels, account or subscription are included.

## Get started

1. [Download CornPop TV for Windows](https://github.com/Stelks1/CornPop-TV/releases/latest/download/CornPop-TV-Windows-x64.zip) or browse [all releases](https://github.com/Stelks1/CornPop-TV/releases).
2. Right-click the ZIP, choose **Extract All**, and open **CornPop TV.exe**.
3. Select **Connect your provider** and paste your Xtream playlist URL or enter your server address, username and password.

Playback requires an internet connection and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The app opens in its own window. The packaged app includes Python.

## Watching TV

- Browse recent channels and favorites. Search categories or select **Manage** to hide groups separately for live TV, movies and series.
- Find programs airing now in **TV Guide**. Refresh listings on demand or schedule updates while the app is running.
- Watch up to four streams, drag them into position and expand the layout in theater mode. Your provider may limit simultaneous connections.
- Move a stream to a resizable pop-out with its own volume controls.
- Select **Clip 30s** to save the available last 30 seconds of live TV as an MP4 in Downloads.

## Privacy

The Windows release stores its profile in `%LOCALAPPDATA%\CornPop TV Friends`. Windows protects the saved provider login for your user account. Select **Disconnect and forget provider** to remove it. Keep playlist URLs, credentials and profile files out of bug reports.

The app runs a local server on the loopback interface and fetches media and listings from your provider. Use HTTPS when available. Only access and record content you have permission to use.

## Run from source

From the repository root in PowerShell with 64-bit Python 3.13 installed, run

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-build.txt
.\.venv\Scripts\python.exe app\desktop.py
```

Source runs and standard EXE builds retain compatibility with earlier local profiles under `%LOCALAPPDATA%\Streamroom` and `%LOCALAPPDATA%\goonTV`. They can reconnect to an account saved there. The release ZIP uses a separate profile.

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

The tests use a simulated local provider. The second test requires the distribution ZIP and Node.js 22 or newer.

```powershell
.\.venv\Scripts\python.exe tests\test_epg.py
.\.venv\Scripts\python.exe tests\check_friends.py
```

See the [player guide](app/README.txt) for playback details. Third-party notices are in [app/licenses](app/licenses) and [app/public/vendor](app/public/vendor).
