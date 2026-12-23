"""Gain on the tab's Web Audio graph, measured as output RMS over input RMS."""
from pytest import approx

from helpers import poll


def test_background_tab_keeps_gain_after_popup_closes(b):
    tid = b.open_tab('tone.html', 'Background tone')
    popup = b.popup()
    popup.type_gain('Background tone', 3)
    popup.close()
    b.wait_gain(tid, 3)
    assert b.tab(tid)['active'] is False
    assert b.measure(tid)['ratio'] == approx(3, rel=0.05)


def test_gain_below_one(b):
    tid = b.open_tab('tone.html', 'Quiet tone')
    b.set(tid, gain=0.4)
    b.wait_gain(tid, approx(0.4))
    assert b.measure(tid)['ratio'] == approx(0.4, rel=0.05)


def test_reload_keeps_gain(b):
    tid = b.open_tab('tone.html', 'Reloaded tone')
    b.set(tid, gain=2)
    b.wait_gain(tid, 2)
    b.reload(tid)
    b.wait_gain(tid, 2)
    assert b.measure(tid)['ratio'] == approx(2, rel=0.05)


def test_rapid_slider_changes_end_on_last_value(b):
    tid = b.open_tab('tone.html', 'Dragged tone')
    popup = b.popup()
    # Up and down across both halves of the scale, ending at 0.3, which is 0.6x
    positions = [i / 40 for i in range(41)] + [1 - i / 40 for i in range(41)] + [0.3]
    popup.drag_gain('Dragged tone', positions)
    assert popup.row('Dragged tone')['gain'] == '0.60'
    assert poll(lambda: b.state(tid)['gain'], lambda g: g == 0.6) == 0.6
    b.wait_gain(tid, approx(0.6))
    # Nothing late lands after the last value
    assert b.measure(tid)['ratio'] == approx(0.6, rel=0.05)
    assert b.state(tid)['gain'] == 0.6


def test_media_in_closed_shadow_root_gets_gain(b):
    tid = b.open_tab('shadow.html', 'Shadow tone')
    b.set(tid, gain=2)
    b.wait_gain(tid, 2)
    assert b.measure(tid)['ratio'] == approx(2, rel=0.05)


def test_page_without_media_gets_no_audio_context(b):
    tid = b.open_tab('nomedia.html', 'Silent page', audible=False)
    b.set(tid, gain=2)
    p = poll(lambda: b.probe(tid), lambda p: p['settings']['gain'] == 2)
    assert p['settings']['gain'] == 2 and p['ctx'] is None and p['known'] == 0, p
