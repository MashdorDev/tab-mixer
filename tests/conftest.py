import shutil
import tempfile

import pytest

import helpers


def pytest_addoption(parser):
    parser.addoption('--youtube', action='store_true', help='also run the YouTube smoke test (needs network)')


@pytest.fixture(scope='session')
def browser():
    """One Firefox for the whole run with the test build installed as a temporary add-on."""
    site = helpers.start_site()
    build = tempfile.mkdtemp(prefix='tabmx-ext-')
    driver = None
    try:
        addon_id = helpers.build_extension(build)
        driver = helpers.start_firefox(addon_id, site.server_address[1])
        driver.install_web_extension(build, permanent=False)
        yield helpers.Browser(driver, site, addon_id)
    finally:
        if driver:
            driver.quit()
        site.shutdown()
        shutil.rmtree(build, ignore_errors=True)


@pytest.fixture
def b(browser):
    yield browser
    browser.cleanup()
