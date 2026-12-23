"""The options page: site lists, the default gain, and the popup's way to it."""
from helpers import poll


def test_popup_footer_opens_the_options_page(b):
    popup = b.popup()
    assert popup.js("return document.getElementById('version').textContent") == \
        'v' + b.call('return browser.runtime.getManifest().version')
    popup.js("document.getElementById('settings').click()")
    tab = poll(lambda: b.call("return (await browser.tabs.query({ url: 'about:addons' }))[0] ?? null"))
    assert tab, 'about:addons did not open'
    b.tabs.append(tab['id'])
    assert poll(lambda: popup.closed())


def test_site_lists_follow_the_background(b):
    tid = b.open_tab(b.url('tone.html', 'Listed tone', host='localhost'))
    b.set(tid, gain=2, mono=True)
    b.send({'type': 'remember', 'tabId': tid})
    options = b.options()
    sites = poll(lambda: options.js(
        "return [...document.querySelectorAll('#sites-list li')].map(li => li.textContent)"), lambda s: s)
    assert sites == ['localhost2.00x, monoForget'], sites
    assert options.js("return document.getElementById('sites-empty').hidden") is True
    options.click('#sites-list button')
    assert poll(lambda: b.send({'type': 'prefs'})['sites'], lambda s: s == {}) == {}
    assert poll(lambda: options.js("return document.getElementById('sites-empty').hidden"), lambda h: h is False) is False


def test_excluding_a_typed_address(b):
    options = b.options()
    options.js("""
        document.getElementById('exclude-host').value = 'https://www.netflix.com/browse'
        document.getElementById('exclude-note').value = 'Own player'
        document.getElementById('exclude-add').requestSubmit()""")
    excluded = poll(lambda: b.send({'type': 'prefs'})['excluded'], lambda e: e)
    assert excluded == {'www.netflix.com': 'Own player'}, excluded
    note = poll(lambda: options.js("return document.querySelector('#excluded-list input')?.value"))
    assert note == 'Own player'
    options.click('#excluded-list button')
    assert poll(lambda: b.send({'type': 'prefs'})['excluded'], lambda e: e == {}) == {}


def test_a_typed_wildcard_saves_the_domain(b):
    options = b.options()
    options.js("""
        document.getElementById('exclude-host').value = '*.netflix.com'
        document.getElementById('exclude-add').requestSubmit()""")
    excluded = poll(lambda: b.send({'type': 'prefs'})['excluded'], lambda e: e)
    assert excluded == {'netflix.com': ''}, excluded


def test_default_gain_stays_under_the_ceiling(b):
    options = b.options()
    options.set_number('default-gain', 9)
    assert poll(lambda: b.send({'type': 'prefs'})['defaultGain'], lambda g: g == 5) == 5
    assert options.js("return document.getElementById('default-gain').value") == '5.00'
