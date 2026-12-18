import uvicorn
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.router import router
from app.api.routes.health import health
from app.core.config import settings
from app.core.constants import NAME, VERSION
from app.core.exceptions import EnginePending, ResourceUnavailable
from app.core.logging_config import configure

logger = configure(settings.log_level)
app = FastAPI(title=NAME, version=VERSION, description="Research prototype only")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins.split(",") if settings.allowed_origins else [],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
app.get("/health", tags=["health"])(health)
app.include_router(router)


@app.exception_handler(EnginePending)
@app.exception_handler(ResourceUnavailable)
@app.exception_handler(ValueError)
@app.exception_handler(RequestValidationError)
@app.exception_handler(Exception)
async def handle_error(request: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, EnginePending):
        code, message = 501, "Requested analysis is not implemented yet"
    elif isinstance(exc, ResourceUnavailable):
        code, message = 503, "Required reference or model unavailable"
    elif isinstance(exc, (ValueError, RequestValidationError)):
        code, message = 422, "Invalid request payload"
    else:
        code, message = 500, "Internal service error"
    logger.log(40 if code == 500 else 20, "HTTP %d %s", code, type(exc).__name__)
    return JSONResponse({"detail": message}, status_code=code)


if __name__ == "__main__":
    uvicorn.run(app, host=settings.host, port=settings.port, access_log=False, ws="none",
                log_level="debug" if settings.debug else settings.log_level.lower())
