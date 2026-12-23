"""Per-site memory, the default gain, excluded sites and protected (DRM) media."""
from pytest import approx

from helpers import ROW, poll

# Shortcuts step the gain along powers of 1.25; the first stop above 2x
STEP_ABOVE_2 = 1.25 ** 4


def test_remembered_site_starts_new_tabs_and_a_shortcut_wins_after_reload(b):
    first = b.open_tab('tone.html', 'Remembered tone')
    b.set(first, gain=2)
    b.send({'type': 'remember', 'tabId': first})
    assert poll(lambda: b.send({'type': 'prefs'})['sites'], lambda s: '127.0.0.1' in s) == {
        '127.0.0.1': {'gain': 2, 'pan': 0, 'mono': False, 'flip': False}}
    tid = b.open_tab('tone.html', 'Second tone')
    b.wait_gain(tid, 2)
    assert b.state(tid)['own'] is False
    b.shortcut(tid, 'volume-up')
    state = poll(lambda: b.state(tid), lambda s: s['gain'] == approx(STEP_ABOVE_2))
    assert state['gain'] == approx(STEP_ABOVE_2) and state['own'] is True, state
    b.reload(tid)
    b.wait_gain(tid, approx(STEP_ABOVE_2))
    assert b.measure(tid)['ratio'] == approx(STEP_ABOVE_2, rel=0.05)
    # The site's memory is still 2x for the next tab
    assert b.send({'type': 'prefs'})['sites']['127.0.0.1']['gain'] == 2
    b.wait_gain(b.open_tab('tone.html', 'Third tone'), 2)


def test_default_gain_applies_where_nothing_is_remembered(b):
    b.storage(defaultGain=0.5)
    tid = b.open_tab('tone.html', 'Default gain tone')
    b.wait_gain(tid, 0.5)
    assert b.measure(tid)['ratio'] == approx(0.5, rel=0.05)
    # A remembered site beats the default gain
    other = b.open_tab(b.url('tone.html', 'Localhost tone', host='localhost'))
    b.wait_gain(other, 0.5)
    b.set(other, gain=3)
    b.send({'type': 'remember', 'tabId': other})
    b.wait_gain(b.open_tab(b.url('tone.html', 'Next localhost tone', host='localhost')), 3)


def test_excluded_site_is_left_alone(b):
    b.send({'type': 'exclude', 'host': 'localhost', 'note': 'Has its own mixer'})
    tid = b.open_tab(b.url('tone.html', 'Excluded tone', host='localhost'))
    row = b.popup().row('Excluded tone', lambda r: r and r['status'].startswith('Excluded'))
    assert row['status'] == 'Excluded: Has its own mixer' and row['controlsDisabled'], row
    # A set that still arrives, from a popup opened before the exclusion, never reaches the page
    seq = b.set(tid, gain=3)['seq']
    p = poll(lambda: b.probe(tid), lambda p: p['settings']['seq'] >= seq)
    assert p['settings']['excluded'] is True and p['settings']['gain'] == 1, p
    # Tracked so including the site finds it, but never routed or reported
    assert p['ctx'] is None and p['known'] == 1 and p['volumes'] == [1] and p['reported'] == [], p
    # Back in: the tab gets the gain it was set to
    b.send({'type': 'include', 'host': 'localhost'})
    b.wait_gain(tid, 3)


def test_excluding_a_changed_tab_turns_its_settings_neutral(b):
    tid = b.open_tab(b.url('tone.html', 'Changed then excluded', host='localhost'))
    b.set(tid, gain=2, pan=0.5)
    b.wait_gain(tid, 2)
    b.send({'type': 'exclude', 'tabId': tid, 'note': ''})
    p = poll(lambda: b.probe(tid), lambda p: p['settings'].get('excluded'))
    assert p['gain'] == 1 and p['settings']['pan'] == 0, p
    assert b.measure(tid)['ratio'] == approx(1, rel=0.05)
    # The row shows what the page plays at, not the settings the tab keeps for when the site is included again
    popup = b.popup()
    row = popup.row('Changed then excluded', lambda r: r and r['status'])
    assert row['status'] == 'Excluded: Tab Mixer leaves this site alone', row
    assert (row['gain'], row['pos'], row['pan'], row['controlsDisabled']) == ('1.00', 0.5, '0.00', True), row
    way_back = popup.js(ROW + "const x = li.querySelector('.element-exclude'); return [x.textContent, x.disabled, x.hidden]",
                        'Changed then excluded')
    assert way_back == ['Use Tab Mixer here', False, False], way_back
    b.send({'type': 'include', 'host': 'localhost'})
    b.wait_gain(tid, 2)
    row = popup.row('Changed then excluded', lambda r: r['gain'] == '2.00' and not r['controlsDisabled'])
    assert (row['gain'], row['pan'], row['status']) == ('2.00', '0.50', 'Boosting'), row


def test_clear_key_protected_media_plays_with_volume_only(b):
    tid = b.open_tab('protected.html', 'Protected tone')
    assert b.tab(tid)['title'] == 'Protected tone'
    b.set(tid, gain=0.5)
    p = poll(lambda: b.probe(tid), lambda p: p['volumes'] == [0.5])
    assert p['volumes'] == [0.5] and p['routed'] == 0 and 'protected' in p['reported'], p
    b.set(tid, gain=3)
    p = poll(lambda: b.probe(tid), lambda p: p['volumes'] == [1])
    assert p['volumes'] == [1] and p['routed'] == 0, p
    # Still playing: encrypted media routed through Web Audio would have gone silent
    assert b.tab(tid)['audible']
    row = b.popup().row('Protected tone', lambda r: r and r['status'].startswith('Protected'))
    assert row['status'] == 'Protected video, can only go down' and row['warn'], row
    assert row['statusTitle'] == 'Protected video', row
