"""Compare caller-supplied hypothetical schedules at identical time points."""
import argparse
import json
import sys
from copy import deepcopy
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.services.clonal_simulation import simulate  # noqa: E402
from app.services.contract_validation import validate  # noqa: E402


def compare(request: dict, schedules: dict[str, list[dict]]) -> dict:
    if not schedules:
        raise ValueError("At least one comparison schedule required")
    outputs = {}
    for name, schedule in schedules.items():
        payload = deepcopy(request)
        payload["hypotheticalTherapySchedule"] = schedule
        config = payload["scenarioConfiguration"]
        drugs = {phase["drugId"] for phase in schedule}
        config["drugKillRatesPerDay"] = {
            key: value for key, value in config["drugKillRatesPerDay"].items() if key in drugs
        }
        validate("SimulationRequest", payload)
        result = simulate(payload)
        validate("SimulationResult", result)
        burden = np.asarray(result["totalTumourBurden"])
        populations = np.array([row["values"] for row in result["populationTrajectories"]])
        fractions = np.divide(populations, burden, out=np.zeros_like(populations),
                              where=burden > 0)
        outputs[name] = {
            "finalBurden": float(burden[-1]),
            "burdenAreaUnderCurve": float(np.trapezoid(burden, result["timePoints"])),
            "fishplotFractions": {
                row["cloneId"]: fractions[i].tolist()
                for i, row in enumerate(result["populationTrajectories"])
            },
            "simulation": result,
        }
    return {"researchOnly": True, "comparisons": outputs,
            "notes": ["Common horizon, initial conditions and requested grid",
                      "No clinical treatment recommendation or winner is produced"]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, help="JSON with request and schedules")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    content = json.loads(args.manifest.read_text(encoding="utf-8"))
    result = compare(content["request"], content["schedules"])
    with args.output.open("x", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2, allow_nan=False)


if __name__ == "__main__":
    main()
