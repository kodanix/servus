"""Pure, monotone memory-budget search. No hardware scores or model-name rules."""

from collections.abc import Callable


def largest_fit(limit: int, fits: Callable[[int], bool], *, quantum: int = 256) -> int:
    """Largest feasible aligned value, assuming fits is a monotone predicate.

    Invariant: every index <= low is feasible; every index > high is infeasible.
    Each iteration shrinks [low, high], so termination returns the maximum.
    Zero denotes no feasible allocation. The caller independently verifies it.
    """
    low, high = 0, max(0, limit // quantum)
    while low < high:
        middle = (low + high + 1) // 2
        if fits(middle * quantum):
            low = middle
        else:
            high = middle - 1
    return low * quantum


def within_budgets(estimate: dict[str, int], available: dict[str, int]) -> bool:
    return bool(estimate) and all(
        device in available and size <= available[device] for device, size in estimate.items()
    )
