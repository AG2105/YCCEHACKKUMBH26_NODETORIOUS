from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from torch import Tensor
    from torch.nn import Module
    from torch_geometric.data import Data


def score_graph(graph: Data, model: Module) -> Tensor:
    """TODO Evaluate a separately trained PyTorch Geometric model in node order."""
    raise NotImplementedError("score_graph")
