CornPop TV — WINDOWS DESKTOP IPTV PLAYER

Double-click CornPop TV.exe. You can copy the single EXE to your desktop.
It opens its own app window. No browser tab or Python installation is needed.

CONNECT
Click Connect provider. Paste your full Xtream playlist link into the optional
playlist field, or enter the server URL, username and password separately.
Playlist details are extracted immediately and the pasted link is cleared.
Click Connect provider, then select a channel to watch.
Login details are not preloaded or saved in the EXE.

USE
Browse Live TV, Movies and Series. Search and filter by provider category.
Use the heart buttons to keep favorites. Series open an episode picker.
Video controls provide play/pause, volume, fullscreen, and seeking where
supported. Retry reconnects; Stop releases playback.
Select Pop out on any playing screen to float that video above other windows.
Drag the picture to move it and drag an edge or corner to resize it.
Hover to show the volume slider, mute button and playback controls.
The selected screen's picture and sound move to the pop-out together.
Double-click the video or press F to fill that monitor. Esc exits fullscreen.
Close the window or select Return to bring the video back to CornPop TV.
One screen can float at a time. Keep CornPop TV running while you watch.
Close the app to stop its local server and clear login sessions.

CATEGORIES
Search the sidebar by category name. Select Manage, uncheck categories
you want to hide, then save. Hide matches applies to a filtered list.
Use Hidden only to find and restore categories. Each provider account
keeps separate lists for Live TV, Movies and Series. All categories
still includes the channels and titles in hidden groups.

TV GUIDE
Search for programs airing now. Use the channel and category filters to
narrow the results, then select a program to watch. Refresh now reloads
the EPG. Under EPG settings, choose an interval or daily local time.
Scheduled updates run while signed in, including when the guide is closed.
Missed updates run when you reconnect. The schedule is off by default.
If your provider lacks a full XMLTV feed, the app checks individual
channels in batches. Narrow by group or use Check more channels.

CLIPS
On a live channel, click Clip 30s to save the previous 30 seconds to Downloads
as a timestamped MP4. Each multiview screen and the pop-out has its own button.
If you just tuned in, the clip contains only the available playback.
Clips use the broadcast audio even when the screen is muted. The app keeps a
limited buffer in memory and only writes a file when you click. Very high
bitrates, changes in stream format or gaps may shorten a clip.

LOCAL APP / ONLINE TV
The interface, player library and local proxy are bundled in the EXE.
Your provider supplies channels and media over the internet. IPTV needs an
internet connection. This app includes no channels or subscriptions.

REQUIREMENTS
Windows 10/11 x64 with Microsoft Edge WebView2 Runtime.
This is an embedded Windows app component; no Edge browser window opens.
The EXE bundles Python and application dependencies. On another PC without
WebView2, install Microsoft's WebView2 Runtime first.

PLAYBACK
Live TV uses a continuous MPEG-TS stream, with automatic HLS fallback. Use
the Live stream selector to switch to HLS manually if needed.
The embedded player needs compatible video/audio
codecs. H.264/AAC commonly works; some HEVC, AC-3, MKV, DRM and TS-only streams
may not. No transcoding is included. Retry or try another title if one fails.
Check your provider's subscription status and simultaneous connection limit.

SMOOTH BUFFERING
The player builds about 15 seconds of playback reserve before starting live
TV. HLS mode aims to stay six provider segments behind the live edge. Channel
startup takes longer in exchange for more protection against network dips.
After a sustained stall it refills about 10 seconds before resuming. Short
provider playlists may limit how much video can be buffered. A larger buffer
cannot fix a provider or connection that stays slower than the video bitrate.

PRIVACY
Windows encrypts the saved login for your Windows account. On restart CornPop TV
reconnects automatically. Disconnect and forget provider removes the saved login.
The standard app stores its profile under %LOCALAPPDATA%\CornPop TV.
The shared Windows build uses %LOCALAPPDATA%\CornPop TV Beta.
No analytics, CDN or external fonts are used.
Use a provider HTTPS URL when available. The internal server listens only
on this PC. Do not expose it through port forwarding or public tunnels.

SOURCE
The app folder contains editable source. desktop.py launches the app;
server.py supplies its loopback API; public/ contains the player interface.
The optional .bat launcher runs the source with Python and pywebview.
The EXE requires none of these adjacent files to run.

LIBRARIES
HLS.js 1.6.13, BSD-2-Clause (license in public/vendor).
mpegts.js 1.8.2, Apache-2.0 (license in public/vendor).
pywebview 6.2.1, BSD-3-Clause; pythonnet 3.2.1, MIT.
PyInstaller 6.11.1, GPL with bundling exception.
https://github.com/video-dev/hls.js
https://github.com/r0x0r/pywebview
https://github.com/pythonnet/pythonnet
