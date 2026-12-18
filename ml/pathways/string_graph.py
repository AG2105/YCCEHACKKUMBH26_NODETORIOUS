"""Checksum-pinned human STRING associations collapsed to approved HGNC genes."""

import argparse
import csv
import gzip
import hashlib
import io
import json
from array import array
from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
from scipy.sparse import csr_array

from .references import DATA, PINS, verify

MANIFEST = Path(__file__).with_name("string_reference.json")
MIN_CONFIDENCE = 400


@dataclass(frozen=True)
class Graph:
    genes: tuple[str, ...]
    confidence: int
    weighted: bool
    provenance: tuple[tuple[str, str], ...]
    mapping: tuple[tuple[str, str, str], ...]
    audit: tuple[tuple[str, int], ...]
    _data: bytes
    _indices: bytes
    _indptr: bytes

    def adjacency(self):
        """A request-local CSR header over immutable shared buffers."""
        return csr_array(
            (
                np.frombuffer(self._data, dtype=np.float64),
                np.frombuffer(self._indices, dtype=np.int32),
                np.frombuffer(self._indptr, dtype=np.int32),
            ),
            shape=(len(self.genes), len(self.genes)),
        )


def graph_from_edges(
    genes,
    source,
    target,
    scores,
    confidence,
    weighted,
    provenance=(),
    mapping=(),
    audit=(),
):
    mask = scores >= confidence
    s, t = source[mask], target[mask]
    values = scores[mask].astype(float) / 1000 if weighted else np.ones(len(s))
    graph = csr_array(
        (np.tile(values, 2), (np.r_[s, t], np.r_[t, s])), shape=(len(genes),) * 2
    )
    return Graph(
        genes,
        confidence,
        weighted,
        provenance,
        mapping,
        (*audit, ("retainedGeneEdges", len(values))),
        graph.data.tobytes(),
        graph.indices.astype(np.int32).tobytes(),
        graph.indptr.astype(np.int32).tobytes(),
    )


def protein_mapping(aliases, hgnc):
    approved = {
        row["hgnc_id"]: row["symbol"]
        for row in csv.DictReader(hgnc, delimiter="\t")
        if row["status"] == "Approved"
    }
    aliases = csv.reader(aliases, delimiter="\t")
    if next(aliases) != ["#string_protein_id", "alias", "source"]:
        raise ValueError("Unexpected STRING alias header")
    approved_symbols = set(approved.values())
    id_hits, symbol_hits = defaultdict(set), defaultdict(set)
    proteins = set()
    for protein, alias, sources in aliases:
        if not protein.startswith("9606."):
            raise ValueError("Expected human STRING proteins")
        proteins.add(protein)
        if "Ensembl_HGNC_HGNC_ID" in sources.split() and alias in approved:
            id_hits[protein].add(approved[alias])
        if "Ensembl_HGNC_symbol" in sources.split() and alias in approved_symbols:
            symbol_hits[protein].add(alias)
    mappings, ambiguous = [], 0
    for protein in sorted(proteins):
        by_id = id_hits.get(protein, set())
        by_symbol = symbol_hits.get(protein, set())
        candidates = by_id | by_symbol
        if len(candidates) > 1:
            ambiguous += 1
        elif candidates:
            mappings.append(
                (
                    protein,
                    next(iter(candidates)),
                    "HGNC ID" if by_id else "approved HGNC symbol",
                )
            )
    gene_counts = Counter(gene for _, gene, _ in mappings)
    return tuple(mappings), {
        "aliasProteins": len(proteins),
        "mappedProteins": len(mappings),
        "mappedByHGNCId": sum(source == "HGNC ID" for _, _, source in mappings),
        "ambiguousProteins": ambiguous,
        "unmappedProteins": len(proteins) - ambiguous - len(mappings),
        "genesWithMultipleProteins": sum(n > 1 for n in gene_counts.values()),
    }


def read_edges(lines, proteins, audit):
    if next(lines).split() != ["protein1", "protein2", "combined_score"]:
        raise ValueError("Unexpected STRING link header")
    left, right, weights = array("i"), array("i"), array("H")
    seen_lines = below = unmapped = self_edges = 0
    for line in lines:
        a, b, score = line.split()
        score = int(score)
        if not 0 <= score <= 1000:
            raise ValueError("Invalid STRING confidence")
        seen_lines += 1
        if score < MIN_CONFIDENCE:
            below += 1
            continue
        i, j = proteins.get(a), proteins.get(b)
        if i is None or j is None:
            unmapped += 1
        elif i == j:
            self_edges += 1
        else:
            left.append(min(i, j))
            right.append(max(i, j))
            weights.append(score)
    s, t, score = np.asarray(left), np.asarray(right), np.asarray(weights)
    order = np.lexsort((t, s))
    s, t, score = s[order], t[order], score[order]
    starts = (
        np.r_[0, np.flatnonzero((s[1:] != s[:-1]) | (t[1:] != t[:-1])) + 1]
        if len(s)
        else np.array([], dtype=int)
    )
    audit.update(
        rawLinkRows=seen_lines,
        belowConfidenceFloor=below,
        unmappedLinkRows=unmapped,
        selfLoopRows=self_edges,
        duplicateGeneLinkRows=len(s) - len(starts),
    )
    return (
        s[starts].tobytes(),
        t[starts].tobytes(),
        np.maximum.reduceat(score, starts).tobytes(),
    )


def verified_bytes(path, digest):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f"Checksum mismatch for {path.name}")
    return raw


@lru_cache(maxsize=1)
def _resources(directory, aliases, links, hgnc_hash):
    with (
        gzip.open(
            io.BytesIO(verified_bytes(directory / aliases[0], aliases[1])),
            "rt",
            encoding="utf8",
        ) as a,
        io.TextIOWrapper(
            io.BytesIO(verified_bytes(directory / "hgnc.tsv", hgnc_hash)),
            encoding="utf-8-sig",
        ) as h,
    ):
        mapping, audit = protein_mapping(a, h)
    genes = tuple(sorted({gene for _, gene, _ in mapping}))
    if not genes:
        raise ValueError("No human STRING aliases mapped to approved HGNC genes")
    by_gene = {gene: i for i, gene in enumerate(genes)}
    by_protein = {protein: by_gene[gene] for protein, gene, _ in mapping}
    with gzip.open(
        io.BytesIO(verified_bytes(directory / links[0], links[1])),
        "rt",
        encoding="utf8",
    ) as stream:
        edges = read_edges(stream, by_protein, audit)
    return genes, mapping, tuple(sorted(audit.items())), edges


@lru_cache(maxsize=4)
def _graph(directory, aliases, links, hgnc_hash, confidence, weighted):
    genes, mapping, audit, edges = _resources(directory, aliases, links, hgnc_hash)
    provenance = (
        ("database", "STRING"),
        ("release", "12.0"),
        ("taxon", "9606"),
        ("aliasesSHA256", aliases[1]),
        ("linksSHA256", links[1]),
        ("hgncSHA256", hgnc_hash),
    )
    return graph_from_edges(
        genes,
        np.frombuffer(edges[0], dtype=np.int32),
        np.frombuffer(edges[1], dtype=np.int32),
        np.frombuffer(edges[2], dtype=np.uint16),
        confidence,
        weighted,
        provenance,
        mapping,
        audit,
    )


@lru_cache(maxsize=4)
def _panel_graph(directory, identifiers, links, hgnc_hash, confidence, weighted):
    def rows(spec):
        return csv.DictReader(
            io.StringIO(verified_bytes(directory / spec[0], spec[1]).decode("utf8")),
            delimiter="\t",
        )

    with io.TextIOWrapper(
        io.BytesIO(verified_bytes(directory / "hgnc.tsv", hgnc_hash)),
        encoding="utf-8-sig",
    ) as hgnc:
        approved = {
            row["symbol"]
            for row in csv.DictReader(hgnc, delimiter="\t")
            if row["status"] == "Approved"
        }
    candidates = defaultdict(set)
    unmatched = 0
    for row in rows(identifiers):
        gene, protein = row["queryItem"], row["stringId"]
        if row["ncbiTaxonId"] != "9606" or not protein.startswith("9606."):
            raise ValueError("Expected human STRING mappings")
        if gene == row["preferredName"] and gene in approved:
            candidates[protein].add(gene)
        else:
            unmatched += 1
    mapping = tuple(
        (protein, next(iter(genes)), "exact preferred name + HGNC")
        for protein, genes in sorted(candidates.items())
        if len(genes) == 1
    )
    genes = tuple(sorted({gene for _, gene, _ in mapping}))
    indices = {g: i for i, g in enumerate(genes)}
    proteins = {p: indices[g] for p, g, _ in mapping}

    def edge_rows():
        yield "protein1 protein2 combined_score"
        for row in rows(links):
            if row["ncbiTaxonId"] != "9606":
                raise ValueError("Nonhuman edge in STRING snapshot")
            value = Decimal(row["score"]) * 1000
            if value != int(value):
                raise ValueError("Unexpected STRING score precision")
            yield f"{row['stringId_A']} {row['stringId_B']} {int(value)}"

    audit = {
        "mappedProteins": len(mapping),
        "unmappedIdentifierRows": unmatched,
        "ambiguousProteins": sum(len(g) > 1 for g in candidates.values()),
        "genesWithMultipleProteins": len(mapping) - len(genes),
    }
    s, t, w = read_edges(edge_rows(), proteins, audit)
    provenance = (
        ("database", "STRING"),
        ("release", "12.0"),
        ("taxon", "9606"),
        ("scope", "panel"),
        ("identifiersSHA256", identifiers[1]),
        ("linksSHA256", links[1]),
        ("hgncSHA256", hgnc_hash),
    )
    return graph_from_edges(
        genes,
        np.frombuffer(s, np.int32),
        np.frombuffer(t, np.int32),
        np.frombuffer(w, np.uint16),
        confidence,
        weighted,
        provenance,
        mapping,
        tuple(sorted(audit.items())),
    )


def load_graph(directory=DATA, confidence=700, weighted=True, *, scope="full"):
    if type(confidence) is not int or not MIN_CONFIDENCE <= confidence <= 1000:
        raise ValueError(
            f"STRING confidence must be an integer from {MIN_CONFIDENCE} to 1000"
        )
    if type(weighted) is not bool:
        raise ValueError("weighted must be a boolean")
    directory = Path(directory).resolve()
    manifest = json.loads(MANIFEST.read_text(encoding="utf8"))
    hgnc = PINS["hgnc.tsv"]
    if scope == "panel":
        identifiers, links = (
            manifest["apiPanel"][key] for key in ("identifiers", "network")
        )
        for spec in (identifiers, links, hgnc):
            verify(directory / spec.get("name", "hgnc.tsv"), spec)
        return _panel_graph(
            directory,
            (identifiers["name"], identifiers["sha256"]),
            (links["name"], links["sha256"]),
            hgnc["sha256"],
            confidence,
            weighted,
        )
    if scope != "full":
        raise ValueError("Unknown STRING graph scope")
    aliases, links = (manifest["files"][key] for key in ("aliases", "links"))
    if not aliases["sha256"] or not links["sha256"]:
        raise ValueError(
            "Full STRING snapshot awaits verified SHA-256 pins. Use scope='panel' for the pinned subgraph."
        )
    for spec in (aliases, links):
        verify(directory / spec["name"], spec)
    verify(directory / "hgnc.tsv", hgnc)
    return _graph(
        directory,
        (aliases["name"], aliases["sha256"]),
        (links["name"], links["sha256"]),
        hgnc["sha256"],
        confidence,
        weighted,
    )


def download(directory=DATA):
    directory.mkdir(parents=True, exist_ok=True)
    panel = json.loads(MANIFEST.read_text(encoding="utf8"))["apiPanel"]
    ids = panel["identifiers"]
    _download(
        ids,
        directory,
        {
            "species": 9606,
            "limit": 1,
            "echo_query": 1,
            "identifiers": "\r".join(panel["queriedGenes"]),
        },
        get=True,
    )
    with (directory / ids["name"]).open(encoding="utf8", newline="") as stream:
        proteins = sorted(
            {row["stringId"] for row in csv.DictReader(stream, delimiter="\t")}
        )
    _download(
        panel["network"],
        directory,
        {
            "species": 9606,
            "required_score": 400,
            "network_type": "functional",
            "add_nodes": 0,
            "identifiers": "\r".join(proteins),
        },
    )


def _download(spec, directory, params, *, get=False):
    destination = directory / spec["name"]
    if destination.exists():
        verify(destination, spec)
        return
    with TemporaryDirectory(dir=directory) as staging:
        path = Path(staging) / destination.name
        encoded = urlencode(params)
        url = spec["url"] + ("?" + encoded if get else "")
        with (
            urlopen(
                url, data=encoded.encode() if not get else None, timeout=120
            ) as response,
            path.open("wb") as output,
        ):
            copyfileobj(response, output, length=1024 * 1024)
        verify(path, spec)
        path.replace(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("download",))
    parser.add_argument("--directory", type=Path, default=DATA)
    download(parser.parse_args().directory)
