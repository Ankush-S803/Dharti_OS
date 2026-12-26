"""The fair queue and the promise to farmers. No database needed."""
import random

import pytest

from app.services.scheduler import DAY, Busy, Job, World, check, fair_queue, make_plan

RES = {"tractor": list(range(1, 9)), "seed_drill": list(range(11, 16)), "harvester": [21, 22], "straw_reaper": [31, 32], "operator": list(range(41, 51))}
DRILL = ("seed_drill", "tractor", "operator")
KINDS = [DRILL, ("tractor", "operator"), ("harvester", "operator"), ("straw_reaper", "tractor", "operator")]


def rush(seed: int, n: int = 20, mixed: bool = False) -> list[Job]:
    r = random.Random(seed)
    return [Job(i, r.choice(KINDS) if mixed else DRILL, (r.uniform(22.45, 22.85), r.uniform(75.6, 76.0)), r.randint(90, 330), r.choice([0, 0, 1]))
            for i in range(n)]


@pytest.mark.parametrize("seed", range(6))
@pytest.mark.parametrize("mixed", [False, True])
def test_plan_has_no_clash_and_keeps_the_promise(seed, mixed):
    jobs, world = rush(seed, mixed=mixed), World(RES)
    plan = make_plan(jobs, world, seconds=1)
    assert not plan["unplaced"]
    assert check({j.id: j for j in jobs}, plan["slots"], world) == []
    assert plan["driving"] <= plan["driving_fair"]
    assert all(s.start <= s.fair_start + 60 and s.start // DAY == s.fair_start // DAY for s in plan["slots"])


def test_only_five_drill_jobs_run_at_once():
    here = (22.66, 75.80)
    slots, _ = fair_queue([Job(i, DRILL, here, 600) for i in range(7)], World(RES))
    assert [s.start // DAY for s in slots] == [0] * 5 + [1] * 2


def test_later_ticket_never_delays_an_earlier_one():
    jobs = rush(3)
    before, _ = fair_queue(jobs[:10], World(RES))
    after, _ = fair_queue(jobs, World(RES))
    assert before == after[:10]


def test_missing_operator_blocks_the_job():
    jobs, world = [Job(1, DRILL, (22.6, 75.8), 60)], World({**RES, "operator": []}, horizon=5)
    assert fair_queue(jobs, world) == ([], [1])


def test_existing_work_and_leave_are_respected():
    world = World({"harvester": [1], "operator": [2]}, busy={1: [Busy(360, 400, 700, (22.7, 75.7))], 2: [Busy(DAY, DAY, 2 * DAY, None)]})
    jobs = [Job(i, ("harvester", "operator"), (22.6, 75.8), 200) for i in range(4)]
    plan = make_plan(jobs, world, 1)
    assert check({j.id: j for j in jobs}, plan["slots"], world) == []
    assert all(s.start // DAY != 1 for s in plan["slots"])


def test_a_drill_rush_needs_less_driving_than_strict_ticket_order():
    plans = [make_plan(rush(seed), World(RES), seconds=2) for seed in range(6)]
    saved = [1 - p["driving"] / p["driving_fair"] for p in plans]
    assert sum(saved) / len(saved) > 0.05


@pytest.mark.parametrize("seed", range(4))
def test_the_part_of_the_day_a_farmer_chose_is_kept(seed):
    r = random.Random(seed)
    slots = [None, (6 * 60 + 90, 10 * 60), (10 * 60, 13 * 60), (13 * 60, 15 * 60)]
    jobs = [Job(j.id, j.kinds, j.place, min(j.minutes, 180), j.first_day, r.choice(slots)) for j in rush(seed, mixed=True)]
    world = World(RES)
    plan = make_plan(jobs, world, seconds=1)
    assert not plan["unplaced"] and check({j.id: j for j in jobs}, plan["slots"], world) == []
    asked = {j.id: j.slot for j in jobs}
    assert all(asked[s.job_id][0] <= s.start % DAY <= asked[s.job_id][1] for s in plan["slots"] if asked[s.job_id])
