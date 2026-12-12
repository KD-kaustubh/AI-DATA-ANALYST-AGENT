"""The AI Pipe implementation of LLMClient.

AI Pipe (https://aipipe.org) is an OpenAI-compatible proxy in front of
OpenRouter, so one token reaches many models (OpenAI, Google, Anthropic,
Meta, ...) chosen by name, e.g. "openai/gpt-4.1-mini". It speaks the plain
chat-completions HTTP protocol, so this client uses httpx directly rather
than a provider SDK.
"""

from __future__ import annotations

from typing import Any

import httpx

from analyst.errors import LLMConfigurationError, LLMProviderError, LLMResponseError
from analyst.llm import AIPIPE, LLMConfig, load_config

# Analysis should be reproducible, so ask for the least creative output.
TEMPERATURE = 0.0

DEFAULT_BASE_URL = "https://aipipe.org/openrouter/v1"
# OpenAI models skip OpenRouter: AI Pipe's own OpenAI route keeps working
# when its shared OpenRouter balance runs dry (402 "Insufficient credits").
OPENAI_BASE_URL = "https://aipipe.org/openai/v1"
OPENAI_PREFIX = "openai/"

# An agent step is one short completion; anything slower than this is a
# stuck request, not a thoughtful model.
TIMEOUT_SECONDS = 90.0


class AIPipeClient:
    """Talks to any model AI Pipe routes to."""

    def __init__(
        self,
        config: LLMConfig | None = None,
        *,
        base_url: str | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.config = config or load_config(provider=AIPIPE)
        if not self.config.api_key:
            raise LLMConfigurationError("AIPIPE_TOKEN is not set.")
        model = self.config.model
        if base_url is None and model.startswith(OPENAI_PREFIX):
            base_url = OPENAI_BASE_URL
            model = model.removeprefix(OPENAI_PREFIX)
        self._model = model
        self._url = f"{(base_url or DEFAULT_BASE_URL).rstrip('/')}/chat/completions"
        # `transport` lets tests answer requests without a network.
        self._http = httpx.Client(timeout=TIMEOUT_SECONDS, transport=transport)

    def generate(
        self, prompt: str, *, system: str | None = None, json_output: bool = False
    ) -> str:
        """Send one prompt and return the reply text."""
        messages: list[dict[str, str]] = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})

        body: dict[str, Any] = {
            "model": self._model,
            "messages": messages,
            "temperature": TEMPERATURE,
        }
        if json_output:
            # OpenRouter drops this for models that don't support it, and
            # the reply is parsed defensively either way.
            body["response_format"] = {"type": "json_object"}

        try:
            response = self._http.post(
                self._url,
                json=body,
                headers={"Authorization": f"Bearer {self.config.api_key}"},
            )
        except httpx.HTTPError as exc:
            # Report the type only; the request (and its token) stays out of
            # the message. The original stays on the traceback for debugging.
            raise LLMProviderError(
                f"The request to model '{self.config.model}' failed "
                f"({type(exc).__name__})."
            ) from exc

        if response.status_code >= 400:
            raise LLMProviderError(
                f"The request to model '{self.config.model}' failed "
                f"({response.status_code} {_error_kind(response)}).",
                status_code=response.status_code,
            )

        text = _first_message(response)
        if not text or not text.strip():
            raise LLMResponseError(
                f"Model '{self.config.model}' returned an empty response."
            )
        return text


def _first_message(response: httpx.Response) -> str | None:
    """Pull the reply text out of a chat completion."""
    try:
        choices = response.json().get("choices") or []
    except ValueError:
        return None
    if not choices:
        return None
    message = choices[0].get("message") or {}
    content = message.get("content")
    return content if isinstance(content, str) else None


def _error_kind(response: httpx.Response) -> str:
    """A short, safe label for a failed response — never its full body."""
    labels = {
        400: "BadRequest",
        401: "Unauthorized",
        402: "PaymentRequired",
        403: "Forbidden",
        404: "NotFound",
        429: "RateLimited",
    }
    if response.status_code in labels:
        return labels[response.status_code]
    return "ServerError" if response.status_code >= 500 else "ClientError"
