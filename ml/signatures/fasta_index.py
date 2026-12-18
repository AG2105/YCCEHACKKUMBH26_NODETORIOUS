"""Check plain FASTA index boundaries before using indexed sequence offsets."""

from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from pyfaidx import Fasta, FastaIndexingError


def _matches_index(genome):
    # pyfaidx uses mtime to detect staleness. Replaced files can share a timestamp.
    # Check actual headers and contig boundaries without reading whole chromosomes.
    stream = genome.faidx.file
    stream.seek(0)
    for name, record in genome.faidx.index.items():
        line = stream.readline()
        while line and (not line.strip() or line.startswith(b";")):
            line = stream.readline()
        if (
            line.split(maxsplit=1)[:1] != [b">" + name.encode()]
            or stream.tell() != record.offset
        ):
            return False
        if record.rlen:
            line_number, column = divmod(record.rlen - 1, record.lenc)
            stream.seek(record.offset + line_number * record.lenb + column)
            if len(stream.readline(record.lenb + 1).rstrip(b"\r\n")) != 1:
                return False
    return not any(line.strip() for line in stream)


@contextmanager
def indexed_fasta(path):
    path = Path(path)
    options = {"as_raw": True, "sequence_always_upper": True}
    with Fasta(str(path), **options) as genome:
        if path.suffix.lower() in {".gz", ".bgz"} or _matches_index(genome):
            yield genome
            return

    # Publish only a successfully generated and checked replacement index.
    with TemporaryDirectory(dir=path.parent) as folder:
        replacement = Path(folder) / "reference.fai"
        with Fasta(str(path), indexname=str(replacement), **options) as genome:
            if not _matches_index(genome):
                raise FastaIndexingError(
                    f"FASTA changed while rebuilding its index: {path}"
                )
            replacement.replace(Path(f"{path}.fai"))
            yield genome
