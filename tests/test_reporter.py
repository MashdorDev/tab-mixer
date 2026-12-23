"""Error reports. GlitchTip's host goes to the local server, which records the CONNECT and refuses it,
so nothing ever reaches the real one."""
import time

from helpers import GLITCHTIP

CONSENT = "{ data_collection: ['technicalAndInteraction'] }"


def report(b, value):
    """A report as the popup or a content script forwards it to the background."""
    b.send({'type': 'report', 'report': {
        'type': 'Error', 'value': value, 'frames': [], 'context': 'popup',
        'level': 'error', 'mechanism': 'generic', 'handled': True}})


def glitchtip_connects(b):
    return [c for c in b.site.connects if c.startswith(GLITCHTIP)]


def grant(b, granted):
    """The consent the checkbox asks for, set from chrome since permissions.request needs a real click."""
    result = b.chrome("""
        const done = arguments[arguments.length - 1]
        const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs')
        const ext = WebExtensionPolicy.getByID(arguments[0]).extension
        const perms = { permissions: [], origins: [], data_collection: ['technicalAndInteraction'] }
        ;(arguments[1] ? ExtensionPermissions.add(arguments[0], perms, ext) : ExtensionPermissions.remove(arguments[0], perms, ext))
            .then(() => done('ok'), e => done(String(e)))""", b.addon_id, granted)
    assert result == 'ok', result
    assert b.call(f'return await browser.permissions.contains({CONSENT})') is granted


def test_stub_catches_requests_to_glitchtip(b):
    b.call(f"await fetch('https://{GLITCHTIP}/api/16/envelope/', {{ method: 'POST', body: 'test' }}).catch(() => {{}})")
    assert glitchtip_connects(b) == [f'{GLITCHTIP}:443']


def test_no_reports_without_consent(b):
    assert b.call(f'return await browser.permissions.contains({CONSENT})') is False
    assert b.popup().js("return document.getElementById('send-reports').checked") is False
    # A real error: the background can't message a page without content scripts
    tid = b.open_privileged('about:addons')
    b.set(tid, gain=2)
    report(b, 'forwarded without consent')
    time.sleep(1.5)
    assert glitchtip_connects(b) == []


def test_reports_go_out_with_consent(b):
    grant(b, True)
    try:
        report(b, 'forwarded with consent')
        deadline = time.monotonic() + 5
        while not glitchtip_connects(b) and time.monotonic() < deadline:
            time.sleep(0.1)
        assert glitchtip_connects(b) == [f'{GLITCHTIP}:443']
    finally:
        grant(b, False)
