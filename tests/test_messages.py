"""Content-script messages sent from the popup, which unlike a tab has no sender.tab (GlitchTip issue 909)."""
import time

from test_reporter import glitchtip_connects, grant

CONTENT_MESSAGES = [
    {'type': 'get'},
    {'type': 'limited', 'reason': 'cross-origin'},
    {'type': 'media', 'routed': True},
]


def test_content_messages_from_the_popup_dont_throw(b):
    # With consent on, an error in the background would go out as a report
    grant(b, True)
    try:
        popup = b.popup()
        sender = popup.js('return popup.location.href')
        assert sender.endswith('popup.html'), sender
        for msg in CONTENT_MESSAGES:
            assert popup.js('return await popup.browser.runtime.sendMessage(args[0])', msg) is None, msg
        listed = b.send({'type': 'list'})
        assert listed['limited'] == {} and listed['media'] == {}, listed
        time.sleep(1.5)
        assert glitchtip_connects(b) == []
    finally:
        grant(b, False)
