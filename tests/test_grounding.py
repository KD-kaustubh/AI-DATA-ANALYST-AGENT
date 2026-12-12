"""Tests for tracing answer figures back to the steps that produced them."""

from analyst.grounding import figure_sources


def test_names_every_step_whose_result_holds_the_figure():
    steps = [(1, {"rows": [{"x": 110}]}), (2, {"rows": [{"x": 110.0}]})]

    assert figure_sources(["110"], steps) == {"110": [1, 2]}


def test_leaves_out_figures_no_step_holds():
    steps = [(1, {"rows": [{"x": 110}]})]

    assert figure_sources(["110", "5"], steps) == {"110": [1]}


def test_allows_the_same_rounding_as_the_grounding_check():
    steps = [(3, {"rows": [{"mean": 209.15}]})]

    assert figure_sources(["209.2", "209"], steps) == {"209.2": [3], "209": [3]}


def test_reads_figures_written_with_thousands_separators():
    steps = [(1, {"rows": [{"revenue": 48210.0}]})]

    assert figure_sources(["48,210"], steps) == {"48,210": [1]}


# --------------------------------------------------------------------------
# dates are labels, not figures
# --------------------------------------------------------------------------

from analyst.grounding import check_grounding  # noqa: E402

MONTHLY = {"rows": [{"period": "2025-03", "revenue_sum": 97961.39}]}


def test_a_month_label_is_not_checked_as_a_figure():
    report = check_grounding("In 2025-03 revenue was 97,961.39.", [MONTHLY])

    assert report.checked == ["97,961.39"]
    assert report.is_grounded


def test_a_month_written_with_a_non_breaking_hyphen_is_still_a_label():
    report = check_grounding("2025‑03 ≈ $97,961.39", [MONTHLY])

    assert report.checked == ["97,961.39"]
    assert report.is_grounded


def test_full_dates_and_quarters_are_labels():
    report = check_grounding(
        "On 2025-03-14 and in 2025-Q1 sales hit 97,961.39.", [MONTHLY]
    )

    assert report.checked == ["97,961.39"]


def test_month_name_dates_are_labels():
    report = check_grounding(
        "In Mar 2025 sales hit 97,961.39, and in September 2025 about the same.",
        [MONTHLY],
    )

    assert report.checked == ["97,961.39"]
