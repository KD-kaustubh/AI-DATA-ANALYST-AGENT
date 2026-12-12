"""Tests for the AI Pipe client and its place in provider selection.

Requests are answered by httpx.MockTransport, so nothing leaves the machine
and no real token is needed.
"""

import json

import httpx
import pandas as pd
import pytest

from analyst import (
    DEFAULT_AIPIPE_MODEL,
    AIPipeClient,
    LLMClient,
    LLMConfig,
    LLMConfigurationError,
    LLMProviderError,
    answer_question,
    create_client,
    load_config,
    resolve_provider,
)
from analyst.errors import LLMResponseError

TOKEN = "aipipe-test-placeholder"
CONFIG = LLMConfig(api_key=TOKEN, model="openai/gpt-4.1-mini", provider="aipipe")
AIPIPE_ENV = {"AIPIPE_TOKEN": TOKEN}


def completion(text):
    return {"choices": [{"message": {"role": "assistant", "content": text}}]}


def client_answering(*responses, seen=None):
    """An AIPipeClient whose requests get `responses` in order."""
    queue = list(responses)

    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        reply = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(reply, httpx.Response):
            return reply
        if isinstance(reply, Exception):
            raise reply
        return httpx.Response(200, json=completion(reply))

    return AIPipeClient(CONFIG, transport=httpx.MockTransport(handler))


# --------------------------------------------------------------------------
# the client
# --------------------------------------------------------------------------


def test_returns_the_model_reply():
    assert client_answering("North leads.").generate("Which region?") == "North leads."


def test_sends_an_openai_compatible_request():
    seen: list[httpx.Request] = []
    client_answering("ok", seen=seen).generate("Question?", system="Be careful.")

    request = seen[0]
    body = json.loads(request.content)
    # OpenAI models go to AI Pipe's direct OpenAI route, named without the prefix.
    assert str(request.url) == "https://aipipe.org/openai/v1/chat/completions"
    assert request.headers["authorization"] == f"Bearer {TOKEN}"
    assert body["model"] == "gpt-4.1-mini"
    assert body["temperature"] == 0.0
    assert body["messages"] == [
        {"role": "system", "content": "Be careful."},
        {"role": "user", "content": "Question?"},
    ]


def test_other_models_go_through_openrouter():
    seen: list[httpx.Request] = []
    config = LLMConfig(api_key=TOKEN, model="google/gemini-2.0-flash", provider="aipipe")

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=completion("ok"))

    AIPipeClient(config, transport=httpx.MockTransport(handler)).generate("Hi")

    assert str(seen[0].url) == "https://aipipe.org/openrouter/v1/chat/completions"
    assert json.loads(seen[0].content)["model"] == "google/gemini-2.0-flash"


def test_asks_for_json_only_when_requested():
    seen: list[httpx.Request] = []
    client = client_answering("ok", seen=seen)

    client.generate("a", json_output=True)
    client.generate("b")

    assert json.loads(seen[0].content)["response_format"] == {"type": "json_object"}
    assert "response_format" not in json.loads(seen[1].content)


def test_omits_the_system_message_when_there_is_none():
    seen: list[httpx.Request] = []
    client_answering("ok", seen=seen).generate("Question?")

    assert json.loads(seen[0].content)["messages"] == [
        {"role": "user", "content": "Question?"}
    ]


def test_a_rate_limit_carries_its_status_code():
    client = client_answering(httpx.Response(429, json={"error": "slow down"}))

    with pytest.raises(LLMProviderError) as raised:
        client.generate("Question?")

    assert raised.value.status_code == 429
    assert "429 RateLimited" in str(raised.value)


def test_an_exhausted_budget_is_a_provider_error():
    client = client_answering(httpx.Response(402, json={"error": "budget"}))

    with pytest.raises(LLMProviderError) as raised:
        client.generate("Question?")

    assert raised.value.status_code == 402


def test_a_server_error_carries_its_status_code():
    client = client_answering(httpx.Response(503, text="upstream down"))

    with pytest.raises(LLMProviderError) as raised:
        client.generate("Question?")

    assert raised.value.status_code == 503
    assert "ServerError" in str(raised.value)


def test_an_error_body_is_never_repeated():
    body = {"error": {"message": f"token {TOKEN} account-detail-xyz"}}
    client = client_answering(httpx.Response(401, json=body))

    with pytest.raises(LLMProviderError) as raised:
        client.generate("Question?")

    assert TOKEN not in str(raised.value)
    assert "account-detail-xyz" not in str(raised.value)


def test_a_network_failure_is_a_provider_error_without_a_status():
    client = client_answering(httpx.ConnectError("connection refused"))

    with pytest.raises(LLMProviderError) as raised:
        client.generate("Question?")

    assert raised.value.status_code is None
    assert TOKEN not in str(raised.value)


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, json=completion("")),
        httpx.Response(200, json=completion("   ")),
        httpx.Response(200, json={"choices": []}),
        httpx.Response(200, text="not json"),
    ],
)
def test_an_empty_or_unreadable_reply_is_reported(response):
    with pytest.raises(LLMResponseError, match="empty"):
        client_answering(response).generate("Question?")


def test_the_client_satisfies_the_protocol():
    assert isinstance(client_answering("ok"), LLMClient)


# --------------------------------------------------------------------------
# configuration and priority
# --------------------------------------------------------------------------


def test_reads_its_token_and_model():
    config = load_config({**AIPIPE_ENV, "AIPIPE_MODEL_NAME": "google/gemini-2.0-flash-001"}, provider="aipipe")

    assert config.api_key == TOKEN
    assert config.model == "google/gemini-2.0-flash-001"
    assert config.provider == "aipipe"


def test_defaults_to_a_sensible_model():
    assert load_config(AIPIPE_ENV, provider="aipipe").model == DEFAULT_AIPIPE_MODEL


def test_a_missing_token_names_the_variable():
    with pytest.raises(LLMConfigurationError, match="AIPIPE_TOKEN"):
        load_config({}, provider="aipipe")


def test_ai_pipe_takes_priority_when_its_token_is_present():
    every_key = {
        **AIPIPE_ENV,
        "GOOGLE_API_KEY": "gemini-placeholder",
        "GROQ_API_KEY": "groq-placeholder",
    }

    assert resolve_provider(every_key) == "aipipe"


def test_llm_provider_still_overrides_the_priority():
    env = {**AIPIPE_ENV, "GROQ_API_KEY": "groq-placeholder", "LLM_PROVIDER": "groq"}

    assert resolve_provider(env) == "groq"


def test_the_other_providers_are_used_without_an_ai_pipe_token():
    assert resolve_provider({"GROQ_API_KEY": "groq-placeholder"}) == "groq"


def test_the_factory_builds_an_ai_pipe_client():
    client = create_client(env={**AIPIPE_ENV, "AIPIPE_MODEL_NAME": "openai/gpt-4.1-nano"})

    assert isinstance(client, AIPipeClient)
    assert client.config.model == "openai/gpt-4.1-nano"


def test_the_token_never_appears_in_a_repr():
    config = load_config(AIPIPE_ENV, provider="aipipe")

    assert TOKEN not in repr(config)
    assert TOKEN not in str(config)


# --------------------------------------------------------------------------
# in the real question flow
# --------------------------------------------------------------------------


def test_drives_the_agent_like_any_other_provider(analysis_frame: pd.DataFrame):
    client = client_answering(
        json.dumps(
            {"action": "call_tool", "tool": "value_counts", "arguments": {"column": "region"}}
        ),
        json.dumps({"action": "answer", "message": "Counted."}),
        "North appears three times.",
    )

    answer = answer_question(analysis_frame, "How many per region?", client)

    assert answer.tool == "value_counts"
    assert answer.text == "North appears three times."
    assert answer.grounding["is_grounded"] is True
