"""Apply process-local compute controls without throttling the web interface."""

import os


def prepare_environment(policy):
    threads = policy.threads(os.cpu_count() or 1)
    for name in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[name] = str(threads)
    return threads


def configure_torch(policy):
    import torch

    torch.set_num_threads(policy.threads(os.cpu_count() or 1))
    if torch.cuda.is_available():
        for device in range(torch.cuda.device_count()):
            torch.cuda.set_per_process_memory_fraction(policy.percent / 100, device)
