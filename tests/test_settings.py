"""The options page's gain settings: the ceiling and Prevent clipping."""
from pytest import approx

from helpers import TONE_PEAK, poll


def test_ceiling_goes_to_50_and_clamps_tabs_when_lowered(b):
    tid = b.open_tab('tone.html', 'Ceiling tone')
    popup = b.popup()
    options = b.options()
    options.click('.presets button[data-max="50"]')
    assert poll(lambda: popup.row('Ceiling tone')['gainMax'], lambda m: m == '50') == '50'
    # The row takes the new ceiling before the background does
    assert poll(lambda: b.send({'type': 'prefs'})['maxGain'], lambda m: m == 50) == 50
    popup.type_gain('Ceiling tone', 40)
    b.wait_gain(tid, 40)
    assert b.state(tid)['gain'] == 40
    options.click('.presets button[data-max="5"]')
    b.wait_gain(tid, 5)
    assert b.state(tid)['gain'] == 5
    row = popup.row('Ceiling tone')
    assert row['gain'] == '5.00' and row['gainMax'] == '5' and row['pos'] == 1, row


def test_ceiling_field_stays_between_1_and_50(b):
    options = b.options()
    options.set_number('max-gain', 80)
    assert poll(lambda: b.send({'type': 'prefs'})['maxGain'], lambda m: m == 50) == 50
    options.set_number('max-gain', 0.5)
    assert poll(lambda: b.send({'type': 'prefs'})['maxGain'], lambda m: m == 1) == 1


def test_background_clamps_a_set_above_the_ceiling(b):
    tid = b.open_tab('tone.html', 'Clamped tone')
    b.storage(maxGain=50)
    assert poll(lambda: b.send({'type': 'prefs'})['maxGain'], lambda m: m == 50) == 50
    assert b.set(tid, gain=100)['gain'] == 50


def test_prevent_clipping_holds_the_peak(b):
    tid = b.open_tab('tone.html', 'Loud tone')
    b.storage(maxGain=10)
    b.set(tid, gain=8)
    b.wait_gain(tid, 8)
    # 8x a 0.25 peak would be 2.0
    assert b.measure(tid)['peak'] < 1.1
    options = b.options()
    options.click('#limiter')
    assert poll(lambda: b.send({'type': 'prefs'})['limiter'], lambda on: on is False) is False
    peak = poll(lambda: b.measure(tid)['peak'], lambda p: p > 1.8)
    assert peak == approx(8 * TONE_PEAK, rel=0.05)
    options.click('#limiter')
    assert poll(lambda: b.measure(tid)['peak'], lambda p: p < 1.1) < 1.1


def test_prevent_clipping_keeps_50x_under_full_scale(b):
    tid = b.open_tab('tone.html', 'Fifty tone')
    b.storage(maxGain=50)
    assert poll(lambda: b.send({'type': 'prefs'})['maxGain'], lambda m: m == 50) == 50
    b.set(tid, gain=50)
    b.wait_gain(tid, 50)
    m = b.measure(tid, 1000)
    # The limiter alone lets about 1.09 through; the soft clipper after it rounds that off below 1
    assert max(m['peak'], m['left'], m['right']) <= 1.0, m
