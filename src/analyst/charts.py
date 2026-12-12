"""Matplotlib charts for datasets and analysis results.

Figures are built with matplotlib's object-oriented API rather than pyplot,
so nothing is stored in a global figure registry. That keeps the module
headless-safe and equally usable from a script, a notebook, a future API
response or a future Streamlit app. Callers decide whether to display the
Figure, save it, or turn it into PNG bytes.
"""

from __future__ import annotations

import io
from typing import Any, Sequence

import numpy as np
import pandas as pd
from matplotlib.figure import Figure
from matplotlib.ticker import FuncFormatter

from analyst.analysis import (
    AGGREGATIONS,
    PERIODS,
    AnalysisResult,
    correlation,
    group_aggregate,
    group_by_period,
)
from analyst.conversion import to_optional_float, to_python
from analyst.errors import InvalidOperationError
from analyst.validation import require_columns, require_numeric

DEFAULT_FIGSIZE = (8.0, 5.0)

CHART_TYPES = ("bar", "line", "histogram", "scatter", "box", "correlation_heatmap")

# Unaggregated bar/line charts and scatter plots stop being readable (and
# start costing tokens as evidence) long before this many points.
MAX_CHART_POINTS = 500

ChartData = pd.DataFrame | AnalysisResult



# The web UI's palette (web/src/styles.css), so charts sit in the page.
MARK_COLOR = "#3B5B8C"
INK_COLOR = "#16223A"
TEXT_COLOR = "#5A6473"
RULE_COLOR = "#DDE2E0"

def bar_chart(
    data: ChartData,
    x: str,
    y: str,
    *,
    title: str | None = None,
    figsize: tuple[float, float] = DEFAULT_FIGSIZE,
) -> Figure:
    """Draw `y` as bars, one per `x` category."""
    frame = _as_frame(data)
    require_columns(frame, [x, y])
    require_numeric(frame, [y])

    figure, axes = _new_figure(figsize)
    axes.bar(frame[x].astype(str), frame[y], color=MARK_COLOR)
    _label(axes, title or f"{y} by {x}", x, y)
    _rotate_labels(axes, frame[x].astype(str))
    return figure


def line_chart(
    data: ChartData,
    x: str,
    y: str,
    *,
    title: str | None = None,
    figsize: tuple[float, float] = DEFAULT_FIGSIZE,
) -> Figure:
    """Draw `y` against `x` as a line."""
    frame = _as_frame(data)
    require_columns(frame, [x, y])
    require_numeric(frame, [y])

    figure, axes = _new_figure(figsize)
    axes.plot(frame[x].astype(str), frame[y], marker="o", color=MARK_COLOR)
    _label(axes, title or f"{y} over {x}", x, y)
    _rotate_labels(axes, frame[x].astype(str))
    return figure


def histogram(
    data: ChartData,
    column: str,
    *,
    bins: int = 10,
    title: str | None = None,
    figsize: tuple[float, float] = DEFAULT_FIGSIZE,
) -> Figure:
    """Show how one numeric column is distributed."""
    frame = _as_frame(data)
    require_columns(frame, [column])
    require_numeric(frame, [column])
    if not isinstance(bins, int) or isinstance(bins, bool) or bins < 1:
        raise InvalidOperationError(f"bins must be a positive integer, got {bins!r}.")

    values = frame[column].dropna()
    if values.empty:
        raise InvalidOperationError(f"Column '{column}' has no values to plot.")

    figure, axes = _new_figure(figsize)
    axes.hist(values, bins=bins, color=MARK_COLOR, edgecolor="white")
    _label(axes, title or f"Distribution of {column}", column, "Frequency")
    return figure


def scatter_plot(
    data: ChartData,
    x: str,
    y: str,
    *,
    title: str | None = None,
    figsize: tuple[float, float] = DEFAULT_FIGSIZE,
) -> Figure:
    """Plot two numeric columns against each other."""
    frame = _as_frame(data)
    require_columns(frame, [x, y])
    require_numeric(frame, [x, y])

    figure, axes = _new_figure(figsize)
    axes.scatter(frame[x], frame[y], color=MARK_COLOR)
    _label(axes, title or f"{y} vs {x}", x, y)
    return figure


def box_plot(
    data: ChartData,
    columns: str | Sequence[str],
    *,
    title: str | None = None,
    figsize: tuple[float, float] = DEFAULT_FIGSIZE,
) -> Figure:
    """Show the spread of one or more numeric columns."""
    frame = _as_frame(data)
    names = [columns] if isinstance(columns, str) else list(columns)
    if not names:
        raise InvalidOperationError("At least one column is required.")
    require_columns(frame, names)
    require_numeric(frame, names)

    series = [frame[name].dropna() for name in names]
    if any(values.empty for values in series):
        raise InvalidOperationError("Every column needs at least one value to plot.")

    figure, axes = _new_figure(figsize)
    axes.boxplot(series, tick_labels=names)
    _label(axes, title or "Value spread", "", "Value")
    return figure


def correlation_heatmap(
    data: ChartData,
    columns: Sequence[str] | None = None,
    *,
    method: str = "pearson",
    title: str | None = None,
    figsize: tuple[float, float] = (7.0, 6.0),
) -> Figure:
    """Draw the correlation matrix of the numeric columns as a heatmap."""
    frame = _as_frame(data)
    result = correlation(frame, columns=columns, method=method)
    names = result.columns
    matrix = [
        [row[name] if row[name] is not None else float("nan") for name in names]
        for row in result.rows
    ]

    figure, axes = _new_figure(figsize)
    image = axes.imshow(matrix, cmap="coolwarm", vmin=-1.0, vmax=1.0)
    axes.set_xticks(range(len(names)), labels=names, rotation=45, ha="right")
    axes.set_yticks(range(len(names)), labels=names)
    for row_index, row in enumerate(matrix):
        for column_index, value in enumerate(row):
            axes.text(
                column_index, row_index, f"{value:.2f}", ha="center", va="center"
            )
    axes.set_title(title or f"{method.title()} correlation")
    figure.colorbar(image, ax=axes)
    return figure


def create_chart(
    frame: pd.DataFrame,
    chart_type: str,
    x: str | None = None,
    y: str | None = None,
    aggregation: str | None = None,
    period: str | None = None,
    columns: Sequence[str] | None = None,
    bins: int = 10,
) -> AnalysisResult:
    """Plan a chart and compute the numbers behind it.

    Returns an AnalysisResult whose rows are the plotted values — so the
    answer written about the chart is grounded like any other — and whose
    metadata["chart"] is the spec `render_chart` draws from. No image is
    made here: evidence stays small, and the caller renders only the chart
    it will actually show.
    """
    if chart_type not in CHART_TYPES:
        raise InvalidOperationError(
            f"Unknown chart type '{chart_type}'. Supported: {', '.join(CHART_TYPES)}"
        )
    if frame.empty:
        raise InvalidOperationError("There is no data to chart.")

    spec: dict[str, Any] = {"type": chart_type}
    metadata: dict[str, Any] = {"source_rows": len(frame)}

    if chart_type in ("bar", "line"):
        data, x_field, y_field = _xy_data(frame, chart_type, x, y, aggregation, period)
        spec.update(x=x, y=y, aggregation=aggregation, period=period)
        spec["title"] = _xy_title(y_field, x_field, chart_type)
        rows = _rows(data[[x_field, y_field]])
        involved = [name for name in (x, y) if name]
    elif chart_type == "scatter":
        _need(chart_type, x=x, y=y)
        require_columns(frame, [x, y])
        require_numeric(frame, [x, y])
        points = frame[[x, y]].dropna()
        kept = points.head(MAX_CHART_POINTS)
        metadata.update(point_count=len(points), truncated=len(kept) < len(points))
        spec.update(x=x, y=y, title=f"{y} vs {x}")
        rows = _rows(kept)
        involved = [x, y]
    elif chart_type == "histogram":
        _need(chart_type, x=x)
        require_columns(frame, [x])
        require_numeric(frame, [x])
        _check_bins(bins)
        values = frame[x].dropna()
        if values.empty:
            raise InvalidOperationError(f"Column '{x}' has no values to plot.")
        counts, edges = np.histogram(values, bins=bins)
        spec.update(x=x, bins=bins, title=f"Distribution of {x}")
        rows = [
            {
                "bin_start": to_optional_float(edges[index]),
                "bin_end": to_optional_float(edges[index + 1]),
                "count": int(count),
            }
            for index, count in enumerate(counts)
        ]
        involved = [x]
    elif chart_type == "box":
        names = list(columns) if columns else ([x] if x else [])
        if not names:
            raise InvalidOperationError("A box plot needs `columns` (or `x`).")
        require_columns(frame, names)
        require_numeric(frame, names)
        spec.update(columns=names, title="Value spread")
        rows = [_five_numbers(frame[name].dropna(), name) for name in names]
        involved = names
    else:  # correlation_heatmap
        result = correlation(frame, columns=list(columns) if columns else None)
        spec.update(columns=result.columns, title="Pearson correlation")
        rows = result.rows
        involved = result.columns

    metadata["chart"] = spec
    return AnalysisResult(
        operation="chart",
        columns=[str(name) for name in involved],
        parameters={key: value for key, value in spec.items() if key != "title"},
        rows=rows,
        row_count=len(rows),
        metadata=metadata,
    )


def render_chart(frame: pd.DataFrame, spec: dict[str, Any]) -> Figure:
    """Draw the chart a `create_chart` spec describes, from the same data."""
    chart_type = spec.get("type")
    title = spec.get("title")

    if chart_type in ("bar", "line"):
        data, x_field, y_field = _xy_data(
            frame,
            chart_type,
            spec.get("x"),
            spec.get("y"),
            spec.get("aggregation"),
            spec.get("period"),
        )
        draw = bar_chart if chart_type == "bar" else line_chart
        return draw(data, x_field, y_field, title=title)
    if chart_type == "scatter":
        return scatter_plot(frame, spec["x"], spec["y"], title=title)
    if chart_type == "histogram":
        return histogram(frame, spec["x"], bins=spec.get("bins", 10), title=title)
    if chart_type == "box":
        return box_plot(frame, spec["columns"], title=title)
    if chart_type == "correlation_heatmap":
        return correlation_heatmap(frame, spec.get("columns"), title=title)
    raise InvalidOperationError(f"Unknown chart type '{chart_type}'.")


def figure_to_png_bytes(
    figure: Figure, *, dpi: int = 100, transparent: bool = False
) -> bytes:
    """Render a Figure to PNG bytes, for an API response or a UI.

    `transparent` drops the white background, so a page can show the chart
    on its own colour (the web app inverts it for its dark theme).
    """
    buffer = io.BytesIO()
    figure.savefig(buffer, format="png", dpi=dpi, transparent=transparent)
    return buffer.getvalue()


def _as_frame(data: Any) -> pd.DataFrame:
    if isinstance(data, AnalysisResult):
        frame = data.to_frame()
    elif isinstance(data, pd.DataFrame):
        frame = data
    else:
        raise InvalidOperationError(
            f"Expected a DataFrame or AnalysisResult, got {type(data).__name__}."
        )
    if frame.empty:
        raise InvalidOperationError("There is no data to chart.")
    return frame


def _new_figure(figsize: tuple[float, float]) -> tuple[Figure, Any]:
    """A figure in the web UI's palette: quiet axes, faint grid, one mark colour."""
    figure = Figure(figsize=figsize, layout="constrained")
    axes = figure.add_subplot()
    for side in ("top", "right"):
        axes.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        axes.spines[side].set_color(RULE_COLOR)
    axes.tick_params(colors=TEXT_COLOR, labelsize=9)
    axes.title.set_color(INK_COLOR)
    axes.xaxis.label.set_color(TEXT_COLOR)
    axes.yaxis.label.set_color(TEXT_COLOR)
    axes.grid(axis="y", color=RULE_COLOR, linewidth=0.8)
    axes.set_axisbelow(True)
    # 325,564 rather than 325564 (or 3.2e5) on value axes.
    axes.yaxis.set_major_formatter(FuncFormatter(lambda value, _: f"{value:,.10g}"))
    return figure, axes


def _label(axes: Any, title: str, x_label: str, y_label: str) -> None:
    axes.set_title(title)
    axes.set_xlabel(x_label)
    axes.set_ylabel(y_label)


def _rotate_labels(axes: Any, labels: pd.Series) -> None:
    """Tilt category labels once they stop fitting side by side."""
    if len(labels) > 6 or labels.str.len().max() > 8:
        axes.tick_params(axis="x", labelrotation=45)


def _xy_data(
    frame: pd.DataFrame,
    chart_type: str,
    x: str | None,
    y: str | None,
    aggregation: str | None,
    period: str | None,
) -> tuple[pd.DataFrame, str, str]:
    """The (x, y) table a bar or line chart plots, and its two column names.

    With `period`, x is a date column bucketed by year or month. With
    `aggregation`, y is aggregated per x value. Otherwise the raw pairs are
    plotted, capped at MAX_CHART_POINTS.
    """
    _need(chart_type, x=x)
    if aggregation is not None and aggregation not in AGGREGATIONS:
        raise InvalidOperationError(
            f"Unknown aggregation '{aggregation}'. Supported: {', '.join(AGGREGATIONS)}"
        )

    if period is not None:
        if period not in PERIODS:
            raise InvalidOperationError(
                f"Unknown period '{period}'. Supported: {', '.join(PERIODS)}"
            )
        if y is None:
            return group_by_period(frame, x, period).to_frame(), "period", "row_count"
        if aggregation is None:
            raise InvalidOperationError(
                "An aggregation is needed to plot y over time, e.g. 'sum' or 'mean'."
            )
        result = group_by_period(frame, x, period, {y: aggregation})
        return result.to_frame(), "period", f"{y}_{aggregation}"

    if y is None and aggregation == "count":
        # "How many rows per category" has no y column to aggregate.
        require_columns(frame, [x])
        counts = frame[x].value_counts(dropna=True)
        data = pd.DataFrame({x: counts.index, "count": counts.to_numpy()})
        if chart_type == "line":
            data = data.sort_values(x, kind="stable")
        return data, x, "count"

    _need(chart_type, y=y)
    if aggregation is not None:
        result = group_aggregate(frame, x, {y: aggregation})
        return result.to_frame(), x, f"{y}_{aggregation}"

    require_columns(frame, [x, y])
    require_numeric(frame, [y])
    data = frame[[x, y]].dropna()
    if chart_type == "line":
        data = data.sort_values(x, kind="stable")
    return data.head(MAX_CHART_POINTS), x, y


def _xy_title(y_field: str, x_field: str, chart_type: str) -> str:
    joiner = "over" if chart_type == "line" else "by"
    return f"{y_field} {joiner} {x_field}"


def _need(chart_type: str, **arguments: str | None) -> None:
    missing = [name for name, value in arguments.items() if not value]
    if missing:
        raise InvalidOperationError(
            f"A {chart_type} chart needs: {', '.join(missing)}."
        )


def _check_bins(bins: int) -> None:
    if not isinstance(bins, int) or isinstance(bins, bool) or bins < 1:
        raise InvalidOperationError(f"bins must be a positive integer, got {bins!r}.")


def _five_numbers(values: pd.Series, name: str) -> dict[str, Any]:
    """The numbers a box plot draws: min, quartiles, median, max."""
    if values.empty:
        raise InvalidOperationError(f"Column '{name}' has no values to plot.")
    return {
        "column": str(name),
        "minimum": to_optional_float(values.min()),
        "q1": to_optional_float(values.quantile(0.25)),
        "median": to_optional_float(values.median()),
        "q3": to_optional_float(values.quantile(0.75)),
        "maximum": to_optional_float(values.max()),
    }


def _rows(frame: pd.DataFrame) -> list[dict[str, Any]]:
    """JSON-safe records, the same shape every AnalysisResult carries."""
    return [
        {str(name): to_python(value) for name, value in row.items()}
        for row in frame.to_dict(orient="records")
    ]
