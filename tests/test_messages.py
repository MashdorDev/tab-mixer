"""Content-script messages from places with no sender.tab (GlitchTip issue 909): the popup itself, and the
content script Firefox runs in the about:blank the popup loads before popup.html."""
import time

from test_reporter import glitchtip_connects, grant

CONTENT_MESSAGES = [
    {'type': 'get'},
    {'type': 'limited', 'reason': 'cross-origin'},
    {'type': 'media', 'routed': True},
]

TABLESS_GETS = """
    const bg = await browser.runtime.getBackgroundPage()
    bg.tablessGets = []
    bg.browser.runtime.onMessage.addListener((msg, sender) => {
        if (msg.type === 'get' && !sender.tab) bg.tablessGets.push(sender.url)
    })"""


def test_content_messages_without_a_tab_dont_throw(b):
    b.call(TABLESS_GETS)
    # With consent on, an error in the background or a content script would go out as a report
    grant(b, True)
    try:
        popup = b.popup()
        assert popup.js('return popup.location.href').endswith('popup.html')
        for msg in CONTENT_MESSAGES:
            assert popup.js('return await popup.browser.runtime.sendMessage(args[0])', msg) is None, msg
        listed = b.send({'type': 'list'})
        assert listed['limited'] == {} and listed['media'] == {}, listed
        time.sleep(1.5)
        gets = b.call('return (await browser.runtime.getBackgroundPage()).tablessGets')
        assert 'about:blank' in gets, gets
        assert glitchtip_connects(b) == []
    finally:
        grant(b, False)
