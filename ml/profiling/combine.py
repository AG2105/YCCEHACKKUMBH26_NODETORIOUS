"""Combine the captured benchmark sections and reject any changed output."""

import json
from pathlib import Path

ROOT = Path(__file__).parent


def read(name):
    return json.loads((ROOT / "tmp" / (name + ".json")).read_text())


def combine():
    env = read("panel-before")["environment"]
    data = {
        "environment": env,
        "baselineCommit": json.loads((ROOT / "baseline.json").read_text())[
            "baselineCommit"
        ],
        "method": {
            "clock": "perf_counter_ns; milliseconds; linear percentiles",
            "sampling": "One untimed-for-percentiles first call, n timed calls, one separately traced invocation per case. Single worker per section.",
            "coldModel": "Application cache cleared per trial; imports and OS filesystem cache excluded from reset.",
            "predictPreloaded": "Original predict with load_model replaced by a local function supplying the same model.",
            "memory": "Process RSS snapshots in bytes; peakPythonBytes is tracemalloc peak on separate invocation including output. Not total native peak.",
            "fingerprint": "SHA256 sorted JSON, sorted sets, array lists; includes local reference retrieval timestamps.",
            "inputs": "Synthetic TP53 + PIK3CA. Seed 42 ORA sets and multinomial SBS1/2/3. Indexed artificial ACGAT FASTA. No real VCF timing.",
        },
        "before": {},
        "after": {},
        "intermediate": {},
        "medianSpeedup": {},
    }
    for section, final in [
        ("panel", "fast"),
        ("signatures", "after"),
        ("pathways", "stream"),
    ]:
        for label, stage in [
            ("before", "before"),
            ("after", final),
            ("intermediate", "after"),
        ]:
            if label == "intermediate" and stage == final:
                continue
            batch = read(f"{section}-{stage}")
            if batch["environment"] != env or batch["section"] != section:
                raise ValueError("Mixed environments or workloads")
            for name, result in batch["results"].items():
                if label != "before":
                    for key in ("n", "input", "outputSHA256"):
                        if data["before"][name][key] != result[key]:
                            raise ValueError(f"{name}: changed {key}")
                data[label][name] = result
    if data["before"].keys() != data["after"].keys():
        raise ValueError("Workload mismatch")
    for key, row in data["before"].items():
        data["medianSpeedup"][key] = row["medianMs"] / data["after"][key]["medianMs"]
    return data


if __name__ == "__main__":
    results = combine()
    with (ROOT / "performance.json").open("x", encoding="utf8") as stream:
        json.dump(results, stream, indent=2, allow_nan=False)
        stream.write("\n")
