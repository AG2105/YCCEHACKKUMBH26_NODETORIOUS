from fastapi import APIRouter

from app.core.config import settings
from app.core.constants import ENGINES, REFERENCES, VERSION
from app.schemas.common import Health, Status
from app.utils.file_utils import artifacts

router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> Health:
    return Health(status="ok", version=VERSION)


@router.get("/status")
def status() -> Status:
    """Report candidate files only. No engine is ready for end-to-end use."""
    root = settings.data_dir / "reference"
    models = settings.model_dir / "checkpoints"
    extensions = (".tsv", ".txt", ".csv", ".json", ".fa", ".fasta", ".gz")
    return Status(
        engines=dict.fromkeys(ENGINES, False),
        references={key: bool(artifacts(root / key, extensions)) for key in REFERENCES},
        checkpoints=[str(p.relative_to(models)) for p in artifacts(
            models, (".pt", ".pth", ".joblib", ".pkl", ".npz")
        )],
        genome_build=settings.reference_genome,
    )
