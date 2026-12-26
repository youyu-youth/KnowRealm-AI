"""使用已安装的 Playwright/Chromium 验收固定 HTML，无 API 或模型调用。"""

import unittest
from typing import ClassVar, Literal

from desktop_acceptance_checks import (
    GeometryCheck,
    Status,
    assert_keyboard_order,
    inspect_appearance,
    inspect_geometry,
    summarize_checks,
)
from playwright.sync_api import Browser, Page, Playwright, expect, sync_playwright


class DesktopAcceptanceChecksTest(unittest.TestCase):
    playwright: ClassVar[Playwright]
    browser: ClassVar[Browser]
    page: Page

    @classmethod
    def setUpClass(cls) -> None:
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self) -> None:
        self.page = self.browser.new_page(viewport={"width": 720, "height": 480})
        self.addCleanup(self.page.close)

    def fixture(
        self, button_style: str = "", card_style: str = "", wrapper_style: str = ""
    ) -> None:
        self.page.set_content(f"""
            <style>* {{ box-sizing:border-box }} body {{ margin:0 }}
            #card {{ position:relative; width:600px; height:300px }}
            #retry {{ position:absolute; left:20px; top:20px; width:120px; height:40px;
                      border:0; padding:0; {button_style} }}</style>
            <button id="before">Before</button><div id="wrapper" style="{wrapper_style}">
            <section id="card" style="{card_style}"><button id="retry">Retry</button>
            <button id="accept">Accept</button></section></div>
            <script>window.actions=[]; for (const id of ['retry','accept'])
            document.getElementById(id).onclick=()=>window.actions.push(id);</script>
        """)

    def geometry(self) -> GeometryCheck:
        return inspect_geometry(self.page.locator("#retry"), self.page.locator("#card"))

    def test_normal_button_passes(self) -> None:
        self.fixture()
        self.assertEqual(self.geometry()["status"], "PASS")

    def test_ignored_appearance_request_does_not_pass(self) -> None:
        requested = {
            "theme": "LIGHT",
            "light_theme_id": "LIGHT_SAGE",
            "dark_theme_id": "DARK_DEFAULT",
            "language": "zh",
            "font_scale": "L",
        }
        persisted = {**requested, "light_theme_id": "LIGHT_DEFAULT", "font_scale": "M"}
        result = inspect_appearance(self.page, requested, persisted)
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("api:light_theme_id", result["violations"])
        self.assertIn("api:font_scale", result["violations"])
        self.assertEqual(summarize_checks([result["status"], "PASS"]), "FAIL")

    def appearance_fixture(self) -> dict[str, object]:
        self.page.set_content("""<html lang="zh-CN" data-theme="LIGHT_DEFAULT"
            class="light" style="font-size:16px"><body>外观检查</body></html>""")
        return {
            "theme": "LIGHT",
            "light_theme_id": "LIGHT_DEFAULT",
            "dark_theme_id": "DARK_INK",
            "language": "zh",
            "font_scale": "M",
        }

    def test_actual_appearance_matches_saved_preferences(self) -> None:
        cases = [
            ("LIGHT", "light", "LIGHT_DEFAULT", "zh", "zh-CN", "M", 16),
            ("DARK", "dark", "DARK_INK", "en", "en-US", "L", 18),
            ("LIGHT", "light", "LIGHT_SAGE", "zh", "zh-CN", "S", 15),
        ]
        for mode, css_class, theme_id, language, html_lang, scale, pixels in cases:
            with self.subTest(mode=mode, scale=scale):
                requested = self.appearance_fixture()
                requested.update(theme=mode, language=language, font_scale=scale)
                requested["dark_theme_id" if mode == "DARK" else "light_theme_id"] = theme_id
                self.page.set_content(
                    f'<html lang="{html_lang}" data-theme="{theme_id}" '
                    f'class="{css_class}" style="font-size:{pixels}px"><body>Test</body></html>'
                )
                before = self.page.content()
                result = inspect_appearance(self.page, requested, requested)
                self.assertEqual(result["status"], "PASS", result)
                self.assertEqual(result["observed"]["font_px"], pixels)
                self.assertEqual(self.page.content(), before)

    def test_invalid_or_misspelled_request_fails(self) -> None:
        requested = self.appearance_fixture()
        cases: list[dict[str, object]] = [
            {"light_theme": "LIGHT_SAGE", "font_size": "L"},
            {**requested, "light_theme": "LIGHT_SAGE"},
            {**requested, "font_scale": "XL"},
            {**requested, "language": None},
            {**requested, "theme": "UNKNOWN"},
        ]
        for invalid in cases:
            with self.subTest(request=invalid):
                result = inspect_appearance(self.page, invalid, requested)
                self.assertEqual(result["status"], "FAIL")
                self.assertTrue(any(value.startswith("request:") for value in result["violations"]))
        result = inspect_appearance(self.page, requested, {})
        self.assertIn("api:font_scale", result["violations"])

    def test_correct_api_with_wrong_dom_fails(self) -> None:
        cases = [
            ("document.documentElement.dataset.theme = 'LIGHT_SAGE'", "theme"),
            ("document.documentElement.lang = 'zh'", "language"),
            ("document.documentElement.style.fontSize = '18px'", "font_px"),
            ("document.documentElement.classList.add('dark')", "dark"),
            ("document.documentElement.classList.remove('light')", "light"),
        ]
        for mutation, field in cases:
            with self.subTest(field=field):
                requested = self.appearance_fixture()
                self.page.evaluate(mutation)
                result = inspect_appearance(self.page, requested, requested)
                self.assertEqual(result["status"], "FAIL")
                self.assertIn(f"dom:{field}", result["violations"])
                self.assertIn("appearance_timeout", result["violations"])

    def test_delayed_appearance_application_is_awaited(self) -> None:
        requested = self.appearance_fixture()
        requested["font_scale"] = "L"
        self.page.evaluate(
            "setTimeout(() => document.documentElement.style.fontSize = '18px', 100)"
        )
        result = inspect_appearance(self.page, requested, requested)
        self.assertEqual(result["status"], "PASS", result)

    def test_system_mode_uses_actual_browser_color_scheme(self) -> None:
        cases: list[tuple[Literal["dark", "light"], str, str]] = [
            ("dark", "DARK_INK", "dark"),
            ("light", "LIGHT_DEFAULT", "light"),
        ]
        for color_scheme, theme_id, css_class in cases:
            with self.subTest(color_scheme=color_scheme):
                requested = self.appearance_fixture()
                requested["theme"] = "SYSTEM"
                self.page.emulate_media(color_scheme=color_scheme)
                self.page.evaluate(
                    "([theme, css]) => { document.documentElement.dataset.theme = theme; "
                    "document.documentElement.className = css; }",
                    [theme_id, css_class],
                )
                result = inspect_appearance(self.page, requested, requested)
                self.assertEqual(result["status"], "PASS", result)
                self.assertEqual(result["observed"]["system_dark"], color_scheme == "dark")

    def test_horizontal_viewport_clipping_fails(self) -> None:
        self.fixture("left:680px")
        expect(self.page.locator("#retry")).to_be_visible()
        self.assertIn("viewport", self.geometry()["violations"])

    def test_vertical_viewport_clipping_fails(self) -> None:
        self.fixture("top:440px")
        self.assertIn("viewport", self.geometry()["violations"])

    def test_button_outside_card_fails_even_without_clipping(self) -> None:
        self.fixture("left:550px")
        result = self.geometry()
        self.assertNotIn("viewport", result["violations"])
        self.assertIn("container", result["violations"])

    def test_ancestor_clipping_fails_on_both_axes(self) -> None:
        for wrapper_style in ("width:100px;overflow:hidden", "height:35px;overflow:hidden"):
            with self.subTest(wrapper_style=wrapper_style):
                self.fixture(wrapper_style=wrapper_style)
                expect(self.page.locator("#retry")).to_be_visible()
                self.assertIn("ancestor:div#wrapper", self.geometry()["violations"])

    def test_scrollbar_and_border_are_not_visible_content(self) -> None:
        self.fixture(
            "left:0;width:120px", wrapper_style="width:122px;border:2px solid;overflow:auto"
        )
        self.assertIn("ancestor:div#wrapper", self.geometry()["violations"])

    def test_text_overflow_fails(self) -> None:
        self.fixture("width:15px;white-space:nowrap;overflow:hidden")
        self.assertIn("text_overflow", self.geometry()["violations"])

    def test_hidden_button_fails(self) -> None:
        self.fixture("visibility:hidden")
        self.assertIn("not_visible", self.geometry()["violations"])

    def test_unstable_layout_fails(self) -> None:
        self.fixture()
        self.page.evaluate("""() => {
            let left = 20;
            const move = () => {
                left = left === 20 ? 40 : 20;
                document.querySelector('#retry').style.left = left + 'px';
                requestAnimationFrame(move);
            };
            requestAnimationFrame(move);
        }""")
        self.assertIn("unstable_layout", self.geometry()["violations"])

    def test_programmatic_focus_does_not_prove_tab_reachability(self) -> None:
        self.fixture()
        retry = self.page.locator("#retry")
        retry.evaluate("e => e.tabIndex = -1")
        retry.focus()
        expect(retry).to_be_focused()
        with self.assertRaisesRegex(AssertionError, "未到达重试按钮"):
            assert_keyboard_order(
                self.page, self.page.locator("#before"), retry, self.page.locator("#accept")
            )

    def test_actual_tab_order_and_enter_actions(self) -> None:
        self.fixture()
        assert_keyboard_order(
            self.page,
            self.page.locator("#before"),
            self.page.locator("#retry"),
            self.page.locator("#accept"),
        )
        self.page.keyboard.press("Enter")
        self.page.keyboard.press("Tab")
        self.page.keyboard.press("Enter")
        self.assertEqual(self.page.evaluate("window.actions"), ["retry", "accept"])

    def test_only_complete_passes_summarize_as_pass(self) -> None:
        self.assertEqual(summarize_checks(["PASS", "PASS"]), "PASS")
        cases: list[list[Status]] = [[], ["PASS", "NOT_RUN"], ["PASS", "NOT_TRIGGERED"]]
        for values in cases:
            with self.subTest(values=values):
                self.assertEqual(summarize_checks(values), "NOT_RUN")
        self.assertEqual(summarize_checks(["FAIL", "NOT_RUN", "PASS"]), "FAIL")


if __name__ == "__main__":
    unittest.main()
