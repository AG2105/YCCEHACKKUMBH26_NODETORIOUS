"""Create a verified synthetic JSON/Postman demo against the live clonal API."""
import argparse
import json
import socket
import subprocess
import sys
import time
from copy import deepcopy
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.services.clonal_analysis import infer, phylogeny, resistance
from app.services.contract_validation import validate


def build():
    fixtures = ROOT.parent / "contracts/fixtures"
    request = json.loads((fixtures / "ProfileAnalysisRequest.valid.json").read_text())
    profile = request["profile"]
    sample = profile["sampleMetadata"][0]
    sample.update(tumourPurity=.8, cancerType="SYNTHETIC_DEMO_CANCER")
    multiplicities = {}
    sample["metadata"]["clonality"] = {"mutationMultiplicities": multiplicities}
    template = profile["mutations"][0]
    rows = []
    for i, vaf in enumerate([.36]*24 + [.08]*12):
        row = deepcopy(template)
        row.update(mutationId=f"synthetic-demo-{i}", position=100+i, endPosition=100+i,
                   vaf=vaf, totalCopyNumber=2, minorCopyNumber=1, totalReadDepth=1000,
                   alternateReadCount=round(vaf*1000), referenceReadCount=1000-round(vaf*1000),
                   sourceRecordId=f"synthetic-file1:record{i+1}:alt1")
        rows.append(row)
        multiplicities[row["mutationId"]] = 1
    profile["mutations"] = rows
    profile["dataQuality"].update(recordCount=36, acceptedCount=36)
    inferred = infer(request)
    tree_request = {"schemaVersion": "1.0.0", "analysisId": request["analysisId"],
                        "profile": profile, "clonalResult": inferred}
    tree = phylogeny(tree_request)
    evidence_template = json.loads((fixtures/"ClinicalEvidence.valid.json").read_text())
    evidence, assays = [], []
    for i, clone in enumerate(tree["clones"]):
        entry = deepcopy(evidence_template)
        entry.update(evidenceId=f"synthetic-assay-{i}", sourceRecordId=f"synthetic-record-{i}",
                     cancerType=sample["cancerType"], therapyIds=["synthetic:agent"],
                     publicationIds=["synthetic:publication"], datasetVersion="synthetic-demo-v1")
        entry["molecularProfile"]["mutationIds"] = [clone["mutationIds"][0]]
        evidence.append(entry)
        assays.append({"cloneId": clone["cloneId"], "drugId": "synthetic:agent", "durationDays": 2,
                           "initialPopulation": 1, "controlPopulations": [2, 2, 2],
                           "treatedPopulations": [1, 1, 1] if i == 0 else [2, 2, 2],
                           "evidenceIds": [entry["evidenceId"]]})
    response_profile = deepcopy(profile)
    response_profile["sampleMetadata"][0]["metadata"]["quantitativeResponseAssays"] = assays
    response_request = {"schemaVersion": "1.0.0", "analysisId": request["analysisId"],
                            "profile": response_profile, "clonalResult": tree,
                            "drugIds": ["synthetic:agent"], "clinicalEvidence": evidence}
    simulation = {
        "schemaVersion": "1.0.0", "analysisId": request["analysisId"], "clonalResult": tree,
        "resistanceResult": resistance(response_request), "researchOnly": True,
        "scenarioConfiguration": {"parameterProvenance": "assay-derived", "assayCalibration": {
            "resistanceRequest": response_request, "baselineDrugId": "synthetic:agent"}},
        "hypotheticalTherapySchedule": [{"drugId": "synthetic:agent", "startTime": 0, "endTime": 2,
                                         "exposure": None, "exposureUnit": None}],
        "timePoints": [0, 1, 2], "timeUnit": "days"}
    missing = deepcopy(request)
    missing["profile"]["sampleMetadata"][0]["tumourPurity"] = None
    return [
        ("01_health", "/health", None, 200, "ServiceHealth"),
        ("02_clonality", "/clonality/infer", request, 200, "ClonalResult"),
        ("03_phylogeny", "/phylogeny/reconstruct", tree_request, 200, "ClonalResult"),
        ("04_assay_response", "/resistance/forecast", response_request, 200, "ResistanceResult"),
        ("05_simulation", "/simulation/run", simulation, 200, "SimulationResult"),
        ("06_missing_purity", "/clonality/infer", missing, 503, "ServiceError"),
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start-server", action="store_true")
    parser.add_argument("--base-url", default="http://127.0.0.1:8002")
    parser.add_argument("--output", type=Path, default=ROOT/"demo/clonal")
    args = parser.parse_args()
    opener = build_opener(ProxyHandler({}))
    server = None
    if args.start_server:
        if args.base_url != "http://127.0.0.1:8002":
            parser.error("Temporary server requires the default URL")
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", 8002)) == 0:
                parser.error("Port 8002 in use. Omit --start-server to reuse your service.")
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.clonal_main:app",
                                   "--host", "127.0.0.1", "--port", "8002"],
                                  cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(200):
            try:
                with opener.open(args.base_url+"/health", timeout=1) as r:
                    assert json.load(r)["service"] == "clonal-ml"
                break
            except (URLError, TimeoutError) as exc:
                if ((server is None and isinstance(exc, URLError))
                        or (server is not None and server.poll() is not None)):
                    raise RuntimeError("Start the service or use --start-server") from None
                time.sleep(.1)
        else:
            raise RuntimeError("Startup timeout")
        outputs, items = {}, []
        args.output.mkdir(parents=True, exist_ok=True)
        for name, path, body, status, contract in build():
            headers = {"Content-Type": "application/json", "X-Request-ID": "synthetic-clonal-demo"}
            request = Request(args.base_url+path, headers=headers,
                              data=json.dumps(body).encode() if body is not None else None)
            try:
                response = opener.open(request, timeout=60)
            except HTTPError as exc:
                response = exc
            with response:
                assert response.status == status, name
                result = json.load(response)
            validate(contract, result)
            outputs[name] = result
            if body is not None:
                (args.output/f"{name}.request.json").write_text(json.dumps(body, indent=2))
            (args.output/f"{name}.expected.json").write_text(json.dumps(result, indent=2))
            postman_request = {
                "method": "POST" if body is not None else "GET",
                "header": [{"key": k, "value": v} for k, v in headers.items()],
                "url": "{{baseUrl}}"+path,
            }
            if body is not None:
                postman_request["body"] = {"mode": "raw", "raw": json.dumps(body, indent=2),
                                           "options": {"raw": {"language": "json"}}}
            checks = [
                f'pm.test("HTTP {status}", () => pm.response.to.have.status({status}));',
                'const data = pm.response.json();',
                'pm.test("Schema version", () => pm.expect(data.schemaVersion).to.eql("1.0.0"));',
            ]
            if name == "02_clonality":
                checks += ['pm.test("CCF 0.9 and 0.2", () => { pm.expect(data.clones.length).to.eql(2); pm.expect(data.clones[0].cellularPrevalence).to.be.closeTo(0.9, 1e-6); pm.expect(data.clones[1].cellularPrevalence).to.be.closeTo(0.2, 1e-6); });']
            if name == "03_phylogeny":
                checks += ['pm.test("Parent and exclusive fraction", () => { pm.expect(data.clones[1].parentCloneId).to.eql(data.clones[0].cloneId); pm.expect(data.clones[0].exclusivePopulationFraction).to.be.closeTo(0.7, 1e-6); });']
            if name == "04_assay_response":
                checks += ['pm.test("Measured assay ratios", () => { pm.expect(data.relationships[0].score).to.be.closeTo(0.5, 1e-6); pm.expect(data.relationships[1].score).to.be.closeTo(1, 1e-6); });']
            if name == "05_simulation":
                checks += ['pm.test("Final total burden 1.1", () => pm.expect(data.totalTumourBurden.slice(-1)[0]).to.be.closeTo(1.1, 1e-6));']
            checks.extend((ROOT / "scripts/postman_visualizer.js").read_text(encoding="utf-8").splitlines())
            items.append({"name": name, "request": postman_request, "event": [{
                "listen": "test", "script": {"type": "text/javascript", "exec": checks}}]})
            print(name, status, "canonical output verified")
        clones = outputs["02_clonality"]["clones"]
        assert len(clones) == 2
        assert abs(clones[0]["cellularPrevalence"]-.9) < 1e-8
        assert abs(clones[1]["cellularPrevalence"]-.2) < 1e-8
        tree = outputs["03_phylogeny"]["clones"]
        assert tree[1]["parentCloneId"] == tree[0]["cloneId"]
        assert abs(tree[0]["exclusivePopulationFraction"]-.7) < 1e-8
        ratios = outputs["04_assay_response"]["relationships"]
        assert abs(ratios[0]["score"]-.5) < 1e-8 and abs(ratios[1]["score"]-1) < 1e-8
        sim = outputs["05_simulation"]
        assert abs(sim["populationTrajectories"][0]["values"][-1]-.7) < 1e-7
        assert abs(sim["populationTrajectories"][1]["values"][-1]-.4) < 1e-7
        assert abs(sim["totalTumourBurden"][-1]-1.1) < 1e-7
        collection = {
            "info": {"name": "Clonal research visualizations",
                     "description": "Synthetic data. Expected snapshots captured from the actual API.",
                     "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
            "variable": [{"key": "baseUrl", "value": args.base_url, "type": "string"}],
            "item": items}
        (args.output/"Clonal.postman_collection.json").write_text(json.dumps(collection, indent=2))
        summary = {"synthetic": True, "verifiedAgainstLiveAPI": True, "requestsPassed": 6,
                   "expectedCCF": [.9, .2], "expectedExclusiveFractions": [.7, .2],
                   "expectedAssayRatios": [.5, 1], "expectedFinalPopulations": [.7, .4],
                   "expectedFinalBurden": 1.1, "missingPurityHTTP": 503,
                   "notes": ["UUIDs, timestamps and numerical rounding may vary",
                             "All measurements and evidence are synthetic demo data"]}
        (args.output/"verification.json").write_text(json.dumps(summary, indent=2))
        print("Mathematical checks passed. Files saved to", args.output)
    finally:
        if server is not None:
            server.terminate()
            server.wait(timeout=10)
            print("Temporary demo server stopped")


if __name__ == "__main__":
    main()
