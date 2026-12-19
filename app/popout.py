"""Resizable, always-on-top WinForms host for the currently playing video."""
import ctypes


def pointer_state():
    from System.Windows.Forms import Control, Cursor, MouseButtons

    return Cursor.Position, Control.MouseButtons == MouseButtons.Left


def drag_bounds(bounds, edge, dx, dy):
    """Keep the opposite edge or corner anchored during a 16:9 resize."""
    x, y, width, height = bounds
    if edge == 'move':
        return x + dx, y + dy, width, height
    horizontal = -dx if 'w' in edge else dx
    vertical = round((-dy if 'n' in edge else dy) * 16 / 9)
    if edge in ('n', 's') or (len(edge) == 2 and abs(vertical) > abs(horizontal)):
        horizontal = vertical
    new_width = max(288, width + horizontal)
    new_height = round(new_width * 9 / 16)
    if 'w' in edge:
        x += width - new_width
    if 'n' in edge:
        y += height - new_height
    return x, y, new_width, new_height


def enable_popout(window):
    # before_show runs on the UI thread before pywebview registers its popup handler.
    from Microsoft.Web.WebView2.WinForms import WebView2
    from System.Drawing import Color, Rectangle, Size
    from System.Windows.Forms import (
        DockStyle, Form, FormBorderStyle, FormStartPosition, FormWindowState, Screen, Timer,
    )

    host = window.native
    browser = host.browser
    default_popup = browser.on_new_window_request
    current = None
    last_bounds = None

    def close_player(*_):
        if current is not None:
            current.Close()

    def open_player(sender, request):
        nonlocal current
        if request.Uri != 'about:blank':
            return default_popup(sender, request)
        request.Handled = True
        close_player()
        form = Form()
        current = form
        form.Text = 'CornPop TV — Pop out'
        form.Icon = host.Icon
        form.BackColor = Color.Black
        form.TopMost = True
        form.FormBorderStyle = getattr(FormBorderStyle, 'None')
        form.MinimumSize = Size(288, 162)
        form.ClientSize = Size(480, 270)
        form.StartPosition = FormStartPosition.Manual
        if last_bounds is not None and any(
            screen.WorkingArea.IntersectsWith(last_bounds) for screen in Screen.AllScreens
        ):
            form.Bounds = last_bounds
        else:
            area = Screen.FromControl(host).WorkingArea
            form.Left = area.Right - form.Width - 20
            form.Top = area.Bottom - form.Height - 20

        view = WebView2()
        view.DefaultBackgroundColor = Color.Black
        view.Dock = DockStyle.Fill
        form.Controls.Add(view)
        fullscreen = None
        drag = None
        timer = Timer()
        timer.Interval = 15

        def round_corners(enabled):
            # Windows 11's picture-in-picture corner treatment.
            preference = ctypes.c_int(2 if enabled else 1)
            ctypes.windll.dwmapi.DwmSetWindowAttribute(
                ctypes.c_void_p(form.Handle.ToInt64()), 33,
                ctypes.byref(preference), ctypes.sizeof(preference))

        def follow_pointer(*_):
            point, pressed = pointer_state()
            if not pressed:
                timer.Stop()
                return
            edge, origin, bounds = drag
            form.Bounds = Rectangle(*drag_bounds(bounds, edge, point.X - origin.X, point.Y - origin.Y))

        timer.Tick += follow_pointer

        def normal_bounds():
            return form.Bounds if form.WindowState == FormWindowState.Normal else form.RestoreBounds

        def remember_position(*_):
            nonlocal current, last_bounds
            timer.Dispose()
            last_bounds = fullscreen[0] if fullscreen else normal_bounds()
            if current is form:
                current = None

        def command(core, message):
            nonlocal fullscreen, drag
            action = message.TryGetWebMessageAsString()
            if action in ('move', 'n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'):
                if not fullscreen and form.WindowState == FormWindowState.Normal:
                    origin, _ = pointer_state()
                    drag = (action, origin, (form.Left, form.Top, form.Width, form.Height))
                    timer.Start()
                return
            if action == 'fullscreen' and not fullscreen:
                # Use the monitor containing the player, including negative desktop coordinates.
                monitor = Screen.FromControl(form)
                fullscreen = (normal_bounds(), form.WindowState)
                form.WindowState = FormWindowState.Normal
                timer.Stop()
                round_corners(False)
                form.Bounds = monitor.Bounds
            elif action in ('fullscreen', 'escape') and fullscreen:
                bounds, state = fullscreen
                fullscreen = None
                round_corners(True)
                form.Bounds = bounds
                form.WindowState = state
            core.PostWebMessageAsString('fullscreen' if fullscreen else 'windowed')

        def ready(_, result):
            try:
                if not result.IsSuccess or form.IsDisposed:
                    form.Close()
                    return
                core = view.CoreWebView2
                core.Settings.AreDefaultContextMenusEnabled = False
                core.Settings.AreBrowserAcceleratorKeysEnabled = False
                core.Settings.IsStatusBarEnabled = False
                core.Settings.IsZoomControlEnabled = False
                core.WindowCloseRequested += lambda *_: form.Close()
                core.WebMessageReceived += command
                request.NewWindow = core
            except Exception:
                form.Close()
            finally:
                pending.Complete()

        form.FormClosing += remember_position
        view.CoreWebView2InitializationCompleted += ready
        pending = request.GetDeferral()
        try:
            # A shared WebView2 environment lets the window display the existing
            # decoded video without opening a second connection to the provider.
            environment = sender.Environment
            options = environment.CreateCoreWebView2ControllerOptions()
            options.IsInPrivateModeEnabled = sender.Profile.IsInPrivateModeEnabled
            options.ProfileName = sender.Profile.ProfileName
            view.EnsureCoreWebView2Async(environment, options)
            form.Show()
            round_corners(True)
        except Exception:
            pending.Complete()
            form.Close()

    browser.on_new_window_request = open_player
    host.FormClosing += close_player
