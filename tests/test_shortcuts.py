"""Keyboard shortcuts for the current tab, fired through the key elements Firefox builds for them."""
from pytest import approx

from helpers import poll

COMMANDS = {'volume-up': 'Up', 'volume-down': 'Down', 'mute': 'M', 'reset': '0'}


def test_bindings_suit_the_platform(b):
    os = b.call('return (await browser.runtime.getPlatformInfo()).os')
    # Option+Shift selects text and types characters on macOS
    modifier = 'MacCtrl+Shift+' if os == 'mac' else 'Alt+Shift+'
    shortcuts = {c['name']: c['shortcut'] for c in b.call('return await browser.commands.getAll()')}
    assert shortcuts == {name: modifier + key for name, key in COMMANDS.items()}


def gain_after(b, tid, command, gain):
    b.shortcut(tid, command)
    return poll(lambda: b.state(tid)['gain'], lambda g: g == approx(gain))


def test_steps_mute_and_reset(b):
    tid = b.open_tab('tone.html', 'Shortcut tone')
    assert gain_after(b, tid, 'volume-up', 1.25) == approx(1.25)
    assert poll(lambda: b.badge(tid), lambda t: t == '1.3x') == '1.3x'
    b.wait_gain(tid, 1.25)
    assert b.measure(tid)['ratio'] == approx(1.25, rel=0.05)
    # Down across 1x stops on it
    assert gain_after(b, tid, 'volume-down', 1) == approx(1)
    assert gain_after(b, tid, 'volume-down', 0.8) == approx(0.8)
    assert gain_after(b, tid, 'mute', 0) == 0
    assert poll(lambda: b.badge(tid), lambda t: t == 'Mute') == 'Mute'
    # Mute again brings back the gain from before
    assert gain_after(b, tid, 'mute', 0.8) == approx(0.8)
    b.set(tid, pan=0.5, flip=True)
    b.shortcut(tid, 'reset')
    state = poll(lambda: b.state(tid), lambda s: s['gain'] == 1 and s['pan'] == 0 and not s['flip'])
    assert (state['gain'], state['pan'], state['flip'], state['own']) == (1, 0, False, True), state


def test_page_without_content_script_is_untouched(b):
    tid = b.open_privileged('about:addons')
    b.shortcut(tid, 'volume-up')
    assert poll(lambda: b.badge(tid), lambda t: t == 'n/a') == 'n/a'
    assert b.state(tid)['gain'] == 1


def test_excluded_site_is_untouched(b):
    b.send({'type': 'exclude', 'host': 'localhost', 'note': ''})
    tid = b.open_tab(b.url('tone.html', 'Excluded shortcut', host='localhost'))
    b.shortcut(tid, 'volume-up')
    assert poll(lambda: b.badge(tid), lambda t: t == 'Off') == 'Off'
    b.send({'type': 'include', 'host': 'localhost'})
    state = b.state(tid)
    assert state['gain'] == 1 and not state['own'], state


def test_options_page_lists_the_bindings_by_key_names(b):
    os = b.call('return (await browser.runtime.getPlatformInfo()).os')
    keys = b.options().js("return [...document.querySelectorAll('#shortcuts kbd')].map(k => k.textContent)")
    modifier = 'Control+Shift+' if os == 'mac' else 'Alt+Shift+'
    assert keys == [modifier + key for key in COMMANDS.values()]
