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


def test_a_long_note_leaves_two_tab_rows(b):
    # Every release's highlights at once, with more tabs than the popup fits
    b.storage(lastSeenVersion='1.0.0')
    for i in range(6):
        b.open_tab('tone.html', f'Tone {i}')
    popup = b.popup()
    poll(lambda: popup.js("return document.querySelectorAll('#elements-list li').length"), lambda n: n >= 6)
    poll(lambda: popup.js(WHATS_NEW), lambda n: not n['hidden'])
    sizes = popup.js("""
        const height = selector => document.querySelector(selector).getBoundingClientRect().height
        return { body: height('body'), list: height('#elements-list'), row: height('#elements-list li') }""")
    assert sizes['body'] <= 600 and sizes['list'] >= 2 * sizes['row'], sizes
