from servus.modules.insights.hardware import Hardware


def test_hardware_uses_timed_cpu_sample_and_shares_cached_readings(app, monkeypatch):
    intervals = []
    monkeypatch.setattr(
        "servus.modules.insights.hardware.psutil.cpu_percent",
        lambda interval: intervals.append(interval) or 63,
    )
    monkeypatch.setattr("servus.modules.insights.hardware.gpu_info", lambda: {"percent": None})
    hardware = Hardware(app.state.store)
    first = hardware.sample()
    assert first["cpu_percent"] == 63
    assert hardware.sample() is first
    assert intervals == [0.1]
    hardware.sampled_at -= 2
    assert hardware.sample()["cpu_percent"] == 63 and intervals == [0.1, 0.1]
