"""Tests for the HTTP API.

The app is built with a stubbed client factory, so no provider is contacted
and no API key is needed.
"""

import json

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from analyst.api import Store, create_app
from analyst.errors import LLMConfigurationError, LLMProviderError
from analyst.llm import LLMConfig
from conftest import FakeLLM
from test_agent import GROUP_CALL, clarify, done, tool_call

CSV = "region,revenue\nNorth,100.0\nSouth,50.0\nNorth,110.0\n"
ANSWER_SCRIPT = (GROUP_CALL, done(), "North leads with 210.")


def build(*replies, factory=None, provider_info=None):
    """An app whose model is scripted, plus its client and store.

    `provider_info` defaults to "nothing configured" rather than the real
    `_active_provider`, so these tests never depend on this machine's .env.
    """
    model = FakeLLM(*replies)
    app = create_app(
        client_factory=factory or (lambda: model),
        provider_info=provider_info or (lambda: (None, None)),
        store=Store(),
        allowed_origins=["http://localhost:8501"],
    )
    return TestClient(app, raise_server_exceptions=False), model


@pytest.fixture
def client():
    api, _ = build(*ANSWER_SCRIPT)
    return api


def upload(api, name="sales.csv", payload=None):
    body = CSV.encode() if payload is None else payload
    return api.post("/api/datasets", files={"file": (name, body, "text/csv")})


def uploaded_id(api) -> str:
    return upload(api).json()["dataset_id"]


# --------------------------------------------------------------------------
# health
# --------------------------------------------------------------------------


def test_health_reports_ok(client):
    response = client.get("/api/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"] == "0.1.0"


def test_health_needs_no_provider():
    def explode():
        raise AssertionError("no client should be built for a health check")

    api, _ = build(factory=explode)

    assert api.get("/api/health").status_code == 200


def test_health_reports_nothing_configured_by_default(client):
    body = client.get("/api/health").json()

    assert body["provider"] is None
    assert body["model"] is None


def test_health_reports_the_active_provider_and_model():
    api, _ = build(*ANSWER_SCRIPT, provider_info=lambda: ("groq", "openai/gpt-oss-120b"))

    body = api.get("/api/health").json()

    assert body["provider"] == "groq"
    assert body["model"] == "openai/gpt-oss-120b"


def test_health_never_builds_a_client_to_report_provider_info():
    def explode():
        raise AssertionError("no client should be built for a health check")

    api, _ = build(factory=explode, provider_info=lambda: ("gemini", "gemini-2.5-flash"))

    body = api.get("/api/health").json()

    assert body["provider"] == "gemini"
    assert body["model"] == "gemini-2.5-flash"


def test_health_reflects_a_change_in_provider_info_immediately():
    """Simulates LLM_PROVIDER changing without a server restart's worth of
    reasoning: the health check calls provider_info() fresh every request."""
    current = {"provider": "gemini", "model": "gemini-2.5-flash"}
    api, _ = build(provider_info=lambda: (current["provider"], current["model"]))

    first = api.get("/api/health").json()
    current["provider"], current["model"] = "groq", "openai/gpt-oss-120b"
    second = api.get("/api/health").json()

    assert first["provider"] == "gemini"
    assert second["provider"] == "groq"
    assert second["model"] == "openai/gpt-oss-120b"


def test_health_response_never_contains_a_key_or_secret():
    api, _ = build(provider_info=lambda: ("groq", "openai/gpt-oss-120b"))

    text = api.get("/api/health").text

    for leak in ("api_key", "GOOGLE_API_KEY", "GROQ_API_KEY", "AIza", "gsk_"):
        assert leak not in text


def test_default_provider_info_reports_a_configured_provider(monkeypatch):
    """The default resolver, in isolation from the real environment."""
    import analyst.api.main as main

    monkeypatch.setattr(main, "resolve_provider", lambda: "groq")
    monkeypatch.setattr(
        main, "load_config", lambda provider: LLMConfig(api_key="x", model="m")
    )

    assert main._active_provider() == ("groq", "m")


def test_default_provider_info_reports_nothing_when_unconfigured(monkeypatch):
    import analyst.api.main as main

    def unconfigured():
        raise LLMConfigurationError("no key set")

    monkeypatch.setattr(main, "resolve_provider", unconfigured)

    assert main._active_provider() == (None, None)


# --------------------------------------------------------------------------
# uploading a dataset
# --------------------------------------------------------------------------


def test_uploads_a_csv(client):
    response = upload(client)

    assert response.status_code == 201
    body = response.json()
    assert body["filename"] == "sales.csv"
    assert body["row_count"] == 3
    assert body["column_count"] == 2
    assert body["numeric_columns"] == ["revenue"]
    assert [column["name"] for column in body["columns"]] == ["region", "revenue"]


def test_uploads_an_xlsx(client, tmp_path):
    path = tmp_path / "sales.xlsx"
    pd.DataFrame({"a": [1, 2], "b": [3.5, 4.5]}).to_excel(path, index=False)

    response = upload(client, "sales.xlsx", path.read_bytes())

    assert response.status_code == 201
    assert response.json()["row_count"] == 2


def test_the_dataset_profile_carries_no_rows(client):
    dataset_id = uploaded_id(client)

    body = json.dumps(client.get(f"/api/datasets/{dataset_id}").json())

    assert "110.0" not in body
    assert "rows" not in body
    assert "preview" not in body


def test_the_upload_response_previews_at_most_ten_rows(client):
    lines = "\n".join(f"R{i},{i}.5" for i in range(25))
    payload = f"region,revenue\n{lines}\n".encode()

    body = upload(client, payload=payload).json()

    assert len(body["preview"]) == 10
    assert body["preview"][0] == {"region": "R0", "revenue": 0.5}


def test_an_unsupported_extension_is_refused(client):
    response = upload(client, "notes.txt", b"a,b\n1,2\n")

    assert response.status_code == 400
    assert response.json()["code"] == "invalid_dataset"
    assert "Unsupported file type" in response.json()["detail"]


def test_an_empty_upload_is_refused(client):
    response = upload(client, "empty.csv", b"")

    assert response.status_code == 400
    assert "empty" in response.json()["detail"]


def test_a_corrupt_spreadsheet_is_refused(client):
    response = upload(client, "broken.xlsx", b"this is not a spreadsheet")

    assert response.status_code == 400
    assert response.json()["code"] == "invalid_dataset"


def test_a_header_only_csv_is_refused(client):
    response = upload(client, "headers.csv", b"region,revenue\n")

    assert response.status_code == 400


def test_an_oversized_upload_is_refused(client, monkeypatch):
    monkeypatch.setattr("analyst.api.main.MAX_UPLOAD_BYTES", 10)

    response = upload(client, "big.csv", CSV.encode())

    assert response.status_code == 400
    assert "larger than" in response.json()["detail"]


def test_a_dangerous_filename_is_not_used_as_a_path(client):
    response = upload(client, "../../evil.csv")

    assert response.status_code == 201
    assert response.json()["filename"] == "evil.csv"


def test_a_missing_file_field_is_a_validation_error(client):
    assert client.post("/api/datasets", data={}).status_code == 422


# --------------------------------------------------------------------------
# reading a dataset back
# --------------------------------------------------------------------------


def test_fetches_a_dataset_profile(client):
    dataset_id = uploaded_id(client)

    response = client.get(f"/api/datasets/{dataset_id}")

    assert response.status_code == 200
    assert response.json()["dataset_id"] == dataset_id


def test_an_unknown_dataset_is_404(client):
    response = client.get("/api/datasets/does-not-exist")

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


# --------------------------------------------------------------------------
# sessions
# --------------------------------------------------------------------------


def test_creates_a_session(client):
    dataset_id = uploaded_id(client)

    response = client.post("/api/sessions", json={"dataset_id": dataset_id})

    assert response.status_code == 201
    assert response.json()["dataset_id"] == dataset_id
    assert response.json()["turn_count"] == 0


def test_a_session_needs_a_known_dataset(client):
    response = client.post("/api/sessions", json={"dataset_id": "nope"})

    assert response.status_code == 404


def test_a_session_request_needs_a_dataset_id(client):
    assert client.post("/api/sessions", json={}).status_code == 422


def test_asks_a_question_in_a_session(client):
    dataset_id = uploaded_id(client)
    session_id = client.post(
        "/api/sessions", json={"dataset_id": dataset_id}
    ).json()["session_id"]

    response = client.post(
        f"/api/sessions/{session_id}/questions",
        json={"question": "Which region earns most?"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["answer"] == "North leads with 210."
    assert body["kind"] == "answer"
    assert body["tools_used"] == ["group_aggregate"]
    assert body["session_id"] == session_id
    assert body["result"]["rows"][0]["revenue_sum"] == 210.0
    assert body["grounding"]["is_grounded"] is True


def test_answer_steps_carry_their_rows(client):
    dataset_id = uploaded_id(client)
    session_id = client.post(
        "/api/sessions", json={"dataset_id": dataset_id}
    ).json()["session_id"]

    body = client.post(
        f"/api/sessions/{session_id}/questions",
        json={"question": "Which region earns most?"},
    ).json()

    assert body["steps"][0]["rows"] == body["result"]["rows"]


def test_grounding_names_the_step_behind_each_figure(client):
    dataset_id = uploaded_id(client)
    session_id = client.post(
        "/api/sessions", json={"dataset_id": dataset_id}
    ).json()["session_id"]

    body = client.post(
        f"/api/sessions/{session_id}/questions",
        json={"question": "Which region earns most?"},
    ).json()

    assert body["grounding"]["sources"] == {"210": [1]}


def test_a_follow_up_uses_the_same_session():
    api, model = build(
        *ANSWER_SCRIPT,
        tool_call("sort_rows", by="revenue", ascending=False, limit=1),
        done(),
        "North has the single largest sale.",
    )
    dataset_id = uploaded_id(api)
    session_id = api.post("/api/sessions", json={"dataset_id": dataset_id}).json()[
        "session_id"
    ]
    api.post(f"/api/sessions/{session_id}/questions", json={"question": "Totals?"})

    second = api.post(
        f"/api/sessions/{session_id}/questions", json={"question": "Which is highest?"}
    )

    assert second.status_code == 200
    assert second.json()["tools_used"] == ["sort_rows"]
    assert api.get(f"/api/sessions/{session_id}").json()["turn_count"] == 2
    # The follow-up prompt carried the earlier turn.
    assert "Totals?" in model.calls[3]["prompt"]


def test_a_question_on_an_unknown_session_is_404(client):
    response = client.post(
        "/api/sessions/nope/questions", json={"question": "Anything?"}
    )

    assert response.status_code == 404


@pytest.mark.parametrize("body", [{}, {"question": ""}, {"question": "x" * 1001}])
def test_an_invalid_question_is_422(client, body):
    dataset_id = uploaded_id(client)
    session_id = client.post(
        "/api/sessions", json={"dataset_id": dataset_id}
    ).json()["session_id"]

    response = client.post(f"/api/sessions/{session_id}/questions", json=body)

    assert response.status_code == 422


def test_ends_a_session(client):
    dataset_id = uploaded_id(client)
    session_id = client.post(
        "/api/sessions", json={"dataset_id": dataset_id}
    ).json()["session_id"]

    assert client.delete(f"/api/sessions/{session_id}").status_code == 204
    assert client.get(f"/api/sessions/{session_id}").status_code == 404


def test_ending_an_unknown_session_is_404(client):
    assert client.delete("/api/sessions/nope").status_code == 404


# --------------------------------------------------------------------------
# one-shot analysis
# --------------------------------------------------------------------------


def test_analyzes_without_a_session(client):
    dataset_id = uploaded_id(client)

    response = client.post(
        "/api/analyze",
        json={"dataset_id": dataset_id, "question": "Which region earns most?"},
    )

    assert response.status_code == 200
    assert response.json()["session_id"] is None
    assert response.json()["tools_used"] == ["group_aggregate"]


def test_analyze_on_an_unknown_dataset_is_404(client):
    response = client.post(
        "/api/analyze", json={"dataset_id": "nope", "question": "Anything?"}
    )

    assert response.status_code == 404


def test_analyze_validates_its_body(client):
    assert client.post("/api/analyze", json={"question": "Hi"}).status_code == 422


# --------------------------------------------------------------------------
# clarification and unfinished analyses
# --------------------------------------------------------------------------


def test_a_clarification_comes_back_as_such():
    api, _ = build(clarify("Do you mean by revenue or by count?"))
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze",
        json={"dataset_id": dataset_id, "question": "Show me the best one."},
    )

    body = response.json()
    assert body["kind"] == "clarification"
    assert body["answer"] == "Do you mean by revenue or by count?"
    assert body["tools_used"] == []


def test_an_analysis_error_is_reported_back_not_raised():
    api, _ = build(
        tool_call("value_counts", column="missing_column"),
        done("That column is not in the dataset."),
    )
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Counts?"}
    )

    assert response.status_code == 200
    assert response.json()["steps"][0]["error"]
    assert "missing_column" in response.json()["steps"][0]["error"]


# --------------------------------------------------------------------------
# provider problems
# --------------------------------------------------------------------------


def test_a_provider_failure_is_502_without_provider_detail():
    class Broken:
        def generate(self, prompt, *, system=None, json_output=False):
            raise LLMProviderError("The request to model 'x' failed (RuntimeError).")

    api, _ = build(factory=Broken)
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Totals?"}
    )

    assert response.status_code == 502
    assert response.json()["code"] == "provider_error"


def test_a_non_rate_limit_status_code_still_maps_to_502():
    class Broken:
        def generate(self, prompt, *, system=None, json_output=False):
            raise LLMProviderError(
                "The request to model 'x' failed (500 InternalServerError).",
                status_code=500,
            )

    api, _ = build(factory=Broken)
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Totals?"}
    )

    assert response.status_code == 502
    assert response.json()["code"] == "provider_error"


def test_a_rate_limited_provider_is_429_not_502():
    class RateLimited:
        def generate(self, prompt, *, system=None, json_output=False):
            raise LLMProviderError(
                "The request to model 'x' failed (429 ClientError). "
                "Quota exceeded for metric: generativelanguage.googleapis.com/"
                "generate_content_free_tier_requests, limit: 5.",
                status_code=429,
            )

    api, _ = build(factory=RateLimited)
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Totals?"}
    )

    assert response.status_code == 429
    assert response.json()["code"] == "rate_limited"


def test_the_rate_limit_response_carries_a_retry_hint_and_no_provider_detail():
    class RateLimited:
        def generate(self, prompt, *, system=None, json_output=False):
            raise LLMProviderError(
                "429 RESOURCE_EXHAUSTED. generativelanguage.googleapis.com "
                "quota-metric-detail-xyz",
                status_code=429,
            )

    api, _ = build(factory=RateLimited)
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Totals?"}
    )
    detail = response.json()["detail"]

    assert "try again" in detail.lower()
    assert "quota-metric-detail-xyz" not in response.text
    assert "generativelanguage.googleapis.com" not in response.text
    assert "RESOURCE_EXHAUSTED" not in response.text


def test_a_missing_key_is_503_and_says_nothing_about_keys():
    def unconfigured():
        raise LLMConfigurationError("GOOGLE_API_KEY is not set. Add your key.")

    api, _ = build(factory=unconfigured)
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Totals?"}
    )

    assert response.status_code == 503
    assert response.json()["code"] == "provider_unconfigured"
    assert "GOOGLE_API_KEY" not in response.text


def test_an_unexpected_failure_is_a_plain_500():
    class Exploding:
        def generate(self, prompt, *, system=None, json_output=False):
            raise ZeroDivisionError("secret-token-abc in the message")

    api, _ = build(factory=Exploding)
    dataset_id = uploaded_id(api)

    response = api.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Totals?"}
    )

    # The agent wraps unknown client failures as a provider error.
    assert response.status_code in (500, 502)
    assert "secret-token-abc" not in response.text
    assert "Traceback" not in response.text


# --------------------------------------------------------------------------
# responses stay clean
# --------------------------------------------------------------------------


def test_every_response_is_json_serialisable(client):
    dataset_id = uploaded_id(client)
    session_id = client.post(
        "/api/sessions", json={"dataset_id": dataset_id}
    ).json()["session_id"]

    for response in (
        client.get("/api/health"),
        client.get(f"/api/datasets/{dataset_id}"),
        client.get(f"/api/sessions/{session_id}"),
        client.post(
            f"/api/sessions/{session_id}/questions", json={"question": "Totals?"}
        ),
    ):
        assert json.loads(response.text) is not None


def test_no_prompt_or_key_material_reaches_the_client(client):
    dataset_id = uploaded_id(client)

    response = client.post(
        "/api/analyze", json={"dataset_id": dataset_id, "question": "Totals?"}
    )

    for leak in ("api_key", "GOOGLE_API_KEY", "GROQ_API_KEY", "system_instruction"):
        assert leak not in response.text
    # The agent's prompts must not be echoed back either.
    assert "Dataset schema:" not in response.text


def test_cors_allows_the_configured_origin(client):
    response = client.get(
        "/api/health", headers={"Origin": "http://localhost:8501"}
    )

    assert response.headers["access-control-allow-origin"] == "http://localhost:8501"


def test_cors_does_not_allow_every_origin(client):
    response = client.get("/api/health", headers={"Origin": "http://evil.example"})

    assert response.headers.get("access-control-allow-origin") != "*"


# --------------------------------------------------------------------------
# charts
# --------------------------------------------------------------------------

CHART_CALL = tool_call(
    "create_chart", chart_type="bar", x="region", y="revenue", aggregation="sum"
)


def open_session(api) -> str:
    dataset_id = uploaded_id(api)
    return api.post("/api/sessions", json={"dataset_id": dataset_id}).json()["session_id"]


def test_a_visualisation_request_returns_a_rendered_chart():
    import base64

    api, _ = build(CHART_CALL, done(), "North has the highest total revenue, 210.")
    session_id = open_session(api)

    response = api.post(
        f"/api/sessions/{session_id}/questions",
        json={"question": "Visualise revenue by region"},
    )

    body = response.json()
    assert response.status_code == 200
    assert body["tools_used"] == ["create_chart"]
    assert body["chart"]["type"] == "bar"
    assert body["chart"]["title"] == "revenue_sum by region"
    assert base64.b64decode(body["chart"]["image_base64"]).startswith(PNG_MAGIC)
    # The numbers behind the chart are still returned, and the answer is
    # grounded in them.
    assert {row["region"] for row in body["result"]["rows"]} == {"North", "South"}
    assert body["grounding"]["is_grounded"] is True


def test_a_returned_chart_has_a_transparent_background():
    """So the web app can show it on a dark page without a white box."""
    import base64
    import io

    from PIL import Image

    api, _ = build(CHART_CALL, done(), "North has the highest total revenue, 210.")
    session_id = open_session(api)
    body = api.post(
        f"/api/sessions/{session_id}/questions",
        json={"question": "Visualise revenue by region"},
    ).json()

    image = Image.open(io.BytesIO(base64.b64decode(body["chart"]["image_base64"])))
    assert image.convert("RGBA").getpixel((0, 0))[3] == 0


def test_one_off_analysis_can_return_a_chart_too():
    api, _ = build(CHART_CALL, done(), "North leads.")
    dataset_id = uploaded_id(api)

    body = api.post(
        "/api/analyze",
        json={"dataset_id": dataset_id, "question": "Plot revenue by region"},
    ).json()

    assert body["chart"]["type"] == "bar"


def test_a_plain_answer_carries_no_chart(client):
    session_id = open_session(client)

    body = client.post(
        f"/api/sessions/{session_id}/questions", json={"question": "Totals?"}
    ).json()

    assert body["chart"] is None


def test_a_chart_that_fails_to_render_does_not_fail_the_answer(monkeypatch):
    from analyst.errors import InvalidOperationError

    def broken(frame, spec):
        raise InvalidOperationError("cannot draw this")

    monkeypatch.setattr("analyst.api.main.render_chart", broken)
    api, _ = build(CHART_CALL, done(), "North leads.")
    session_id = open_session(api)

    response = api.post(
        f"/api/sessions/{session_id}/questions", json={"question": "Chart it"}
    )

    assert response.status_code == 200
    assert response.json()["chart"] is None
    assert response.json()["answer"] == "North leads."


PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
