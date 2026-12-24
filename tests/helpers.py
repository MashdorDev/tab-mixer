"""Shared pieces: the test build of the extension, the local site, and one headless Firefox for the run."""
import functools
import http.server
import io
import json
import math
import os
import shutil
import struct
import threading
import time
import wave

from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

HERE = os.path.dirname(os.path.abspath(__file__))
# The extension under test; TABMX_EXT points the suite at another checkout
REPO = os.environ.get('TABMX_EXT') or os.path.dirname(HERE)
SITE = os.path.join(HERE, 'site')
# Fixed so the suite knows the moz-extension:// URLs before the add-on is installed
UUID = '5b1f6c3e-7a2d-4c1e-9f0a-3d8e2b6c4a17'
# reporter.js's DSN host. The PAC file sends it to the local server, which refuses every CONNECT.
GLITCHTIP = 'glitchtip.dorzairi.com'
# Peak of the generated tone, low enough that gain 4 stays under the limiter's threshold
TONE_PEAK = 0.25


def tone_wav(channels=2):
    """One second of a 440 Hz sine; a whole number of cycles, so the loop has no click."""
    rate = 44100
    frames = bytearray()
    for i in range(rate):
        s = int(32767 * TONE_PEAK * math.sin(2 * math.pi * 440 * i / rate))
        frames += struct.pack('<' + 'h' * channels, *[s] * channels)
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(bytes(frames))
    return buf.getvalue()


class Site(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, body, mime):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/tone.wav':
            return self.reply(self.server.tone, 'audio/wav')
        if path == '/tone-mono.wav':
            return self.reply(self.server.tone_mono, 'audio/wav')
        if path == '/hold.js':
            # Keeps inserted-playing.html's parser waiting until the page asks for /release
            self.server.release.wait(10)
            self.server.release.clear()
            return self.reply(b'', 'text/javascript')
        if path == '/release':
            self.server.release.set()
            return self.reply(b'', 'text/plain')
        if path == '/proxy.pac':
            port = self.server.server_address[1]
            pac = (f'function FindProxyForURL(url, host) {{ return host === "{GLITCHTIP}" '
                   f'? "PROXY 127.0.0.1:{port}" : "DIRECT" }}')
            return self.reply(pac.encode(), 'application/x-ns-proxy-autoconfig')
        super().do_GET()

    def do_CONNECT(self):
        self.server.connects.append(self.path)
        self.send_error(403)


def start_site():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Site, directory=SITE))
    server.daemon_threads = True
    server.tone = tone_wav()
    server.tone_mono = tone_wav(1)
    server.connects = []
    server.release = threading.Event()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def build_extension(dest):
    """Copies the extension with probe.js after content.js and a blank control page. The repo stays untouched."""
    for name in os.listdir(REPO):
        path = os.path.join(REPO, name)
        if os.path.isfile(path) and not name.startswith('.'):
            shutil.copy(path, dest)
    shutil.copytree(os.path.join(REPO, 'icons'), os.path.join(dest, 'icons'))
    shutil.copy(os.path.join(HERE, 'probe.js'), dest)
    shutil.copy(os.path.join(HERE, 'control.html'), dest)
    with open(os.path.join(dest, 'manifest.json')) as f:
        manifest = json.load(f)
    manifest['content_scripts'][0]['js'].append('probe.js')
    with open(os.path.join(dest, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=2)
    return manifest['browser_specific_settings']['gecko']['id']


def start_firefox(addon_id, site_port):
    opts = Options()
    opts.add_argument('-headless')
    if os.environ.get('FIREFOX'):
        opts.binary_location = os.environ['FIREFOX']
    for key, value in {
        'media.autoplay.default': 0,
        'media.autoplay.blocking_policy': 0,
        'media.block-autoplay-until-in-foreground': False,
        # Every test tab plays in the background, where timers would otherwise fire once a second
        'dom.min_background_timeout_value': 4,
        'dom.timeout.enable_budget_throttling': False,
        # Lets the suite open the toolbar panel without a click
        'extensions.openPopupWithoutUserGesture.enabled': True,
        'extensions.webextensions.uuids': json.dumps({addon_id: UUID}),
        'network.proxy.type': 2,
        'network.proxy.autoconfig_url': f'http://127.0.0.1:{site_port}/proxy.pac',
        # Even without the PAC file, reports would go to 127.0.0.1:443, where nothing listens
        'network.dns.localDomains': GLITCHTIP,
        'browser.shell.checkDefaultBrowser': False,
    }.items():
        opts.set_preference(key, value)
    # Chrome-context scripts (granting the data collection permission) need system access since Firefox 138
    return webdriver.Firefox(options=opts, service=Service(service_args=['--allow-system-access']))


def poll(fn, ok=bool, timeout=10.0, interval=0.1):
    """Calls fn until ok(value) or the timeout; returns the last value either way, so the assert shows it."""
    end = time.monotonic() + timeout
    while True:
        try:
            value = fn()
        except Exception as err:  # a tab still loading has no content script to answer yet
            value = err
        if not isinstance(value, Exception) and ok(value):
            return value
        if time.monotonic() > end:
            return value
        time.sleep(interval)


class Browser:
    """The extension in one Firefox. Calls go through a blank extension page, so the popup stays closed."""

    def __init__(self, driver, site, addon_id):
        self.driver = driver
        self.site = site
        self.addon_id = addon_id
        self.base = f'http://127.0.0.1:{site.server_address[1]}/'
        self.ext = f'moz-extension://{UUID}/'
        driver.set_script_timeout(15)
        driver.get(self.ext + 'control.html')
        self.control = driver.current_window_handle
        self._handle = self.control
        me = self.call('return await browser.tabs.getCurrent()')
        self.control_tab = me['id']
        self.main_window = me['windowId']
        self.tabs = []
        self.windows = []

    def on(self, handle):
        if self._handle != handle:
            self.driver.switch_to.window(handle)
            self._handle = handle

    def call(self, body, *args):
        """Runs async JS in the control page. body sees args, may await, and returns something JSON-able."""
        self.on(self.control)
        r = json.loads(self.driver.execute_async_script(
            'const done = arguments[arguments.length - 1];'
            'const args = [...arguments].slice(0, -1);'
            '(async () => {' + body + '})()'
            '.then(r => done(JSON.stringify(r ?? null)), e => done(JSON.stringify({ callError: String(e) })))',
            *args))
        if isinstance(r, dict) and 'callError' in r:
            raise RuntimeError(r['callError'])
        return r

    def chrome(self, script, *args):
        """Async script in the browser's chrome context; it calls arguments[arguments.length - 1] when done."""
        self.on(self.control)
        with self.driver.context(self.driver.CONTEXT_CHROME):
            return self.driver.execute_async_script(script, *args)

    def url(self, page, title=None, host='127.0.0.1'):
        url = self.base.replace('127.0.0.1', host) + page
        return url + ('?title=' + title if title else '')

    def open_tab(self, page, title=None, audible=True, window=None, active=False):
        """Opens a site page (or any URL) in a background tab and waits until it loaded, and played if audible."""
        url = page if ':' in page else self.url(page, title)
        props = {'url': url, 'active': active}
        if window:
            props['windowId'] = window
        tid = self.call('return (await browser.tabs.create(args[0])).id', props)
        self.tabs.append(tid)
        self.wait_loaded(tid, audible)
        return tid

    def open_privileged(self, url):
        """Opens a page tabs.create refuses, like about:addons, through WebDriver; returns its tab id."""
        self.driver.switch_to.new_window('tab')
        self._handle = self.driver.current_window_handle
        self.driver.get(url)
        tid = self.call('return (await browser.tabs.query({ url: args[0] }))[0].id', url)
        self.tabs.append(tid)
        return tid

    def open_window(self, page, title=None):
        win = self.call('return await browser.windows.create({ url: args[0] })', self.url(page, title))
        self.windows.append(win['id'])
        tid = win['tabs'][0]['id']
        self.wait_loaded(tid, True)
        return win['id'], tid

    def wait_loaded(self, tid, audible):
        # Generous for a loaded machine; on an idle one a page is playing in well under a second.
        # A new tab is complete on about:blank first, and settings set there go when it moves to the site's host.
        def loaded(t):
            return t['status'] == 'complete' and t['url'] != 'about:blank' and (t['audible'] or not audible)
        tab = poll(lambda: self.tab(tid), loaded, 30)
        assert loaded(tab), tab

    def tab(self, tid):
        return self.call('return await browser.tabs.get(args[0])', tid)

    def reload(self, tid):
        self.call('await browser.tabs.reload(args[0])', tid)
        time.sleep(0.3)
        self.wait_loaded(tid, True)

    def send(self, msg):
        return self.call('return await browser.runtime.sendMessage(args[0])', msg)

    def set(self, tid, **settings):
        return self.send({'type': 'set', 'tabId': tid, 'settings': settings})

    def state(self, tid):
        return self.send({'type': 'get', 'tabId': tid})

    def storage(self, **values):
        self.call('await browser.storage.local.set(args[0])', values)

    def probe(self, tid):
        """What content.js in the tab's top frame holds: its context, gain, media and their volumes."""
        return self.call("return await browser.tabs.sendMessage(args[0], { type: 'probe' }, { frameId: 0 })", tid)

    def measure(self, tid, ms=600):
        """RMS before and after the gain, and the output peak, over ms of the playing tone."""
        # The probe answers null until signal settles on the graph. YouTube reloads its watch page once
        # after it starts playing, and the new page's graph carries signal about 3 s later.
        m = poll(lambda: self.call(
            "return await browser.tabs.sendMessage(args[0], { type: 'probe-measure', ms: args[1] }, { frameId: 0 })",
            tid, ms), lambda m: m and m['in'] > 0.01, 10)
        assert not isinstance(m, Exception) and m and m['in'] > 0.01, f'no signal on the graph: {m}'
        m['ratio'] = m['out'] / m['in']
        return m

    def wait_gain(self, tid, gain, routed=1):
        """Waits until the tab's graph runs at gain with routed elements captured."""
        p = poll(lambda: self.probe(tid), lambda p: p['gain'] == gain and p['routed'] == routed)
        assert not isinstance(p, Exception) and p['gain'] == gain and p['routed'] == routed, p
        return p

    def popup(self):
        return Popup(self)

    def options(self):
        return OptionsPage(self)

    def shortcut(self, tid, command):
        """Brings the tab to the front of its window and fires the key element Firefox built for the command's
        shortcut, which is what its key press does. Returns the shortcut, so a test can check the binding."""
        result = self.chrome("""
            const [addonId, tid, command, done] = arguments
            const { ShortcutUtils } = ChromeUtils.importESModule('resource://gre/modules/ShortcutUtils.sys.mjs')
            const ext = WebExtensionPolicy.getByID(addonId).extension
            const tab = ext.tabManager.get(tid).nativeTab
            const win = tab.ownerDocument.defaultView
            win.gBrowser.selectedTab = tab
            ext.shortcuts.allCommands().then(commands => {
                const { shortcut } = commands.find(c => c.name === command)
                const parts = shortcut.split('+')
                const [attr, value] = ShortcutUtils.getKeyAttribute(parts.pop())
                const modifiers = ShortcutUtils.getModifiersAttribute(parts)
                const key = [...win.document.querySelectorAll('#ext-keyset-id-' + ext.shortcuts.id + ' key')]
                    .find(k => k.getAttribute(attr) === value && k.getAttribute('modifiers') === modifiers)
                if (!key) return done({ error: 'no key element for ' + shortcut })
                key.dispatchEvent(new win.Event('command'))
                done({ shortcut, modifiers })
            }, e => done({ error: String(e) }))""", self.addon_id, tid, command)
        assert 'error' not in result, result
        return result

    def badge(self, tid):
        return self.call('return await browser.browserAction.getBadgeText({ tabId: args[0] })', tid)

    def cleanup(self):
        """Closes what the test opened and puts the preferences back to their defaults."""
        for handle in self.driver.window_handles:
            if handle != self.control:
                self.driver.switch_to.window(handle)
                self.driver.close()
        self.driver.switch_to.window(self.control)
        self._handle = self.control
        self.call(POPUP + 'if (popup) popup.close();'
                  'await browser.tabs.remove(args[0]).catch(() => {});'
                  'for (const w of args[1]) await browser.windows.remove(w).catch(() => {});'
                  # The background ignores storage events for the site lists, which only it writes
                  "const { sites, excluded } = await browser.runtime.sendMessage({ type: 'prefs' });"
                  "for (const host in sites) await browser.runtime.sendMessage({ type: 'forget', host });"
                  "for (const host in excluded) await browser.runtime.sendMessage({ type: 'include', host });"
                  'const saved = await browser.storage.local.get(null);'
                  'if (Object.keys(saved).length) await browser.storage.local.clear()',
                  self.tabs, self.windows)
        self.tabs = []
        self.windows = []
        self.site.connects.clear()


# The open toolbar panel's window; extension pages share a process, so the control page can reach into it
POPUP = "const popup = browser.extension.getViews({ type: 'popup' })[0];"
# Finds a row by its label, the tab's title
ROW = ("const li = [...document.querySelectorAll('#elements-list li')]"
       ".find(li => li.querySelector('.element-label').textContent === args[0]);")


class Popup:
    """The real toolbar panel over the main window, driven through its DOM from the control page."""

    def __init__(self, browser):
        self.b = browser
        browser.call('await browser.browserAction.openPopup()')
        ready = poll(lambda: browser.call(POPUP + 'return popup?.document.readyState'), lambda s: s == 'complete')
        assert ready == 'complete', f'popup did not open: {ready}'

    def js(self, body, *args):
        """Like Browser.call, with document and Event taken from the popup."""
        return self.b.call(POPUP + "if (!popup) throw new Error('popup is closed');"
                           'const { document, Event } = popup;' + body, *args)

    def row(self, title, ok=lambda r: r is not None, timeout=10):
        """The row's state as the user sees it; waits until ok(row) or the timeout."""
        return poll(lambda: self.js(ROW + """
            if (!li) return null
            const status = li.querySelector('.element-status')
            const gain = li.querySelector('.element-gain-num')
            return {
                status: status.textContent,
                statusTitle: status.title,
                warn: status.classList.contains('element-status-warn'),
                unavailable: li.classList.contains('element-unavailable'),
                controlsDisabled: li.querySelector('.element-gain').disabled,
                goDisabled: li.querySelector('.element-go').disabled,
                gain: gain.value,
                gainMax: gain.max,
                pan: li.querySelector('.element-pan-num').value,
                mono: li.querySelector('.element-mono').checked,
                pos: +li.querySelector('.element-gain').value,
            }""", title), ok, timeout)

    def type_gain(self, title, value):
        self.js(ROW + """
            const num = li.querySelector('.element-gain-num')
            num.value = args[1]
            num.dispatchEvent(new Event('input'))""", title, str(value))

    def drag_gain(self, title, positions):
        """Fires one input event per slider position, back to back, like a fast drag."""
        self.js(ROW + """
            const range = li.querySelector('.element-gain')
            for (const pos of args[1]) {
                range.value = pos
                range.dispatchEvent(new Event('input'))
            }""", title, positions)

    def click_go(self, title):
        self.js(ROW + "li.querySelector('.element-go').click()", title)

    def close(self):
        self.js('popup.close()')

    def closed(self):
        return self.b.call(POPUP + 'return !popup')


OPTIONS = "const options = browser.extension.getViews({ type: 'tab' }).find(v => v.location.pathname === '/options.html');"


class OptionsPage:
    """The options page in a tab of its own, driven through its DOM from the control page like the popup."""

    def __init__(self, browser):
        self.b = browser
        self.tid = browser.call("return (await browser.tabs.create({ url: '/options.html', active: false })).id")
        browser.tabs.append(self.tid)
        ready = poll(lambda: browser.call(OPTIONS + 'return options?.document.readyState'), lambda s: s == 'complete')
        assert ready == 'complete', f'options page did not open: {ready}'

    def js(self, body, *args):
        return self.b.call(OPTIONS + "if (!options) throw new Error('options page is closed');"
                           'const { document, Event } = options;' + body, *args)

    def click(self, selector):
        self.js('document.querySelector(args[0]).click()', selector)

    def set_number(self, field, value):
        """Types into a number field and leaves it, which is when the page saves."""
        self.js("""
            const num = document.getElementById(args[0])
            num.value = args[1]
            num.dispatchEvent(new Event('change'))""", field, str(value))
