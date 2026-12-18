"""Explicit reference-aware preprocessing; emits a new VCF and source mapping.

No persistence or mutation of historical profiles. MAF unanchored insertion
coordinates must explicitly follow the between-bases convention documented in
REFERENCE_DATA_SETUP.md before this utility is used.
"""
import argparse
import json
from pathlib import Path

from app.services.reference_normalization import ReferenceNormalizer

from ml.signatures.input_parser import records


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--fasta', type=Path, required=True)
    parser.add_argument('--genome-build', choices=['GRCh37', 'GRCh38'], required=True)
    parser.add_argument('--allow-unanchored-between-bases', action='store_true')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--mapping', type=Path, required=True)
    args = parser.parse_args()
    normalizer = ReferenceNormalizer(args.fasta, args.genome_build)
    mapping, lines = [], ['##fileformat=VCFv4.2', f'##reference={args.genome_build}',
                          '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tDERIVED_RESEARCH']
    try:
        for index, record in enumerate(records(args.input, args.genome_build), 1):
            try:
                if 'error' in record:
                    raise ValueError(record['error'])
                result = normalizer.normalize(record['chrom'], record['pos'], record['ref'], record['alt'],
                                              build=args.genome_build, unanchored=args.allow_unanchored_between_bases)
                result['sourceRecord'] = record
                result['derivedRecordId'] = f'derived_{index}'
                mapping.append(result)
                row = result['normalized']
                lines.append(f"{row['chromosome']}\t{row['position']}\tderived_{index}\t{row['referenceAllele']}\t{row['alternateAllele']}\t.\tPASS\t.\tGT\t.")
            except ValueError as error:
                mapping.append({'sourceRecord': record, 'status': 'unresolved', 'reason': str(error)})
    finally:
        normalizer.close()
    with args.output.open('x') as stream:
        stream.write('\n'.join(lines) + '\n')
    with args.mapping.open('x') as stream:
        json.dump({'normalizationVersion': 'reference-normalization-1', 'genomeBuild': args.genome_build,
                   'records': mapping, 'measurementPolicy': 'Genotype is unknown (.); read counts, VAF, purity and CN require independent validated inputs'}, stream, indent=2)


if __name__ == '__main__':
    main()
