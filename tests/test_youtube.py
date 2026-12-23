"""Online smoke test, only with --youtube: the network may be blocked and YouTube changes under us."""
import pytest
from pytest import approx

from helpers import poll

VIDEO = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'


@pytest.fixture(autouse=True)
def online_only(pytestconfig):
    if not pytestconfig.getoption('--youtube'):
        pytest.skip('needs --youtube')


def test_youtube_video_gets_gain(b):
    tid = b.open_tab(VIDEO, audible=False)
    # Headless autoplay may not start the player on its own
    b.call("await browser.tabs.executeScript(args[0], { code: \"document.querySelector('video')?.play()\" })", tid)
    assert poll(lambda: b.tab(tid)['audible'], timeout=15), 'video never played'
    b.set(tid, gain=2)
    p = poll(lambda: b.probe(tid), lambda p: p['gain'] == 2 and p['routed'] >= 1, 10)
    assert p['gain'] == 2 and p['routed'] >= 1, p
    assert b.measure(tid)['ratio'] == approx(2, rel=0.1)
