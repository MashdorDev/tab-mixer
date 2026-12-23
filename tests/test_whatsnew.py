"""The popup's note after an update, and the release notes on the options page."""
from helpers import poll

WHATS_NEW = """
    return { hidden: document.getElementById('whats-new').hidden,
             title: document.getElementById('whats-new-title').textContent,
             items: document.querySelectorAll('#whats-new-list li').length }"""


def version(b):
    return b.call('return browser.runtime.getManifest().version')


def test_shown_once_after_an_update(b):
    b.storage(lastSeenVersion='1.5.2')
    popup = b.popup()
    note = poll(lambda: popup.js(WHATS_NEW), lambda n: not n['hidden'])
    assert note['title'].startswith('New in ') and note['items'] >= 2, note
    seen = poll(lambda: b.call("return (await browser.storage.local.get('lastSeenVersion')).lastSeenVersion"),
                lambda v: v == version(b))
    assert seen == version(b)
    popup.js("document.getElementById('whats-new-dismiss').click()")
    assert popup.js(WHATS_NEW)['hidden'] is True
    popup.close()
    assert poll(lambda: popup.closed())
    assert b.popup().js(WHATS_NEW)['hidden'] is True


def test_not_shown_without_an_update(b):
    # Install marks the running version seen; the suite's empty storage looks the same to the popup
    popup = b.popup()
    assert popup.js('return document.readyState') == 'complete'
    assert popup.js(WHATS_NEW)['hidden'] is True


def test_options_page_lists_the_releases(b):
    options = b.options()
    shown = poll(lambda: options.js("""
        return { hidden: document.getElementById('release-notes-section').hidden,
                 versions: [...document.querySelectorAll('#release-notes h3')].map(h => h.firstChild.textContent) }"""),
        lambda r: not r['hidden'])
    assert shown['versions'][0] == version(b), shown
