"""Store screenshots, promo tile, marquee and promo video, captured from the real extension.

  tests/.venv/bin/python tools/capture.py [--only=popup,options,boost,dark,limits,tile,marquee,video]

Run tests/run.sh once first: it sets up tests/.venv. Writes into store/, with raw captures and video
frames in .context/capture/. Repo-only, like tests/: nothing here goes into the signed package.

It installs the test build of the extension in headless Firefox, as the suite does, and opens the
made-up sites in store/src/site/ as http://<name>.example/: the proxy file sends *.example to the
local server, so the address bar and the popup show those hosts. Each capture is Firefox's own
rendering of a browser window (drawSnapshot on the window), with the open toolbar popup drawn on
top at the place Firefox put it, since a panel is its own widget and isn't in the window's snapshot.
The store/src pages then frame each capture with its caption, and render through the same Firefox.
"""
import base64
import http.server
import io
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(REPO, 'tests'))
import helpers  # noqa: E402

STORE = os.path.join(REPO, 'store')
SITE = os.path.join(STORE, 'src', 'site')
RAW = os.path.join(REPO, '.context', 'capture')
# The browser window inside the 1280x800 screenshot frame, and the one filling the video under its caption
SHOT_SIZE = (1136, 696)
VIDEO_SIZE = (1280, 648)
VIDEO_FPS = 30
WIDGET = 'soundfixer_dorzairi_com-browser-action'

WATCH = 'Night Drive, a slow synth mix'
RADIO = 'Harbour FM, live'
NEWS = 'Morning Briefing, episode 214'
AMBIENT = 'Rain on a tin roof, 8 hours'
FILMS = 'The Long Field, trailer'
MEET = 'Weekly planning call'


class Site(http.server.SimpleHTTPRequestHandler):
    """Proxied requests for *.example get store/src/site, <name>.example/ its <name>.html.
    Direct requests to 127.0.0.1 get the repo, for the store/src frames and the raw captures."""

    def log_message(self, *args):
        pass

    def reply(self, body, mime):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except ConnectionError:
            # Players read the start of the long tone and drop the connection
            pass

    def translate_path(self, path):
        root = SITE if self.proxied else REPO
        return os.path.join(root, *[p for p in urllib.parse.unquote(path).split('/') if p not in ('', '.', '..')])

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        self.proxied = bool(url.hostname)
        if url.path == '/long.wav':
            return self.reply(self.server.long_tone, 'audio/wav')
        if url.path == '/proxy.pac':
            port = self.server.server_address[1]
            pac = (f'function FindProxyForURL(url, host) {{ return dnsDomainIs(host, ".example") || '
                   f'host === "{helpers.GLITCHTIP}" ? "PROXY 127.0.0.1:{port}" : "DIRECT" }}')
            return self.reply(pac.encode(), 'application/x-ns-proxy-autoconfig')
        if url.path == '/protected.mp4':
            with open(os.path.join(helpers.SITE, 'protected.mp4'), 'rb') as f:
                return self.reply(f.read(), 'video/mp4')
        self.path = '/' + url.hostname.split('.')[0] + '.html' if self.proxied and url.path == '/' else url.path
        super().do_GET()

    def do_CONNECT(self):
        self.send_error(403)


# Firefox's rendering of a window, with the open popup drawn where its panel sits and an optional pointer.
# Runs in the chrome context; the window is the one holding tab tid.
SNAPSHOT = """
const [addonId, tid, cursor, done] = arguments
const ext = WebExtensionPolicy.getByID(addonId).extension
const w = ext.tabManager.get(tid).nativeTab.ownerDocument.defaultView
const doc = w.document
// The striped address bar of a remote-controlled browser
doc.documentElement.removeAttribute('remotecontrol')
const html = tag => doc.createElementNS('http://www.w3.org/1999/xhtml', tag)
;(async () => {
    const shot = await w.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'white')
    const canvas = html('canvas')
    canvas.width = shot.width
    canvas.height = shot.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(shot, 0, 0)
    const popup = doc.querySelector('browser.webextension-popup-browser')
    const panel = popup?.closest('panel')
    if (panel?.state === 'open') {
        // A panel's elements report their place in the window's coordinates
        const box = popup.getBoundingClientRect()
        const [x, y] = [Math.round(box.x), Math.round(box.y)]
        const content = await popup.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'white')
        const style = w.getComputedStyle(panel)
        const radius = parseFloat(style.getPropertyValue('--arrowpanel-border-radius')) || 8
        ctx.save()
        ctx.shadowColor = 'rgba(0, 0, 0, 0.3)'
        ctx.shadowBlur = 16
        ctx.shadowOffsetY = 4
        ctx.beginPath()
        ctx.roundRect(x - 1, y - 1, box.width + 2, box.height + 2, radius)
        ctx.fillStyle = style.getPropertyValue('--arrowpanel-border-color').trim() || '#cfcfd8'
        ctx.fill()
        ctx.restore()
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(x, y, box.width, box.height, radius - 1)
        ctx.clip()
        ctx.drawImage(content, x, y)
        ctx.restore()
    }
    if (cursor) {
        const [cx, cy, pressed] = cursor
        if (pressed) {
            ctx.beginPath()
            ctx.arc(cx, cy, 14, 0, 2 * Math.PI)
            ctx.fillStyle = 'rgba(117, 66, 229, 0.35)'
            ctx.fill()
        }
        ctx.beginPath()
        for (const [px, py] of [[0, 0], [0, 19], [4.5, 14.5], [7.8, 21.6], [10.8, 20.3], [7.6, 13.3], [13.6, 13.3]])
            ctx.lineTo(cx + px, cy + py)
        ctx.closePath()
        ctx.fillStyle = '#000'
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fill()
    }
    return { png: canvas.toDataURL('image/png'), popup: panel?.state ?? null }
})().then(done, e => done('error: ' + e))
"""

# Where things are in the window holding tab tid: the toolbar button and the popup's top left corner
GEOMETRY = """
const [addonId, tid, widget, done] = arguments
const ext = WebExtensionPolicy.getByID(addonId).extension
const w = ext.tabManager.get(tid).nativeTab.ownerDocument.defaultView
const button = w.document.getElementById(widget).getBoundingClientRect()
const popup = w.document.querySelector('browser.webextension-popup-browser')
const panel = popup?.closest('panel')
const box = panel?.state === 'open' && popup.getBoundingClientRect()
done({ button: [button.x + button.width / 2, button.y + button.height / 2], popup: box && [box.x, box.y] })
"""

# One area of a page, rendered at 1:1 (used for the store/src frames)
RENDER = """
const [addonId, tid, width, height, done] = arguments
const ext = WebExtensionPolicy.getByID(addonId).extension
const tab = ext.tabManager.get(tid).nativeTab
const w = tab.ownerDocument.defaultView
;(async () => {
    const shot = await tab.linkedBrowser.browsingContext.currentWindowGlobal.drawSnapshot(new w.DOMRect(0, 0, width, height), 1, 'white')
    const canvas = w.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
    canvas.width = shot.width
    canvas.height = shot.height
    canvas.getContext('2d').drawImage(shot, 0, 0)
    return canvas.toDataURL('image/png')
})().then(done, e => done('error: ' + e))
"""


def long_tone(minutes=10, rate=8000):
    """The suite's 440 Hz tone, mono at a low rate, long enough that the players show a real length."""
    second = bytearray()
    for i in range(rate):
        second += struct.pack('<h', int(32767 * helpers.TONE_PEAK * math.sin(2 * math.pi * 440 * i / rate)))
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(second) * 60 * minutes)
    return buf.getvalue()


def store(name):
    return os.path.join(STORE, name + '.png')


def site(name):
    return f'http://{name}.example/'


class Popup(helpers.Popup):
    """The toolbar popup over a given window, rather than the control page's."""

    def __init__(self, browser, window):
        self.b = browser
        browser.call('await browser.browserAction.openPopup({ windowId: args[0] })', window)
        ready = helpers.poll(lambda: browser.call(helpers.POPUP + 'return popup?.document.readyState'),
                             lambda s: s == 'complete')
        assert ready == 'complete', f'popup did not open: {ready}'

    def rect(self, title, selector):
        """Centre of an element in a row, in the popup's own coordinates."""
        return self.js(helpers.ROW + """
            const r = li.querySelector(args[1]).getBoundingClientRect()
            return [r.x + r.width / 2, r.y + r.height / 2, r.x, r.width]""", title, selector)

    def wait_status(self, title, status):
        row = self.row(title, lambda r: r and r['status'] == status)
        assert row and row['status'] == status, f'{title}: {row}'


class Capture:
    def __init__(self, b):
        self.b = b
        self.port = b.site.server_address[1]
        self.chrome_prefs()
        # The frames are rendered in a window of their own, big enough for the marquee at 1:1
        self.render_window = b.call('return (await browser.windows.create({ width: 1500, height: 1000 })).id')

    def chrome_prefs(self, dark=False):
        self.b.chrome("""
            const [widget, dark, done] = arguments
            // The made-up sites are plain http
            Services.prefs.setBoolPref('dom.security.https_first', false)
            Services.prefs.setBoolPref('dom.security.https_first_schemeless', false)
            Services.prefs.setIntPref('ui.systemUsesDarkTheme', dark ? 1 : 0)
            const { CustomizableUI } = Services.wm.getMostRecentWindow('navigator:browser')
            CustomizableUI.addWidgetToArea(widget, CustomizableUI.AREA_NAVBAR)
            done()""", WIDGET, dark)

    def window(self, urls, size):
        """A browser window with the sites as tabs, the first in front; returns the window and tab ids."""
        win = self.b.call('return await browser.windows.create({ url: args[0], width: args[1], height: args[2] })',
                          urls, *size)
        self.b.windows.append(win['id'])
        tabs = [t['id'] for t in win['tabs']]
        for tid, url in zip(tabs, urls):
            self.b.wait_loaded(tid, 'films' not in url and url.endswith('.example/'))
        # Let favicons, posters and the tab strip's audio icons settle
        time.sleep(1.5)
        return win['id'], tabs

    def snapshot(self, tid, cursor=None, popup=None):
        """PNG of the window holding tab tid; popup=True or False asserts whether the popup is in it."""
        # A panel can sit in "showing" for a while after it opened
        shot = helpers.poll(lambda: self.b.chrome(SNAPSHOT, self.b.addon_id, tid, cursor),
                            lambda s: popup is None or popup == (s['popup'] == 'open'), 5)
        assert isinstance(shot, dict), shot
        assert popup is None or popup == (shot['popup'] == 'open'), f'popup: {shot["popup"]}'
        return base64.b64decode(shot['png'].split(',', 1)[1])

    def geometry(self, tid):
        return self.b.chrome(GEOMETRY, self.b.addon_id, tid, WIDGET)

    def raw(self, name, tid, popup=None):
        png = self.snapshot(tid, popup=popup)
        with open(os.path.join(RAW, name + '.png'), 'wb') as f:
            f.write(png)
        return '/.context/capture/' + name + '.png'

    def render(self, page, params, size, path):
        """Renders a store/src page at 1:1 into the PNG at path."""
        url = f'http://127.0.0.1:{self.port}/store/src/{page}?' + urllib.parse.urlencode(params)
        tid = self.b.call('return (await browser.tabs.create({ url: args[0], windowId: args[1] })).id',
                          url, self.render_window)
        self.b.wait_loaded(tid, False)
        helpers.poll(lambda: self.b.call(
            'return (await browser.tabs.executeScript(args[0], { code: "[...document.images].every(i => i.complete)" }))[0]',
            tid))
        time.sleep(0.3)
        data = self.b.chrome(RENDER, self.b.addon_id, tid, size[0], size[1])
        assert data.startswith('data:image/png'), data
        with open(path, 'wb') as f:
            f.write(base64.b64decode(data.split(',', 1)[1]))
        self.b.call('await browser.tabs.remove(args[0])', tid)
        if path.startswith(STORE):
            # Firefox's PNGs carry an alpha channel they don't use; without it and with mixed filters they're ~20% smaller
            subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', path, '-pix_fmt', 'rgb24', '-pred', 'mixed',
                            '-compression_level', '9', path + '.tmp.png'], check=True)
            os.replace(path + '.tmp.png', path)
        return path

    def screenshot(self, raw, caption, out):
        return self.render('screenshot.html', {'img': raw, 'caption': caption}, (1280, 800), store(out))

    def reset(self):
        """Closes the capture windows and clears every setting, keeping the render window."""
        for wid in self.b.windows:
            self.b.call('await browser.windows.remove(args[0]).catch(() => {})', wid)
        self.b.windows = []
        self.b.call(helpers.POPUP + 'if (popup) popup.close()')
        self.b.call("""
            const { sites, excluded } = await browser.runtime.sendMessage({ type: 'prefs' })
            for (const host in sites) await browser.runtime.sendMessage({ type: 'forget', host })
            for (const host in excluded) await browser.runtime.sendMessage({ type: 'include', host })
            await browser.storage.local.clear()""")
        self.chrome_prefs()


def shot_popup(c, dark=False):
    """Four tabs, each in a different state, with the popup open over the first. The popup shows two and
    a half rows before its list scrolls, so the dark one starts from the untouched tab to show "Default"."""
    b = c.b
    c.chrome_prefs(dark)
    order = ['ambient', 'watch', 'radio', 'news'] if dark else ['watch', 'radio', 'news', 'ambient']
    win, tabs = c.window([site(name) for name in order], SHOT_SIZE)
    watch, radio, news, ambient = (tabs[order.index(name)] for name in ['watch', 'radio', 'news', 'ambient'])
    b.set(watch, gain=2.5)
    b.set(radio, pan=-0.6)
    b.set(news, gain=0.6)
    p = Popup(b, win)
    p.wait_status(WATCH, 'Boosting')
    p.wait_status(RADIO, 'Adjusted')
    p.wait_status(NEWS, 'Volume only, can only go down')
    p.wait_status(AMBIENT, 'Default')
    time.sleep(0.5)
    return c.raw('popup-dark' if dark else 'popup', tabs[0], popup=True)


def shot_boost(c):
    """Ceiling 50x, the tab stepped up to 28x (1.25^15) by the shortcut, with the badge the shortcut puts on the icon."""
    b = c.b
    b.storage(maxGain=50)
    win, (watch, radio) = c.window([site('watch'), site('radio')], SHOT_SIZE)
    b.set(watch, gain=24)  # steps to the next power of 1.25
    b.wait_gain(watch, 24)
    b.shortcut(watch, 'volume-up')
    assert b.badge(watch) == '28x', b.badge(watch)
    p = Popup(b, win)
    p.wait_status(WATCH, 'Boosting')
    p.wait_status(RADIO, 'Default')
    assert p.row(WATCH)['gain'] == '28.42', p.row(WATCH)
    return c.raw('boost', watch, popup=True)


def shot_limits(c):
    """A DRM trailer and an excluded call next to each other."""
    b = c.b
    b.send({'type': 'exclude', 'host': 'meet.example', 'note': 'Video calls keep their own volume'})
    win, (films, meet) = c.window([site('films'), site('meet')], SHOT_SIZE)
    helpers.poll(lambda: b.tab(films)['audible'])
    b.set(films, gain=0.5)
    p = Popup(b, win)
    p.wait_status(FILMS, 'Protected video, can only go down')
    p.wait_status(MEET, 'Excluded: Video calls keep their own volume')
    time.sleep(0.3)
    return c.raw('limits', films, popup=True)


def options_setup(c, tabs):
    """Three remembered sites, made the way a user makes them, and two excluded ones."""
    b = c.b
    b.storage(maxGain=20)
    watch, radio, ambient = tabs
    b.set(watch, gain=2.5)
    b.set(radio, gain=0.6, pan=-0.3)
    b.set(ambient, gain=0.8, mono=True)
    for tid in tabs:
        b.send({'type': 'remember', 'tabId': tid})
    b.send({'type': 'exclude', 'host': 'films.example', 'note': 'Protected video'})
    b.send({'type': 'exclude', 'host': 'meet.example', 'note': 'Video calls'})


def open_options(c, win):
    """Settings as the popup's button opens it: about:addons, Tab Mixer's preferences."""
    p = Popup(c.b, win)
    p.js("document.getElementById('settings').click()")
    tid = helpers.poll(lambda: c.b.call(
        "return (await browser.tabs.query({ windowId: args[0], url: 'about:addons' }))[0]?.id", win))
    assert isinstance(tid, int), tid
    time.sleep(1.5)
    return tid


def scroll_options(c, tid, below_top, fraction=1):
    """Scrolls about:addons fraction of the way to below_top px under the top of Tab Mixer's preferences, with no
    focus ring."""
    c.b.chrome("""
        const [addonId, tid, below, fraction, done] = arguments
        const ext = WebExtensionPolicy.getByID(addonId).extension
        const win = ext.tabManager.get(tid).nativeTab.linkedBrowser.contentWindow
        win.document.activeElement?.blur()
        const options = win.document.querySelector('inline-options-browser')
        win.scrollTo(0, (win.scrollY + options.getBoundingClientRect().top + below) * fraction)
        done()""", c.b.addon_id, tid, below_top, fraction)
    time.sleep(0.3)


def shot_options(c):
    win, tabs = c.window([site('watch'), site('radio'), site('ambient')], SHOT_SIZE)
    options_setup(c, tabs)
    tid = open_options(c, win)
    scroll_options(c, tid, 30)
    return c.raw('options', tid)


SCREENSHOTS = [
    ('popup', 'screenshot-1-popup', 'Every tab playing sound in one list, each with its own controls'),
    ('options', 'screenshot-2-settings', 'Remember settings for a site, or leave a site alone'),
    ('boost', 'screenshot-3-boost', 'Raise the ceiling up to 50x, with a limiter against clipping'),
    ('dark', 'screenshot-4-dark', "Follows Firefox's light or dark theme"),
    ('limits', 'screenshot-5-limits', 'Each row says what Tab Mixer can do on that page'),
]


def main():
    only = next((a.split('=', 1)[1].split(',') for a in sys.argv[1:] if a.startswith('--only=')), None)
    want = lambda name: not only or name in only  # noqa: E731
    os.makedirs(RAW, exist_ok=True)
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site)
    server.daemon_threads = True
    server.long_tone = long_tone()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    build = tempfile.mkdtemp(prefix='tabmx-capture-')
    driver = None
    try:
        addon_id = helpers.build_extension(build)
        driver = helpers.start_firefox(addon_id, server.server_address[1])
        driver.install_web_extension(build, permanent=False)
        server.connects = []
        c = Capture(helpers.Browser(driver, server, addon_id))
        shots = {'popup': shot_popup, 'options': shot_options, 'boost': shot_boost,
                 'dark': lambda c: shot_popup(c, dark=True), 'limits': shot_limits}
        for name, out, caption in SCREENSHOTS:
            if want(name):
                raw = shots[name](c)
                c.reset()
                print(c.screenshot(raw, caption, out))
        if want('tile'):
            print(c.render('promo-tile.html', {}, (440, 280), store('promo-tile-440x280')))
        if want('marquee'):
            raw = shot_popup(c)
            c.reset()
            print(c.render('marquee.html', {'img': raw}, (1400, 560), store('marquee-1400x560')))
        if want('video'):
            import video
            print(video.record(c))
    finally:
        if driver:
            driver.quit()
        server.shutdown()
        shutil.rmtree(build, ignore_errors=True)


if __name__ == '__main__':
    main()
