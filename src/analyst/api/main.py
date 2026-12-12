"""The HTTP layer.

Routes stay thin: they validate the request, call the existing analyst
services, and shape the reply. No analysis, prompting or provider handling
happens here.
"""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import tempfile
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator, Callable

import pandas as pd

from fastapi import APIRouter, Depends, FastAPI, File, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

from analyst import __version__
from analyst.agent import Answer, EvidenceStep, answer_question
from analyst.api.schemas import (
    AnalyzeRequest,
    AnswerResponse,
    ChartInfo,
    DatasetSummary,
    ErrorResponse,
    HealthResponse,
    PREVIEW_ROWS,
    QuestionRequest,
    SessionRequest,
    SessionResponse,
    UploadResponse,
    answer_response,
    dataset_summary,
    session_response,
    step_info,
)
from analyst.api.store import Store, StoredSession, UnknownResource
from analyst.charts import figure_to_png_bytes, render_chart
from analyst.conversion import to_python
from analyst.errors import (
    AnalysisError,
    DatasetError,
    LLMConfigurationError,
    LLMError,
    ToolError,
)
from analyst.llm import LLMClient, create_client, load_config, resolve_provider
from analyst.loader import load_dataset
from analyst.validation import SUPPORTED_EXTENSIONS

logger = logging.getLogger("analyst.api")
# uvicorn configures its own "uvicorn"/"uvicorn.error" loggers but leaves
# the root logger untouched, so without this our INFO/WARNING records have
# no handler and are dropped. A no-op if something else already added one.
logging.basicConfig(level=logging.INFO, format="%(levelname)s:%(name)s:%(message)s")

# Uploads are held in memory while they are parsed, so keep them modest.
MAX_UPLOAD_BYTES = 10 * 1024 * 1024

# Where local frontends run (Streamlit, Vite dev). Override with CORS_ORIGINS.
DEFAULT_ORIGINS = (
    "http://localhost:8501",
    "http://127.0.0.1:8501",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)

ClientFactory = Callable[[], LLMClient]
ProviderInfo = Callable[[], "tuple[str | None, str | None]"]


def create_app(
    *,
    client_factory: ClientFactory = create_client,
    provider_info: ProviderInfo | None = None,
    store: Store | None = None,
    allowed_origins: list[str] | None = None,
) -> FastAPI:
    """Build the application.

    `client_factory` is called only when a question is asked, so the API
    imports and serves health checks without any provider key configured.
    `provider_info` reports the configured provider and model for the health
    endpoint; it defaults to reading the same environment `client_factory`
    would use, without building a client. Tests pass their own factory,
    provider_info and store, so they never depend on the real environment.
    """
    resolved_provider_info = provider_info or _active_provider

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        # Name and model only — never the key — just to confirm on startup
        # (in the container/platform logs) which provider is actually live.
        provider, model = resolved_provider_info()
        if provider:
            logger.info("Starting with provider=%s model=%s", provider, model)
        else:
            logger.warning(
                "Starting with no LLM provider configured "
                "(set AIPIPE_TOKEN, GOOGLE_API_KEY or GROQ_API_KEY)."
            )
        yield

    app = FastAPI(
        title="AI Data Analyst Agent",
        version=__version__,
        description=(
            "Ask questions about an uploaded dataset. Every number is "
            "computed by pandas, never by the language model."
        ),
        lifespan=lifespan,
    )
    app.state.store = store or Store()
    app.state.client_factory = client_factory
    app.state.provider_info = resolved_provider_info

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins or _configured_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["*"],
    )

    _register_error_handlers(app)
    app.include_router(_build_router(), prefix="/api")
    return app


def get_store(request: Request) -> Store:
    return request.app.state.store


def get_provider_info(request: Request) -> ProviderInfo:
    return request.app.state.provider_info


def build_client(request: Request) -> LLMClient:
    """Build the model client for this request.

    Called from inside a handler rather than as a dependency, so an invalid
    request body is reported as 422 before any provider is touched. A missing
    or broken key surfaces as a configuration error, which the handler turns
    into 503 rather than a stack trace.
    """
    return request.app.state.client_factory()


def _active_provider() -> tuple[str | None, str | None]:
    """Which provider and model are configured, without building a client.

    `resolve_provider`/`load_config` only read environment variables (see
    analyst.llm), so this never imports a provider SDK, contacts a provider,
    or reads an API key's value. (None, None) means nothing is configured.
    """
    try:
        provider = resolve_provider()
        return provider, load_config(provider=provider).model
    except LLMConfigurationError:
        return None, None


def _build_router() -> APIRouter:
    router = APIRouter()

    @router.get("/health", response_model=HealthResponse, tags=["health"])
    def health(
        provider_info: ProviderInfo = Depends(get_provider_info),
    ) -> HealthResponse:
        """Liveness check, plus which provider and model are active.

        Reads configuration only (LLM_PROVIDER, MODEL_NAME, GROQ_MODEL_NAME);
        it never builds a client or contacts a provider, so this stays fast
        and works even without a key configured.
        """
        provider, model = provider_info()
        return HealthResponse(
            status="ok", version=__version__, provider=provider, model=model
        )

    @router.post(
        "/datasets",
        response_model=UploadResponse,
        status_code=status.HTTP_201_CREATED,
        tags=["datasets"],
    )
    async def upload_dataset(
        file: UploadFile = File(...), store: Store = Depends(get_store)
    ) -> UploadResponse:
        """Accept a CSV or XLSX file, validate and profile it.

        The uploader gets the first rows back as a preview; the profile
        served later by `GET /datasets/{id}` never carries rows.
        """
        payload = await file.read()
        suffix = _checked_suffix(file.filename)
        _check_size(payload)

        frame = _parse_upload(payload, suffix)
        stored = store.add_dataset(_safe_name(file.filename), frame)
        return UploadResponse(
            **dataset_summary(stored).model_dump(),
            preview=to_python(frame.head(PREVIEW_ROWS).to_dict("records")),
        )

    @router.get(
        "/datasets/{dataset_id}", response_model=DatasetSummary, tags=["datasets"]
    )
    def get_dataset(
        dataset_id: str, store: Store = Depends(get_store)
    ) -> DatasetSummary:
        """The dataset's profile. Never its rows."""
        return dataset_summary(store.dataset(dataset_id))

    @router.post("/analyze", response_model=AnswerResponse, tags=["analysis"])
    def analyze(
        http_request: Request,
        body: AnalyzeRequest,
        store: Store = Depends(get_store),
    ) -> AnswerResponse:
        """Ask one question about a dataset, without keeping a conversation."""
        dataset = store.dataset(body.dataset_id)
        answer = answer_question(
            dataset.frame,
            body.question,
            build_client(http_request),
            profile=dataset.profile,
        )
        return answer_response(
            answer, dataset.dataset_id, chart=_answer_chart(answer, dataset.frame)
        )

    @router.post(
        "/sessions",
        response_model=SessionResponse,
        status_code=status.HTTP_201_CREATED,
        tags=["sessions"],
    )
    def create_session(
        http_request: Request,
        body: SessionRequest,
        store: Store = Depends(get_store),
    ) -> SessionResponse:
        """Open a conversation over an uploaded dataset."""
        # The dataset is checked first, so an unknown id is 404 rather than a
        # provider error from building a client we would not have used.
        store.dataset(body.dataset_id)
        return session_response(
            store.create_session(body.dataset_id, build_client(http_request))
        )

    @router.get(
        "/sessions/{session_id}", response_model=SessionResponse, tags=["sessions"]
    )
    def get_session(
        session_id: str, store: Store = Depends(get_store)
    ) -> SessionResponse:
        return session_response(store.session(session_id))

    @router.post(
        "/sessions/{session_id}/questions",
        response_model=AnswerResponse,
        tags=["sessions"],
    )
    def ask_session(
        session_id: str,
        body: QuestionRequest,
        store: Store = Depends(get_store),
    ) -> AnswerResponse:
        """Ask a question, using and extending the conversation."""
        session = store.session(session_id)
        answer = session.conversation.ask(body.question)
        return answer_response(
            answer,
            session.dataset_id,
            session.session_id,
            chart=_answer_chart(answer, session.conversation.frame),
        )

    @router.post("/sessions/{session_id}/questions/stream", tags=["sessions"])
    def ask_session_stream(
        session_id: str,
        body: QuestionRequest,
        store: Store = Depends(get_store),
    ) -> StreamingResponse:
        """Ask a question, reporting each tool call as server-sent events.

        Events: `step` (StepInfo) per tool call, then one `answer`
        (AnswerResponse) or one `error` (ErrorResponse).
        """
        # Looked up before streaming, so an unknown session is a plain 404.
        session = store.session(session_id)
        return StreamingResponse(
            _stream_answer(session, body.question),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @router.delete(
        "/sessions/{session_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        tags=["sessions"],
    )
    def end_session(session_id: str, store: Store = Depends(get_store)) -> None:
        """End a session so the caller can start a fresh one."""
        store.drop_session(session_id)

    return router


RATE_LIMITED_DETAIL = (
    "The model provider is rate-limiting requests right now. "
    "Please try again shortly."
)


def error_details(exc: Exception) -> tuple[str, str, int]:
    """The (code, detail, HTTP status) the API reports for an exception.

    Shared by the exception handlers and the streaming route, so a failure
    is described the same way whichever route it happens on.
    """
    if isinstance(exc, UnknownResource):
        return "not_found", str(exc), status.HTTP_404_NOT_FOUND
    if isinstance(exc, DatasetError):
        return "invalid_dataset", str(exc), status.HTTP_400_BAD_REQUEST
    if isinstance(exc, (AnalysisError, ToolError)):
        return "invalid_request", str(exc), status.HTTP_400_BAD_REQUEST
    if isinstance(exc, LLMConfigurationError):
        return (
            "provider_unconfigured",
            "The analyst is not configured with a model provider.",
            status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if isinstance(exc, LLMError):
        # Phase 3 already strips provider detail from these messages, so
        # logging the message itself server-side is safe.
        if getattr(exc, "status_code", None) == 429:
            return "rate_limited", RATE_LIMITED_DETAIL, status.HTTP_429_TOO_MANY_REQUESTS
        return "provider_error", str(exc), status.HTTP_502_BAD_GATEWAY
    return (
        "internal_error",
        "The analyst failed to handle that request.",
        status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def _log_failure(code: str, exc: Exception, where: str) -> None:
    """Keep provider and unexpected failures in the server's own logs."""
    if code == "rate_limited":
        logger.warning("Provider rate-limited a request: %s", exc)
    elif code == "provider_error":
        logger.warning("Provider request failed: %s", exc)
    elif code == "internal_error":
        # Never let an unplanned exception reach the client as a traceback,
        # but keep it in the server's own logs so it can be diagnosed.
        logger.error("Unhandled error on %s", where, exc_info=exc)


def _register_error_handlers(app: FastAPI) -> None:
    """Map analyst errors onto HTTP responses, once, for every route."""

    def handle(request: Request, exc: Exception) -> JSONResponse:
        code, detail, http_status = error_details(exc)
        _log_failure(code, exc, f"{request.method} {request.url.path}")
        return JSONResponse(
            status_code=http_status,
            content=ErrorResponse(detail=detail, code=code).model_dump(),
        )

    for handled in (
        UnknownResource,
        DatasetError,
        AnalysisError,
        ToolError,
        LLMError,
        Exception,
    ):
        app.add_exception_handler(handled, handle)


def _event(name: str, payload: BaseModel) -> str:
    return f"event: {name}\ndata: {payload.model_dump_json()}\n\n"


async def _stream_answer(
    session: StoredSession, question: str
) -> AsyncIterator[str]:
    """Run the agent in a worker thread and relay its progress as events.

    The agent loop is synchronous, so it runs beside the response and hands
    each step to the event loop as soon as it is recorded. Waiting happens
    on the loop, so an open stream holds no thread from the pool that the
    sync routes run on.
    """
    loop = asyncio.get_running_loop()
    updates: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
    # Set when the client goes away, so the agent stops spending model calls
    # and does not record a turn nobody saw.
    stopped = threading.Event()

    def put(kind: str, item: Any) -> None:
        if stopped.is_set():
            return
        try:
            loop.call_soon_threadsafe(updates.put_nowait, (kind, item))
        except RuntimeError:  # the loop closed after the client left
            pass

    def relay(step: EvidenceStep) -> None:
        if stopped.is_set():
            raise _StreamClosed
        put("step", step)

    def work() -> None:
        try:
            answer = session.conversation.ask(question, on_step=relay)
            response = answer_response(
                answer,
                session.dataset_id,
                session.session_id,
                chart=_answer_chart(answer, session.conversation.frame),
            )
            put("answer", response)
        except _StreamClosed:
            return
        except Exception as exc:  # reported to the client as an error event
            put("error", exc)

    threading.Thread(target=work, daemon=True).start()
    try:
        while True:
            kind, item = await updates.get()
            if kind == "step":
                yield _event("step", step_info(item))
            elif kind == "answer":
                yield _event("answer", item)
                return
            else:
                code, detail, _ = error_details(item)
                _log_failure(code, item, "question stream")
                yield _event("error", ErrorResponse(detail=detail, code=code))
                return
    finally:
        stopped.set()


class _StreamClosed(Exception):
    """Raised inside the agent once its stream's client has gone away."""


def _answer_chart(answer: Answer, frame: pd.DataFrame) -> ChartInfo | None:
    """Render the chart the agent asked for, if it asked for one.

    The latest successful create_chart step wins. A chart that fails to
    render is dropped with a warning rather than failing an answer that is
    otherwise complete.
    """
    spec = _chart_spec(answer)
    if spec is None:
        return None
    try:
        png = figure_to_png_bytes(render_chart(frame, spec), transparent=True)
    except AnalysisError as exc:
        logger.warning("Could not render %s chart: %s", spec.get("type"), exc)
        return None
    return ChartInfo(
        type=str(spec.get("type")),
        title=spec.get("title"),
        image_base64=base64.b64encode(png).decode("ascii"),
    )


def _chart_spec(answer: Answer) -> dict[str, Any] | None:
    for step in reversed(answer.steps):
        chart = ((step.result or {}).get("metadata") or {}).get("chart")
        if chart:
            return chart
    return None


def _checked_suffix(filename: str | None) -> str:
    """Validate the extension without ever using the name as a path."""
    suffix = Path(filename or "").suffix.lower()
    if suffix not in SUPPORTED_EXTENSIONS:
        supported = ", ".join(SUPPORTED_EXTENSIONS)
        raise DatasetError(
            f"Unsupported file type '{suffix or filename or 'unnamed'}'. "
            f"Supported types: {supported}"
        )
    return suffix


def _check_size(payload: bytes) -> None:
    if not payload:
        raise DatasetError("The uploaded file is empty.")
    if len(payload) > MAX_UPLOAD_BYTES:
        limit = MAX_UPLOAD_BYTES // (1024 * 1024)
        raise DatasetError(f"The uploaded file is larger than {limit} MB.")


def _parse_upload(payload: bytes, suffix: str):
    """Write the bytes to a temporary file and hand them to the loader.

    The name is generated here, never taken from the upload, and the file is
    removed as soon as it has been parsed.
    """
    handle = tempfile.NamedTemporaryFile(suffix=suffix, delete=False)
    try:
        handle.write(payload)
        handle.close()
        return load_dataset(handle.name)
    finally:
        Path(handle.name).unlink(missing_ok=True)


def _safe_name(filename: str | None) -> str:
    """Keep the base name for display only, with any path stripped."""
    return Path(filename or "dataset").name[:120]


def _configured_origins() -> list[str]:
    configured = os.environ.get("CORS_ORIGINS", "").strip()
    if not configured:
        return list(DEFAULT_ORIGINS)
    return [origin.strip() for origin in configured.split(",") if origin.strip()]


app = create_app()
