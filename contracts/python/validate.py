"""Reference Python consumer of canonical schemas; no patient data or inference.
Install: pip install -r contracts/python/requirements.txt
Run: python contracts/python/validate.py
"""
import json
from pathlib import Path
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource

ROOT = Path(__file__).resolve().parents[1]
SCHEMAS = {p.name.removesuffix('.schema.json'): json.loads(p.read_text())
           for p in (ROOT / 'v1').glob('*.schema.json')}
REGISTRY = Registry().with_resources((s['$id'], Resource.from_contents(s))
                                     for s in SCHEMAS.values())
VALIDATORS = {}
for name, schema in SCHEMAS.items():
    Draft202012Validator.check_schema(schema)
    VALIDATORS[name] = Draft202012Validator(schema, registry=REGISTRY,
                                          format_checker=FormatChecker())


def semantic_errors(name, data):
    errors = []

    def check(condition, message):
        if not condition:
            errors.append(message)

    if name == 'NormalizedMutation':
        r, a = len(data['referenceAllele']), len(data['alternateAllele'])
        check(data['endPosition'] == data['position'] + r - 1, 'Reference interval mismatch')
        check(data['referenceAllele'] != data['alternateAllele'], 'Identical alleles')
        kind = data['variantType']
        if kind == 'SBS': check(r == a == 1, 'Invalid SBS')
        if kind == 'MNV': check(r == a and r > 1, 'Invalid MNV')
        if kind in ('INS', 'DEL'):
            check(data['referenceAllele'][0] == data['alternateAllele'][0] and
                  (r == 1 and a > r if kind == 'INS' else a == 1 and r > a), 'Invalid anchored indel')
        depth = data['totalReadDepth']
        if depth is not None:
            check(all(x is None or x <= depth for x in
                      (data['referenceReadCount'], data['alternateReadCount'])), 'Read count exceeds depth')
    if name == 'CopyNumberSegment':
        check(data['startPosition'] <= data['endPosition'], 'Reversed interval')
        total, minor, major = [data[k] for k in ('totalCopyNumber', 'minorCopyNumber', 'majorCopyNumber')]
        if minor is not None and major is not None:
            check(minor <= major, 'Minor exceeds major')
            if total is not None: check(abs(total - minor - major) <= 1e-6, 'Copy number sum mismatch')
    if name == 'MutationProfile':
        samples = {s['sampleId']: s for s in data['sampleMetadata']}
        check(len(samples) == len(data['sampleMetadata']), 'Duplicate samples')
        check(len({m['mutationId'] for m in data['mutations']}) == len(data['mutations']), 'Duplicate mutations')
        check(all(s['caseId'] == data['caseId'] for s in samples.values()), 'Case mismatch')
        for record in data['mutations'] + data['copyNumberSegments']:
            sample = samples.get(record['sampleId'])
            check(sample is not None and sample['genomeBuild'] == record['genomeBuild'], 'Sample or assembly mismatch')
    if name == 'KnowledgeGraph':
        ids = {n['id'] for n in data['nodes']}
        check(len(ids) == len(data['nodes']), 'Duplicate node IDs')
        check(len({e['id'] for e in data['edges']}) == len(data['edges']), 'Duplicate edge IDs')
        check(all(e['source'] in ids and e['target'] in ids for e in data['edges']), 'Unknown graph edge endpoint')
    if name == 'ClonalResult':
        clones = {c['cloneId']: c for c in data['clones']}
        check(len(clones) == len(data['clones']), 'Duplicate clones')
        check(sum(c['exclusivePopulationFraction'] or 0 for c in data['clones']) <= 1 + 1e-6, 'Exclusive fractions exceed one')

        def tree_check(parents):
            for child, parent in parents.items():
                seen = {child}
                while parent is not None:
                    if parent not in clones or parent in seen:
                        errors.append('Invalid or cyclic clone relationship')
                        break
                    seen.add(parent)
                    parent = parents.get(parent)
        tree_check({c['cloneId']: c['parentCloneId'] for c in data['clones']})
        for tree in data['alternativeTrees']:
            parents = {}
            for edge in tree['edges']:
                check(edge['childCloneId'] in clones and edge['parentCloneId'] in clones and
                      edge['childCloneId'] not in parents, 'Invalid alternative tree edge')
                parents[edge['childCloneId']] = edge['parentCloneId']
            tree_check(parents)
    if name == 'ResistanceResult':
        for row in data['relationships']:
            check(row['score'] is not None if row['status'] == 'SUPPORTED' else
                  row['score'] is None and not row['supportingEvidenceIds'], 'Invalid resistance availability')
    if name in ('SimulationResult', 'SimulationRequest'):
        times = data['timePoints']
        check(all(a < b for a, b in zip(times, times[1:])), 'Time must increase')
        check(all(s['startTime'] <= s['endTime'] for s in data['hypotheticalTherapySchedule']), 'Reversed therapy interval')
        if name == 'SimulationResult':
            check(len(data['totalTumourBurden']) == len(times) and
                  all(len(t['values']) == len(times) for t in data['populationTrajectories']), 'Trajectory length mismatch')
            if control := data.get('simulatedControl'):
                rows = control['populationTrajectories']
                treated = data['populationTrajectories']
                check(len(control['totalTumourBurden']) == len(times) and len(rows) == len(treated) and
                      all(len(u['values']) == len(times) and u['cloneId'] == t['cloneId'] and
                          u['values'][:1] == t['values'][:1] for u, t in zip(rows, treated)),
                      'Control trajectories must share the treatment grid and initial clone populations')
    if name == 'PredictionResult' and data['classProbabilities']:
        probabilities = data['classProbabilities']
        check(len({p['classId'] for p in probabilities}) == len(probabilities) and
              abs(sum(p['probability'] for p in probabilities) - 1) <= 1e-6, 'Invalid probabilities')
    if name == 'ModuleResult':
        if data['status'] == 'COMPLETED': check(not data['errors'], 'Completed module has errors')
        if data['status'] in ('COMPLETED', 'FAILED', 'SKIPPED', 'CANCELLED'):
            check(data['completedAt'] is not None, 'Missing terminal timestamp')
    if name == 'AnalysisResult':
        names = ('annotations', 'signatures', 'pathways', 'prediction', 'explainability',
                 'clonalEvolution', 'resistanceForecast', 'clinicalEvidence', 'knowledgeGraph', 'cohortComparison')
        modules = [data[k] for k in names]
        statuses = [m['status'] if m else None for m in modules]
        if data['status'] == 'COMPLETED': check(all(s == 'COMPLETED' for s in statuses), 'Unavailable completed analysis')
        if data['status'] == 'PARTIALLY_COMPLETED':
            check('COMPLETED' in statuses and any(s in ('FAILED', 'SKIPPED', 'CANCELLED') for s in statuses), 'Invalid partial result')
        if data['status'] in ('COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED'):
            check(data['timestamps']['completedAt'] is not None, 'Missing analysis terminal timestamp')
        for key in names:
            module = data[key]
            if module: check(module['module'] == key and module['analysisId'] == data['analysisId'], 'Module identity mismatch')

    def walk(schema, value):
        if value is None: return
        if '$ref' in schema:
            ref = schema['$ref']
            if ref.startswith('#/'):
                target = root_schema
                for part in ref[2:].split('/'):
                    target = target[part.replace('~1', '/').replace('~0', '~')]
                walk(target, value)
            else:
                errors.extend(semantic_errors(ref.removesuffix('.schema.json'), value))
            return
        for branch in schema.get('anyOf', []):
            if branch.get('type') != 'null': walk(branch, value)
        if isinstance(value, dict):
            for key, child in schema.get('properties', {}).items():
                if key in value: walk(child, value[key])
        if isinstance(value, list) and 'items' in schema:
            for item in value: walk(schema['items'], item)
    root_schema = SCHEMAS[name]
    if isinstance(data, dict):
        for key, child in root_schema.get('properties', {}).items():
            if key in data: walk(child, data[key])
    if name == 'ModuleResult' and data['status'] == 'COMPLETED':
        branch = next(b for b in root_schema['allOf'] if b['if']['properties'].get('module', {}).get('const') == data['module'])
        walk(branch['then']['properties']['data'], data['data'])
    return errors


def validate_contract(name, data):
    """Return errors; empty list means valid. Never log raw validation errors for real data."""
    errors = [str(e) for e in VALIDATORS[name].iter_errors(data)]
    return errors if errors else semantic_errors(name, data)


if __name__ == '__main__':
    manifest = json.loads((ROOT / 'fixtures/manifest.json').read_text())
    failures = []
    for entry in manifest:
        data = json.loads((ROOT / 'fixtures' / entry['file']).read_text())
        errors = validate_contract(entry['schema'], data)
        if (not errors) != entry['valid']:
            failures.append(entry['file'])
    if failures:
        raise SystemExit('Fixture expectation failures: ' + ', '.join(failures))
    print(f'Python validated {len(SCHEMAS)} schemas and {len(manifest)} synthetic fixtures.')
