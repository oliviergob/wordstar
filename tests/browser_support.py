"""Use installed Edge locally or bundled Chromium in Linux CI."""
import os


def launch_browser(playwright, **kwargs):
    channel = os.environ.get('WORDDROP_BROWSER_CHANNEL', 'msedge')
    if channel != 'chromium':
        kwargs['channel'] = channel
    return playwright.chromium.launch(**kwargs)
