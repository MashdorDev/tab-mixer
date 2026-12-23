"""The popup's rows: which tabs it can control and switching to a tab from its row."""
from helpers import ROW, poll


def test_about_addons_row_is_unavailable(b):
    tid = b.open_privileged('about:addons')
    # A changed setting lists a tab that isn't playing
    b.set(tid, pan=0.1)
    title = b.tab(tid)['title']
    row = b.popup().row(title, lambda r: r and r['unavailable'])
    assert row['unavailable'] and row['controlsDisabled'], row
    # Switching to the tab still works
    assert not row['goDisabled'], row


def test_page_without_media_row_is_available(b):
    tid = b.open_tab('nomedia.html', 'Quiet text', audible=False)
    b.set(tid, pan=0.1)
    # Waits out checkAvailable's answer, which comes after the first render
    row = b.popup().row('Quiet text', lambda r: r and r['unavailable'], 1)
    assert not row['unavailable'] and not row['controlsDisabled'] and row['limited'] is None, row


def test_clicking_a_row_focuses_its_tab_and_window(b):
    win, tid = b.open_window('tone.html', 'Other window tone')
    # Another tab in front of it in its window, and the main window focused
    b.open_tab('nomedia.html', 'Front', audible=False, window=win, active=True)
    b.call('await browser.windows.update(args[0], { focused: true })', b.main_window)
    assert b.tab(tid)['active'] is False
    popup = b.popup()
    popup.row('Other window tone')
    popup.click_go('Other window tone')
    tab = poll(lambda: b.tab(tid), lambda t: t['active'])
    assert tab['active'], tab
    focused = poll(lambda: b.call('return (await browser.windows.getLastFocused()).id'), lambda w: w == win)
    assert focused == win
    assert poll(popup.closed), 'popup stayed open'


def test_reset_puts_the_tab_back_to_default(b):
    tid = b.open_tab('tone.html', 'Reset tone')
    b.set(tid, gain=2, pan=0.5, mono=True, flip=True)
    b.wait_gain(tid, 2)
    popup = b.popup()
    popup.js(ROW + "li.querySelector('.element-reset').click()", 'Reset tone')
    state = poll(lambda: b.state(tid), lambda s: s['gain'] == 1 and s['pan'] == 0 and not s['mono'] and not s['flip'])
    assert (state['gain'], state['pan'], state['mono'], state['flip']) == (1, 0, False, False), state
    b.wait_gain(tid, 1)
    assert popup.row('Reset tone')['gain'] == '1.00'
