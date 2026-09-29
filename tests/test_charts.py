"""Tests for the chart builders.

Figures are built and inspected in memory. Nothing is displayed, and the one
test that writes a file writes it to pytest's temporary directory.
"""

from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd
import pytest
from matplotlib.figure import Figure

from analyst import (
    ColumnNotFoundError,
    InvalidOperationError,
    bar_chart,
    box_plot,
    correlation_heatmap,
    create_chart,
    figure_to_png_bytes,
    group_aggregate,
    histogram,
    line_chart,
    render_chart,
    scatter_plot,
)

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def test_bar_chart_draws_one_bar_per_row(analysis_frame: pd.DataFrame):
    figure = bar_chart(analysis_frame, "product", "revenue")

    assert isinstance(figure, Figure)
    assert len(figure.axes[0].patches) == 6


def test_line_chart_draws_a_line(analysis_frame: pd.DataFrame):
    figure = line_chart(analysis_frame, "product", "units")

    assert len(figure.axes[0].lines) == 1


def test_histogram_uses_the_requested_bins(analysis_frame: pd.DataFrame):
    figure = histogram(analysis_frame, "revenue", bins=4)

    assert len(figure.axes[0].patches) == 4


def test_scatter_plot_draws_the_points(analysis_frame: pd.DataFrame):
    figure = scatter_plot(analysis_frame, "units", "revenue")

    assert len(figure.axes[0].collections) == 1


def test_box_plot_handles_several_columns(analysis_frame: pd.DataFrame):
    figure = box_plot(analysis_frame, ["units", "revenue"])

    labels = [text.get_text() for text in figure.axes[0].get_xticklabels()]
    assert labels == ["units", "revenue"]


def test_box_plot_accepts_a_single_column(analysis_frame: pd.DataFrame):
    assert isinstance(box_plot(analysis_frame, "units"), Figure)


def test_correlation_heatmap_labels_every_column(analysis_frame: pd.DataFrame):
    figure = correlation_heatmap(analysis_frame)

    labels = [text.get_text() for text in figure.axes[0].get_yticklabels()]
    assert labels == ["units", "revenue"]


def test_titles_can_be_overridden(analysis_frame: pd.DataFrame):
    figure = bar_chart(analysis_frame, "region", "revenue", title="Sales by region")

    assert figure.axes[0].get_title() == "Sales by region"


def test_charts_accept_an_analysis_result(analysis_frame: pd.DataFrame):
    result = group_aggregate(analysis_frame, "region", {"revenue": "sum"})

    figure = bar_chart(result, "region", "revenue_sum")

    assert len(figure.axes[0].patches) == 3


def test_building_a_chart_opens_no_interactive_window(analysis_frame: pd.DataFrame):
    before = len(plt.get_fignums())

    bar_chart(analysis_frame, "region", "revenue")
    histogram(analysis_frame, "units")

    assert len(plt.get_fignums()) == before


def test_figure_converts_to_png_bytes(analysis_frame: pd.DataFrame):
    data = figure_to_png_bytes(scatter_plot(analysis_frame, "units", "revenue"))

    assert data.startswith(PNG_MAGIC)
    assert len(data) > 1000


def test_figure_can_be_saved_to_a_temporary_path(
    tmp_path: Path, analysis_frame: pd.DataFrame
):
    target = tmp_path / "chart.png"

    bar_chart(analysis_frame, "region", "revenue").savefig(target)

    assert target.exists()
    assert target.read_bytes().startswith(PNG_MAGIC)


@pytest.mark.parametrize(
    "build",
    [
        lambda frame: bar_chart(frame, "nope", "revenue"),
        lambda frame: line_chart(frame, "region", "nope"),
        lambda frame: histogram(frame, "nope"),
        lambda frame: scatter_plot(frame, "units", "nope"),
        lambda frame: box_plot(frame, ["nope"]),
    ],
)
def test_charts_report_an_unknown_column(analysis_frame: pd.DataFrame, build):
    with pytest.raises(ColumnNotFoundError):
        build(analysis_frame)


@pytest.mark.parametrize(
    "build",
    [
        lambda frame: bar_chart(frame, "region", "product"),
        lambda frame: histogram(frame, "region"),
        lambda frame: scatter_plot(frame, "region", "revenue"),
        lambda frame: box_plot(frame, ["region"]),
    ],
)
def test_charts_refuse_non_numeric_values(analysis_frame: pd.DataFrame, build):
    with pytest.raises(InvalidOperationError, match="Numeric column"):
        build(analysis_frame)


def test_charts_refuse_an_empty_dataset():
    with pytest.raises(InvalidOperationError, match="no data"):
        bar_chart(pd.DataFrame({"a": [], "b": []}), "a", "b")


def test_charts_refuse_something_that_is_not_a_dataset():
    with pytest.raises(InvalidOperationError, match="Expected a DataFrame"):
        bar_chart([1, 2, 3], "a", "b")


def test_histogram_rejects_a_bad_bin_count(analysis_frame: pd.DataFrame):
    with pytest.raises(InvalidOperationError, match="positive integer"):
        histogram(analysis_frame, "units", bins=0)


def test_box_plot_needs_at_least_one_column(analysis_frame: pd.DataFrame):
    with pytest.raises(InvalidOperationError):
        box_plot(analysis_frame, [])


def test_histogram_rejects_a_numeric_column_that_is_all_missing():
    frame = pd.DataFrame({"value": pd.Series([None, None], dtype="float64")})

    with pytest.raises(InvalidOperationError, match="no values"):
        histogram(frame, "value")


def test_histogram_rejects_an_untyped_all_missing_column():
    frame = pd.DataFrame({"value": [None, None], "other": [1, 2]})

    with pytest.raises(InvalidOperationError, match="Numeric column"):
        histogram(frame, "value")


# --------------------------------------------------------------------------
# the create_chart tool: plan a chart, return the numbers behind it
# --------------------------------------------------------------------------


def test_an_aggregated_bar_chart_returns_the_plotted_totals(analysis_frame):
    result = create_chart(analysis_frame, "bar", x="region", y="revenue", aggregation="sum")

    totals = {row["region"]: row["revenue_sum"] for row in result.rows}
    assert totals == {"North": 210.0, "South": 120.0, "West": 120.0}
    assert result.operation == "chart"
    assert result.metadata["chart"]["type"] == "bar"
    assert result.metadata["chart"]["title"] == "revenue_sum by region"


def test_counts_rows_per_category_without_a_y_column(analysis_frame):
    result = create_chart(analysis_frame, "bar", x="region", aggregation="count")

    counts = {row["region"]: row["count"] for row in result.rows}
    assert counts == {"North": 3, "South": 2, "West": 1}


def test_a_line_chart_over_time_buckets_by_period(analysis_frame):
    result = create_chart(
        analysis_frame, "line", x="sold_at", y="revenue", aggregation="sum", period="year"
    )

    totals = {row["period"]: row["revenue_sum"] for row in result.rows}
    assert totals == {"2024": 420.0, "2025": 30.0}


def test_a_period_chart_without_y_counts_rows(analysis_frame):
    result = create_chart(analysis_frame, "line", x="sold_at", period="month")

    assert {row["period"]: row["row_count"] for row in result.rows}["2024-01"] == 2


def test_a_histogram_returns_its_bin_counts(analysis_frame):
    result = create_chart(analysis_frame, "histogram", x="units", bins=3)

    assert len(result.rows) == 3
    assert sum(row["count"] for row in result.rows) == len(analysis_frame)
    assert result.rows[0]["bin_start"] == 3.0
    assert result.rows[-1]["bin_end"] == 12.0


def test_a_box_plot_returns_its_five_numbers(analysis_frame):
    row = create_chart(analysis_frame, "box", columns=["units"]).rows[0]

    assert row["column"] == "units"
    assert row["minimum"] == 3.0
    assert row["maximum"] == 12.0
    assert row["median"] == 7.5


def test_a_scatter_plot_returns_its_points(analysis_frame):
    result = create_chart(analysis_frame, "scatter", x="units", y="revenue")

    assert result.row_count == 6
    assert result.metadata["point_count"] == 6


def test_a_heatmap_returns_the_correlation_matrix(analysis_frame):
    result = create_chart(analysis_frame, "correlation_heatmap", columns=["units", "revenue"])

    assert result.rows[0]["revenue"] == pytest.approx(1.0)


def test_create_chart_never_touches_the_frame(analysis_frame):
    before = analysis_frame.copy(deep=True)

    create_chart(analysis_frame, "line", x="sold_at", y="revenue", aggregation="mean", period="month")

    assert analysis_frame.equals(before)


def test_create_chart_result_is_json_serialisable(analysis_frame):
    import json

    result = create_chart(analysis_frame, "bar", x="region", y="revenue", aggregation="mean")

    assert json.loads(json.dumps(result.to_dict()))["metadata"]["chart"]["type"] == "bar"


@pytest.mark.parametrize(
    "arguments, message",
    [
        ({"chart_type": "pie", "x": "region"}, "Unknown chart type"),
        ({"chart_type": "bar"}, "needs: x"),
        ({"chart_type": "bar", "x": "region"}, "needs: y"),
        ({"chart_type": "scatter", "x": "units"}, "needs: y"),
        ({"chart_type": "histogram"}, "needs: x"),
        ({"chart_type": "box"}, "needs `columns`"),
        ({"chart_type": "line", "x": "sold_at", "y": "revenue", "period": "month"}, "aggregation is needed"),
        ({"chart_type": "bar", "x": "region", "y": "revenue", "aggregation": "mode"}, "Unknown aggregation"),
        ({"chart_type": "histogram", "x": "units", "bins": 0}, "positive integer"),
    ],
)
def test_create_chart_rejects_an_incomplete_request(analysis_frame, arguments, message):
    with pytest.raises(InvalidOperationError, match=message):
        create_chart(analysis_frame, **arguments)


def test_create_chart_reports_a_hallucinated_column(analysis_frame):
    with pytest.raises(ColumnNotFoundError):
        create_chart(analysis_frame, "scatter", x="units", y="profit")


def test_create_chart_refuses_non_numeric_values(analysis_frame):
    with pytest.raises(InvalidOperationError, match="Numeric column"):
        create_chart(analysis_frame, "histogram", x="region")


# --------------------------------------------------------------------------
# render_chart: turn a spec back into a Figure, from the same data
# --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "arguments",
    [
        {"chart_type": "bar", "x": "region", "y": "revenue", "aggregation": "sum"},
        {"chart_type": "bar", "x": "region", "aggregation": "count"},
        {"chart_type": "line", "x": "sold_at", "y": "revenue", "aggregation": "sum", "period": "month"},
        {"chart_type": "line", "x": "units", "y": "revenue"},
        {"chart_type": "histogram", "x": "revenue", "bins": 4},
        {"chart_type": "scatter", "x": "units", "y": "revenue"},
        {"chart_type": "box", "columns": ["units", "revenue"]},
        {"chart_type": "correlation_heatmap", "columns": ["units", "revenue"]},
    ],
)
def test_every_chart_spec_renders_to_a_png(analysis_frame, arguments):
    spec = create_chart(analysis_frame, **arguments).metadata["chart"]

    figure = render_chart(analysis_frame, spec)

    assert isinstance(figure, Figure)
    assert figure_to_png_bytes(figure).startswith(PNG_MAGIC)
    assert figure.axes[0].get_title() == spec["title"]


def test_rendering_a_chart_opens_no_window(analysis_frame):
    before = len(plt.get_fignums())
    spec = create_chart(analysis_frame, "bar", x="region", aggregation="count").metadata["chart"]

    render_chart(analysis_frame, spec)

    assert len(plt.get_fignums()) == before


def test_rendering_an_unknown_spec_is_refused(analysis_frame):
    with pytest.raises(InvalidOperationError, match="Unknown chart type"):
        render_chart(analysis_frame, {"type": "pie"})
