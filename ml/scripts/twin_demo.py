"""Export explicitly synthetic scenarios from the same engine used by clonal_main."""
import json
from pathlib import Path

from app.services.clonal_simulation import simulate

ids = ["C1", "C2", "C3", "C4"]
clones = [
    {"cloneId": key, "parentCloneId": parent, "cellularPrevalence": ccf,
     "exclusivePopulationFraction": fraction, "mutationIds": [f"demo-{key}"]}
    for key, parent, ccf, fraction in zip(ids, [None, "C1", "C1", "C2"],
                                         [1, .40, .18, .10], [.42, .30, .18, .10], strict=True)
]
mutations = [
    {"mutationId": f"demo-{key}", "gene": gene, "vaf": clone["cellularPrevalence"]/2,
     "totalCopyNumber": 2}
    for key, gene, clone in zip(ids, ["TP53", "KRAS", "PIK3CA", "PTEN"], clones, strict=True)
]
effects = {"Agent A": [.06, .025, .005, .01], "Agent B": [.01, .055, .04, .03]}
scenarios = {}
for name, agents in {"Sequential A → B": ["Agent A", "Agent B"], "Untreated": [],
                     "Agent A": ["Agent A"], "Agent B": ["Agent B"],
                     "Rotation": ["Agent A", "Agent B"] * 3}.items():
    request = dict(analysisId="synthetic", timeUnit="days", timePoints=list(range(43)),
                   clonalResult=dict(analysisId="synthetic", clones=clones),
                   resistanceResult=dict(analysisId="synthetic"),
                   scenarioConfiguration=dict(parameterProvenance="hypothetical",
                       netGrowthRatesPerDay=dict(zip(ids, [.015, .022, .025, .032])),
                       drugKillRatesPerDay={k: dict(zip(ids, effects[k])) for k in dict.fromkeys(agents)}),
                   hypotheticalTherapySchedule=[
                       dict(drugId=a, startTime=i*42/len(agents), endTime=(i+1)*42/len(agents),
                            exposure=None, exposureUnit=None) for i, a in enumerate(agents)])
    result = simulate(request)
    result.pop("simulationId")
    scenarios[name] = result
target = Path(__file__).resolve().parents[2] / "frontend/src/components/twin/demo.json"
target.parent.mkdir(exist_ok=True, parents=True)
target.write_text(json.dumps(dict(sample="SYN-042", clones=clones, mutations=mutations,
                                  scenarios=scenarios), indent=2, allow_nan=False)+"\n", encoding="utf8")
