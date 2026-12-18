from typing import Self

from pydantic import Field, PositiveInt, model_validator

from app.schemas.common import Build, Contract, Fraction, Identifier


class Mutation(Contract):
    """One alternate allele, 1-based inclusive coordinates on the stated build."""

    sample_id: Identifier
    chromosome: Identifier
    position: PositiveInt
    end_position: PositiveInt
    reference_allele: Identifier
    alternate_allele: Identifier
    genome_build: Build
    gene_symbol: Identifier | None = None
    variant_classification: Identifier | None = None
    variant_type: Identifier | None = None
    variant_allele_frequency: Fraction | None = None
    total_read_depth: int | None = Field(None, ge=0)
    alternate_read_count: int | None = Field(None, ge=0)
    total_copy_number: float | None = Field(None, ge=0)
    minor_copy_number: float | None = Field(None, ge=0)
    mutation_multiplicity: float | None = Field(None, gt=0)
    tumor_purity: Fraction | None = Field(None, gt=0)

    @model_validator(mode="after")
    def consistent(self) -> Self:
        if self.end_position < self.position:
            raise ValueError("Reversed coordinates")
        if self.reference_allele == self.alternate_allele:
            raise ValueError("Alleles must differ")
        for part, total in ((self.alternate_read_count, self.total_read_depth),
                            (self.minor_copy_number, self.total_copy_number)):
            if part is not None and total is not None and part > total:
                raise ValueError("Component exceeds total")
        return self


class MutationBatch(Contract):
    mutations: list[Mutation] = Field(min_length=1)

    @model_validator(mode="after")
    def one_sample(self) -> Self:
        if len({(m.sample_id, m.genome_build) for m in self.mutations}) != 1:
            raise ValueError("Expected one sample and one build")
        return self
