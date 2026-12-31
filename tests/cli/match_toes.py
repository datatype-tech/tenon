"""Test equivalent clearances for a movable toe and a much smaller joint range."""


def exercise(data, sample):
    plant = data["plant"]
    plant["sole"] = {}
    left = dict(foot="FootL", joint="ToeL")
    right = dict(foot="FootR", joint="ToeR", limit=10)
    plant["toes"] = [left, right]
    step = dict(dt=1/60, repeat=34, surface=dict(id=8, heights=[0, .02, .02, 0, 0]))
    result = sample([step])
    feet = result["plant"]["feet"]
    for foot, degrees, name in zip(feet, [27.81253, 10.0], ["ToeL", "ToeR"]):
        assert result["nodes"][foot["toe"]]["name"] == name
        assert abs(foot["bend"]-degrees) < 1e-4 and abs(foot["bendTarget"]-foot["bend"]) < 1e-4
        assert abs(foot["probes"][1][1]-.02) < 1e-5
    assert abs(feet[0]["probes"][0][1]) < 1e-5 and feet[1]["probes"][0][1] > .01
    free = dict(dt=1/60, surface=dict(id=8, heights=[0, -2, -2, 0, 0]))
    assert all("bendTarget" not in f for f in sample([step, free])["plant"]["feet"])
    for bad in ([], [left, left], [dict(left, joint="ToeR")], [dict(left, joint=5)],
                [dict(left, limit=.001)], [dict(left, limit=61)], [dict(left, angle=1)]):
        plant["toes"] = bad
        try:
            sample([step], False)
        except AssertionError as error:
            raise AssertionError(f"Invalid toe binding accepted or failed incorrectly {bad!r}") from error
    del plant["sole"]
    plant["toes"] = [left]
    sample([step], False)
    del plant["toes"]
