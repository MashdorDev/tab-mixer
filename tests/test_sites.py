"""Per-site memory, the default gain, excluded sites and protected (DRM) media."""
import time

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
    popup = b.popup()
    row = popup.row('Excluded tone', lambda r: r and r['status'].startswith('Excluded'))
    assert row['status'] == 'Excluded: Has its own mixer' and row['controlsDisabled'], row
    # A set that still arrives, from a popup opened before the exclusion, never reaches the page
    seq = b.set(tid, gain=3)['seq']
    p = poll(lambda: b.probe(tid), lambda p: p['settings']['seq'] >= seq)
    assert p['settings']['excluded'] is True and p['settings']['gain'] == 1, p
    # Tracked so including the site finds it, but never routed or reported
    assert p['ctx'] is None and p['known'] == 1 and p['volumes'] == [1] and p['reported'] == [], p
    # The page's scripts only ever saw its own media functions
    assert p['untouched'] is True, p
    # Back in without a reload: the page may have captured its media unseen, so volume only
    b.send({'type': 'include', 'host': 'localhost'})
    b.set(tid, gain=0.5)
    p = poll(lambda: b.probe(tid), lambda p: p['volumes'] == [0.5])
    assert p['volumes'] == [0.5] and p['routed'] == 0 and p['reported'] == ['untracked'], p
    row = popup.row('Excluded tone', lambda r: r and r['status'].startswith('Volume'))
    assert row['statusTitle'] == 'Excluded when the page loaded: reload the tab to boost it', row
    # After a reload the tab gets the gain it was set to
    b.set(tid, gain=3)
    b.reload(tid)
    assert b.wait_gain(tid, 3)['untouched'] is False


def test_only_excluded_sites_get_their_own_media_functions_back(b):
    b.send({'type': 'exclude', 'host': 'localhost', 'note': ''})
    excluded = b.open_tab(b.url('tone.html', 'Excluded page', host='localhost'))
    normal = b.open_tab('tone.html', 'Normal page')
    assert b.probe(excluded)['untouched'] is True
    assert b.probe(normal)['untouched'] is False
    # Removing the exclusion takes the registration with it
    b.send({'type': 'include', 'host': 'localhost'})
    b.reload(excluded)
    assert poll(lambda: b.probe(excluded))['untouched'] is False


def test_a_wildcard_entry_leaves_the_other_excluded_sites_their_media_functions(b):
    # Saved as typed by 1.9.0's options page; a * fails every match pattern registered with it
    b.send({'type': 'exclude', 'host': '*.example.com', 'note': ''})
    b.send({'type': 'exclude', 'host': 'localhost', 'note': ''})
    tid = b.open_tab(b.url('tone.html', 'Excluded next to a wildcard', host='localhost'))
    assert poll(lambda: b.probe(tid))['untouched'] is True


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


def switch_to_protected(b, tid, title):
    """Moves protected-late.html's element from the clear tone to Clear Key media; the title says how it went."""
    # A reload keeps the hash, so each switch gets a new one
    url = b.tab(tid)['url'].split('#')[0]
    b.call('await browser.tabs.update(args[0], { url: args[1] })', tid, f'{url}#encrypt-{time.monotonic()}')
    return poll(lambda: b.tab(tid)['title'], lambda t: t != title, 15)


def test_media_on_a_page_with_media_keys_stays_off_web_audio(b):
    # Players set up for DRM make their MediaKeys before anything plays, and may attach them to any media later
    tid = b.open_tab('protected-late.html?keys=early&title=Keys+early')
    b.set(tid, gain=0.5)
    p = poll(lambda: b.probe(tid), lambda p: p['volumes'] == [0.5])
    assert p['volumes'] == [0.5] and p['routed'] == 0 and p['reported'] == ['protected'], p
    assert switch_to_protected(b, tid, 'Keys early') == 'Encrypted Keys early'
    assert poll(lambda: b.tab(tid)['audible']), 'protected media went silent'
    assert b.probe(tid)['volumes'] == [0.5]


def test_keys_after_routing_are_held_back_after_a_reload(b):
    tid = b.open_tab('protected-late.html?title=Keys+late')
    b.set(tid, gain=2)
    b.wait_gain(tid, 2)
    # Firefox refuses keys to media that ever went through Web Audio, and nothing takes it back out
    assert switch_to_protected(b, tid, 'Keys late') == 'Failed Keys late: NotSupportedError'
    p = poll(lambda: b.probe(tid), lambda p: 'keys-late' in p['reported'])
    assert 'keys-late' in p['reported'], p
    popup = b.popup()
    row = popup.row('Failed Keys late: NotSupportedError', lambda r: r and r['status'].startswith('Reload'))
    assert row['status'] == 'Reload the tab to play its protected video' and row['warn'], row
    popup.close()
    # The tab remembers its page uses DRM: after a reload nothing goes through Web Audio, and the switch works
    b.reload(tid)
    p = poll(lambda: b.probe(tid), lambda p: p['reported'] == ['protected'])
    assert p['routed'] == 0 and p['reported'] == ['protected'] and p['settings']['gain'] == 2, p
    assert switch_to_protected(b, tid, 'Keys late') == 'Encrypted Keys late'
    assert poll(lambda: b.tab(tid)['audible']), 'protected media went silent'
