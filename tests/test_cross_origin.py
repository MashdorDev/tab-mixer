"""Media from another origin can't go through Web Audio, so it gets element.volume instead."""
from pytest import approx

from helpers import poll

LIMITED = 'Volume only, can only go down'


def test_cross_origin_media_falls_back_to_element_volume(b):
    tid = b.open_tab('cross.html', 'Cross tone')
    b.set(tid, gain=0.5)
    p = poll(lambda: b.probe(tid), lambda p: p['volumes'] == [0.5])
    assert p['volumes'] == [0.5] and p['routed'] == 0 and 'cross-origin' in p['reported'], p
    # A boost can't go past the element's own maximum
    b.set(tid, gain=2)
    p = poll(lambda: b.probe(tid), lambda p: p['volumes'] == [1])
    assert p['volumes'] == [1] and p['routed'] == 0, p


def test_cross_origin_row_shows_limited_status(b):
    b.open_tab('cross.html', 'Cross row')
    popup = b.popup()
    row = popup.row('Cross row', lambda r: r and r['status'] == LIMITED)
    assert row['status'] == LIMITED and row['warn'] and row['statusTitle'] == 'Media from another site', row
    # The slider keeps its full range for any same-origin media in the tab
    assert row['gainMax'] == '5' and not row['controlsDisabled'], row


def test_same_origin_row_has_no_limited_status(b):
    b.open_tab('tone.html', 'Same row')
    row = b.popup().row('Same row', lambda r: r and r['status'])
    assert row['status'] == 'Default' and not row['unavailable'], row


def test_page_volume_change_keeps_the_gain_on_top(b):
    tid = b.open_tab('cross.html', 'Cross volume')
    b.set(tid, gain=0.5)
    assert poll(lambda: b.probe(tid)['volumes'], lambda v: v == [0.5]) == [0.5]
    b.call("await browser.tabs.executeScript(args[0], { code: \"document.querySelector('audio').wrappedJSObject.volume = 0.6\" })", tid)
    assert poll(lambda: b.probe(tid)['volumes'], lambda v: v == [approx(0.3)]) == [approx(0.3)]
