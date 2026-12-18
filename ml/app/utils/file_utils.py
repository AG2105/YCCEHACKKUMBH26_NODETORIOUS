from pathlib import Path


def artifacts(directory: Path, suffixes: tuple[str, ...]) -> list[Path]:
    """Inventory local, nonempty candidate files without loading their contents."""
    if not directory.is_dir():
        return []
    return sorted(
        path for path in directory.rglob("*")
        if path.name.lower().endswith(suffixes)
        and path.is_file() and not path.is_symlink() and path.stat().st_size
    )
