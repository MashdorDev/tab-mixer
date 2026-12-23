"""The promo video, for capture.py --only=video: one scene with the real extension, captured frame by frame.

Each frame is a window snapshot with the popup and a drawn pointer, held for as long as the scene
says, so the timing doesn't depend on how fast the machine captures. The captions are rendered from
store/src/caption.html into a band under the window, and store/src/video-end.html closes it. ffmpeg
stitches them into store/promo-video.mp4 (H.264, 1280x720) and takes the poster from it. Silent: the
pages play the suite's test tone, which isn't recorded.
"""
import os
import shutil
import subprocess
import time

import helpers
from capture import RADIO, RAW, STORE, VIDEO_SIZE, WATCH, Popup, scroll_options, site

FPS = 30
# One captured frame per step of a pointer move, a drag or a scroll
STEP = 1 / 15
END_CARD = 3.0


class Recorder:
    def __init__(self, c):
        self.c = c
        self.dir = os.path.join(RAW, 'video')
        shutil.rmtree(self.dir, ignore_errors=True)
        os.makedirs(self.dir)
        self.frames = []  # (png, seconds, caption)
        self.caption = None
        self.cursor = (VIDEO_SIZE[0] / 2, VIDEO_SIZE[1] * 0.62)
        self.tid = None
        self.poster = None

    def time(self):
        return sum(seconds for _, seconds, _ in self.frames)

    def frame(self, seconds, pressed=False, popup=None):
        png = self.c.snapshot(self.tid, [*self.cursor, pressed], popup)
        path = os.path.join(self.dir, f'{len(self.frames):04}.png')
        with open(path, 'wb') as f:
            f.write(png)
        self.frames.append((path, seconds, self.caption))

    def move(self, to, seconds=0.5, popup=None):
        start = self.cursor
        n = max(2, round(seconds / STEP))
        for i in range(1, n + 1):
            t = i / n
            ease = t * t * (3 - 2 * t)
            self.cursor = (start[0] + (to[0] - start[0]) * ease, start[1] + (to[1] - start[1]) * ease)
            self.frame(STEP, popup=popup)

    def click(self, popup=None):
        self.frame(0.15, pressed=True, popup=popup)


def record(c):
    b = c.b
    r = Recorder(c)
    win, (watch, radio) = c.window([site('watch'), site('radio')], VIDEO_SIZE)
    r.tid = watch
    button = c.geometry(watch)['button']

    r.caption = 'A mix plays in this tab and a radio stream in the next one'
    r.frame(2.6)

    r.caption = 'Tab Mixer lists every tab that is playing sound'
    r.move(button, 0.7)
    r.click()
    p = Popup(b, win)
    p.wait_status(WATCH, 'Default')
    p.wait_status(RADIO, 'Default')
    r.frame(2.2, popup=True)
    origin = c.geometry(watch)['popup']

    def at(title, selector):
        x, y, left, width = p.rect(title, selector)
        return (origin[0] + x, origin[1] + y), origin[0] + left, width

    def thumb(title, pos):
        (_, y), left, width = at(title, '.element-gain')
        # The thumb is 16px wide and its centre travels the rest of the track
        return (left + 8 + pos * (width - 16), y)

    def drag(title, to, steps=14):
        start = p.row(title)['pos']
        r.move(thumb(title, start), popup=True)
        r.click(popup=True)
        for i in range(1, steps + 1):
            pos = start + (to - start) * i / steps
            p.drag_gain(title, [pos])
            r.cursor = thumb(title, pos)
            r.frame(STEP, pressed=True, popup=True)

    r.caption = 'Turn the radio down from here, without switching to its tab'
    drag(RADIO, 0.2)
    p.wait_status(RADIO, 'Adjusted')
    r.frame(1.8, popup=True)

    r.caption = 'Boost a quiet tab up to 5x, or up to 50x with a higher ceiling in Settings'
    drag(WATCH, 0.8)
    p.wait_status(WATCH, 'Boosting')
    r.poster = r.time() + 0.5
    r.frame(1.8, popup=True)

    r.caption = 'Alt+Shift+Up (Control+Shift+Up on a Mac) steps the gain, shown on the icon'
    r.move((VIDEO_SIZE[0] * 0.4, VIDEO_SIZE[1] * 0.55), popup=True)
    r.click(popup=True)
    p.close()
    r.frame(0.6, popup=False)
    b.shortcut(watch, 'volume-up')
    r.frame(2.2, popup=False)

    r.caption = 'Click a tab in the list to go to it'
    r.move(button)
    r.click()
    p = Popup(b, win)
    p.wait_status(RADIO, 'Adjusted')
    r.frame(0.8, popup=True)
    label, _, _ = at(RADIO, '.element-label')
    r.move(label, popup=True)
    r.click(popup=True)
    p.click_go(RADIO)
    active = helpers.poll(lambda: b.tab(radio)['active'])
    assert active is True, active
    r.frame(2.2, popup=False)

    r.caption = 'Settings: the gain ceiling, clipping, remembered sites and sites left alone'
    for tid in (watch, radio):
        b.send({'type': 'remember', 'tabId': tid})
    b.send({'type': 'exclude', 'host': 'films.example', 'note': 'Protected video'})
    b.send({'type': 'exclude', 'host': 'meet.example', 'note': 'Video calls'})
    r.move(button)
    r.click()
    p = Popup(b, win)
    r.frame(0.6, popup=True)
    settings = p.js("const r = document.getElementById('settings').getBoundingClientRect();"
                    'return [r.x + r.width / 2, r.y + r.height / 2]')
    r.move((origin[0] + settings[0], origin[1] + settings[1]), popup=True)
    r.click(popup=True)
    p.js("document.getElementById('settings').click()")
    tid = helpers.poll(lambda: b.call(
        "return (await browser.tabs.query({ windowId: args[0], url: 'about:addons' }))[0]?.id", win))
    assert isinstance(tid, int), tid
    r.tid = tid
    r.cursor = (VIDEO_SIZE[0] * 0.82, VIDEO_SIZE[1] * 0.7)
    b.wait_loaded(tid, False)
    time.sleep(1.5)
    scroll_options(c, tid, 0, 0)
    r.frame(1.2, popup=False)
    for i in range(1, 13):
        scroll_options(c, tid, 30, i / 12)
        r.frame(STEP)
    r.frame(2.6)

    return encode(c, r)


def concat(entries, path):
    """An ffmpeg concat list; the last file is listed twice so its duration counts."""
    with open(path, 'w') as f:
        for png, seconds in entries:
            f.write(f"file '{png}'\nduration {seconds:.4f}\n")
        f.write(f"file '{entries[-1][0]}'\n")
    return path


def encode(c, r):
    captions = []
    for _, seconds, caption in r.frames:
        if captions and captions[-1][0] == caption:
            captions[-1][1] += seconds
        else:
            captions.append([caption, seconds])
    bands = []
    for i, (caption, seconds) in enumerate(captions):
        bands.append((c.render('caption.html', {'text': caption}, (VIDEO_SIZE[0], 72),
                               os.path.join(r.dir, f'caption-{i}.png')), seconds))
    end = c.render('video-end.html', {}, (1280, 720), os.path.join(r.dir, 'end.png'))
    out = os.path.join(STORE, 'promo-video.mp4')
    subprocess.run([
        'ffmpeg', '-y', '-v', 'error',
        '-f', 'concat', '-safe', '0', '-i', concat([(png, s) for png, s, _ in r.frames], os.path.join(r.dir, 'frames.txt')),
        '-f', 'concat', '-safe', '0', '-i', concat(bands, os.path.join(r.dir, 'captions.txt')),
        '-loop', '1', '-t', str(END_CARD), '-i', end,
        '-filter_complex',
        f'[0][1]vstack,fps={FPS},format=yuv420p,setsar=1[m];[2]fps={FPS},format=yuv420p,setsar=1[e];'
        '[m][e]concat=n=2:v=1:a=0[v]',
        '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-tune', 'stillimage',
        '-movflags', '+faststart', out,
    ], check=True)
    poster = os.path.join(STORE, 'promo-video-poster.jpg')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-ss', f'{r.poster:.2f}', '-i', out,
                    '-frames:v', '1', '-q:v', '3', poster], check=True)
    return f'{out} ({r.time() + END_CARD:.1f} s), {poster}'
