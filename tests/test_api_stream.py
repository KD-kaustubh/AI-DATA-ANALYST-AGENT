"""Tests for the streaming question route (server-sent events)."""

import json

from analyst.errors import LLMProviderError
from test_agent import GROUP_CALL, done, tool_call
from test_api import ANSWER_SCRIPT, build, uploaded_id

QUESTION = {"question": "Which region earns most?"}


def open_session(api) -> str:
    dataset_id = uploaded_id(api)
    return api.post("/api/sessions", json={"dataset_id": dataset_id}).json()[
        "session_id"
    ]


def events(response) -> list[tuple[str, dict]]:
    """Split an event-stream body into (event, data) pairs."""
    parsed = []
    for block in response.text.split("\n\n"):
        if not block.strip():
            continue
        fields = dict(line.split(": ", 1) for line in block.splitlines())
        parsed.append((fields["event"], json.loads(fields["data"])))
    return parsed


def test_streams_each_step_then_the_answer():
    api, _ = build(
        GROUP_CALL, tool_call("value_counts", column="region"), done(), "North leads."
    )
    session_id = open_session(api)

    response = api.post(f"/api/sessions/{session_id}/questions/stream", json=QUESTION)

    assert response.status_code == 200
    stream = events(response)
    assert [name for name, _ in stream] == ["step", "step", "answer"]
    assert stream[0][1]["tool"] == "group_aggregate"
    assert stream[0][1]["rows"]
    assert stream[1][1]["number"] == 2


def test_the_streamed_answer_matches_the_plain_route():
    streamed_api, _ = build(*ANSWER_SCRIPT)
    plain_api, _ = build(*ANSWER_SCRIPT)
    streamed_session = open_session(streamed_api)
    plain_session = open_session(plain_api)

    streamed = events(
        streamed_api.post(
            f"/api/sessions/{streamed_session}/questions/stream", json=QUESTION
        )
    )[-1][1]
    plain = plain_api.post(
        f"/api/sessions/{plain_session}/questions", json=QUESTION
    ).json()

    for volatile in ("dataset_id", "session_id"):
        streamed.pop(volatile)
        plain.pop(volatile)
    assert streamed == plain


def test_a_rate_limit_mid_stream_ends_with_an_error_event():
    class LimitedAfterOneStep:
        calls = 0

        def generate(self, prompt, *, system=None, json_output=False):
            LimitedAfterOneStep.calls += 1
            if LimitedAfterOneStep.calls == 1:
                return GROUP_CALL
            raise LLMProviderError("failed (429 RateLimited).", status_code=429)

    api, _ = build(factory=LimitedAfterOneStep)
    session_id = open_session(api)

    stream = events(
        api.post(f"/api/sessions/{session_id}/questions/stream", json=QUESTION)
    )

    assert [name for name, _ in stream] == ["step", "error"]
    assert stream[-1][1]["code"] == "rate_limited"


def test_an_unknown_session_is_404_before_streaming():
    api, _ = build(*ANSWER_SCRIPT)

    response = api.post("/api/sessions/nope/questions/stream", json=QUESTION)

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_the_stream_is_not_cached_or_buffered():
    api, _ = build(*ANSWER_SCRIPT)
    session_id = open_session(api)

    response = api.post(f"/api/sessions/{session_id}/questions/stream", json=QUESTION)

    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["x-accel-buffering"] == "no"


def test_a_streamed_question_extends_the_conversation():
    api, _ = build(*ANSWER_SCRIPT)
    session_id = open_session(api)

    api.post(f"/api/sessions/{session_id}/questions/stream", json=QUESTION)

    assert api.get(f"/api/sessions/{session_id}").json()["turn_count"] == 1


def test_closing_the_stream_stops_the_agent(analysis_frame):
    """A client that goes away should not keep spending model calls."""
    import threading
    import time

    import anyio

    from analyst.api.main import _stream_answer
    from analyst.api.store import Store

    gate = threading.Event()

    class Slow:
        calls = 0

        def generate(self, prompt, *, system=None, json_output=False):
            Slow.calls += 1
            if Slow.calls == 1:
                return GROUP_CALL
            gate.wait(5)
            return tool_call("value_counts", column="region")

    store = Store()
    dataset = store.add_dataset("sales.csv", analysis_frame)
    session = store.create_session(dataset.dataset_id, Slow())

    async def open_then_leave():
        stream = _stream_answer(session, "Which region earns most?")
        assert (await anext(stream)).startswith("event: step")
        await stream.aclose()  # what Starlette does when the client disconnects

    anyio.run(open_then_leave)
    gate.set()
    time.sleep(0.5)

    assert Slow.calls == 2
    assert session.conversation.turns == []


def test_an_open_stream_holds_no_pool_thread(analysis_frame):
    """Waiting streams must not starve the thread pool the sync routes use."""
    import anyio

    from analyst.api.main import _stream_answer
    from analyst.api.store import Store
    from conftest import FakeLLM

    store = Store()
    dataset = store.add_dataset("sales.csv", analysis_frame)
    session = store.create_session(
        dataset.dataset_id, FakeLLM(GROUP_CALL, done(), "North leads.")
    )

    async def read_with_the_pool_busy():
        limiter = anyio.to_thread.current_default_thread_limiter()
        limiter.total_tokens = 1
        async with limiter:  # every pool thread is taken
            with anyio.fail_after(5):
                return [event async for event in _stream_answer(session, "Who leads?")]

    received = anyio.run(read_with_the_pool_busy)
    assert received[-1].startswith("event: answer")
