"""The scheduler. Two steps, no database code.

Step 1, fair queue: place jobs in ticket order, each in the earliest slot that fits.
Step 2, less driving: Google OR-Tools reorders jobs inside a day, under one promise:
        same day, and never more than MAX_SHIFT minutes later than the fair slot.

Time is measured in minutes from midnight at the start of day 0.
"""
from collections import defaultdict
from dataclasses import dataclass, field, replace

from ortools.sat.python import cp_model

from .geo import BASE, travel_minutes

DAY = 1440


@dataclass(frozen=True)
class Job:
    id: int
    kinds: tuple[str, ...]              # what one job needs, for example drill + tractor + operator
    place: tuple[float, float]
    minutes: int
    first_day: int = 0
    slot: tuple[int, int] | None = None # the farmer's part of the day: first and last start, in minutes from midnight


@dataclass(frozen=True)
class Slot:
    job_id: int
    start: int
    end: int
    fair_start: int
    crew: tuple[int, ...]               # resource ids, in the same order as Job.kinds
    travel: tuple[int, ...] = ()        # driving minutes before the job, for each crew member


@dataclass(frozen=True)
class Busy:
    """Something already on the calendar. place is None for leave or repair."""
    block_start: int                    # includes driving
    start: int
    end: int
    place: tuple[float, float] | None


@dataclass
class World:
    resources: dict[str, list[int]]                         # kind -> resource ids
    busy: dict[int, list[Busy]] = field(default_factory=dict)
    day_start: int = 6 * 60
    day_end: int = 18 * 60
    now: int = 0                                            # nothing may start before this
    kmph: float = 20
    max_shift: int = 60
    horizon: int = 45


def _windows(world: World, taken: list[Busy], job: Job, day: int) -> list[tuple[int, int]]:
    """When could this one machine or person start the job? Returns (earliest, latest) start times."""
    opens = max(day * DAY + world.day_start, world.now)
    closes = day * DAY + world.day_end
    today = sorted((b for b in taken if b.end > opens and b.block_start < closes), key=lambda b: b.block_start)
    free_at, place, out = opens, BASE, []
    for nxt in [*today, None]:
        earliest = free_at + travel_minutes(place, job.place, world.kmph)
        latest = closes - job.minutes
        if nxt:
            latest = nxt.block_start - job.minutes
            if nxt.place:
                latest = min(latest, nxt.start - travel_minutes(job.place, nxt.place, world.kmph) - job.minutes)
        if job.slot:
            earliest, latest = max(earliest, day * DAY + job.slot[0]), min(latest, day * DAY + job.slot[1])
        if earliest <= latest:
            out.append((earliest, latest))
        if nxt:
            free_at, place = max(free_at, nxt.end), nxt.place or place
    return out


def fair_queue(jobs: list[Job], world: World) -> tuple[list[Slot], list[int]]:
    """Jobs must already be in queue order. A later job never moves an earlier one."""
    busy: dict[int, list[Busy]] = defaultdict(list, {r: list(b) for r, b in world.busy.items()})
    slots, unplaced = [], []
    for job in jobs:
        best = None
        for day in range(job.first_day, world.horizon):
            windows = {r: _windows(world, busy[r], job, day) for kind in job.kinds for r in world.resources.get(kind, [])}
            for t in sorted({w[0] for ws in windows.values() for w in ws}):
                crew = []
                for kind in job.kinds:
                    free = [r for r in world.resources.get(kind, []) if any(a <= t <= b for a, b in windows[r])]
                    if not free:
                        break
                    # prefer whoever is already nearest, so the same team stays together
                    crew.append(min(free, key=lambda r: (_drive_to(world, busy[r], job, t), r)))
                else:
                    best = (t, tuple(crew))
                    break
            if best:
                break
        if best is None:
            unplaced.append(job.id)
            continue
        t, crew = best
        for r in crew:
            busy[r].append(Busy(t, t, t + job.minutes, job.place))
        slots.append(Slot(job.id, t, t + job.minutes, t, crew))
    return slots, unplaced


def _drive_to(world: World, taken: list[Busy], job: Job, t: int) -> int:
    before = [b for b in taken if b.end <= t and b.end // DAY == t // DAY and b.place]
    place = max(before, key=lambda b: b.end).place if before else BASE
    return travel_minutes(place, job.place, world.kmph)


def less_driving(jobs: dict[int, Job], slots: list[Slot], world: World, seconds: float = 2.0) -> list[Slot]:
    """Reorder same-type jobs inside a day, only where nobody loses more than max_shift."""
    result = {s.job_id: s for s in slots}
    by_day: dict[tuple, list[Slot]] = defaultdict(list)
    for s in slots:
        by_day[s.start // DAY, jobs[s.job_id].kinds].append(s)
    for (day, kinds), group in by_day.items():
        opens, closes = day * DAY + world.day_start, day * DAY + world.day_end
        others = {r for s in slots if s.start // DAY == day and jobs[s.job_id].kinds != kinds for r in s.crew}
        fixed = others | {r for r, taken in world.busy.items() if any(b.end > opens and b.block_start < closes for b in taken)}
        movable = list(group)
        while stuck := [s for s in movable if fixed & set(s.crew)]:     # a job that must stay also keeps its crew
            fixed |= {r for s in stuck for r in s.crew}
            movable = [s for s in movable if s not in stuck]
        if len(movable) > 1:
            # the queue mixes drills, tractors and operators, so make new teams that stay together all day
            teams = list(zip(*(sorted({s.crew[i] for s in movable}) for i in range(len(kinds)))))
            for s in _route(jobs, movable, teams, world, day, seconds):
                result[s.job_id] = s
    return [result[s.job_id] for s in slots]


def _route(jobs: dict[int, Job], slots: list[Slot], teams: list[tuple[int, ...]], world: World, day: int, seconds: float) -> list[Slot]:
    opens, closes = max(day * DAY + world.day_start, world.now), day * DAY + world.day_end
    n = len(slots)
    place = [jobs[s.job_id].place for s in slots]
    mins = [jobs[s.job_id].minutes for s in slots]
    home = [travel_minutes(BASE, p, world.kmph) for p in place]
    drive = [[travel_minutes(a, b, world.kmph) for b in place] for a in place]

    m = cp_model.CpModel()
    asked = [jobs[s.job_id].slot or (0, DAY) for s in slots]
    start = [m.new_int_var(max(opens, day * DAY + asked[i][0]), min(closes - mins[i], slots[i].fair_start + world.max_shift, day * DAY + asked[i][1]), "") for i in range(n)]
    arcs, cost, first, follows = [], [], [], {}
    for j in range(n):
        f = m.new_bool_var("")
        first.append(f)
        arcs += [(0, j + 1, f), (j + 1, 0, m.new_bool_var(""))]
        m.add(start[j] >= opens + home[j]).only_enforce_if(f)
        cost.append(home[j] * f)
        for i in range(n):
            if i != j:
                b = follows[i, j] = m.new_bool_var("")
                arcs.append((i + 1, j + 1, b))
                m.add(start[j] >= start[i] + mins[i] + drive[i][j]).only_enforce_if(b)
                cost.append(drive[i][j] * b)
    m.add_multiple_circuit(arcs)
    m.add(sum(first) <= len(teams))
    m.minimize(10 * sum(cost) + sum(start))
    for i, s in enumerate(slots):
        m.add_hint(start[i], s.start)
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = 4
    solver.parameters.random_seed = 1
    if solver.solve(m) not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return slots
    new, spare = [], list(teams)
    for f in range(n):
        if not solver.value(first[f]):
            continue
        crew, i = spare.pop(0), f
        while i is not None:
            t = solver.value(start[i])
            new.append(replace(slots[i], start=t, end=t + mins[i], crew=crew))
            i = next((j for j in range(n) if j != i and solver.value(follows[i, j])), None)
    return new if driving(jobs, new, world) < driving(jobs, slots, world) else slots


def with_travel(jobs: dict[int, Job], slots: list[Slot], world: World) -> list[Slot]:
    """Work out each crew member's own driving time, so that driving is blocked on the calendar too."""
    busy: dict[int, list[Busy]] = defaultdict(list, {r: list(b) for r, b in world.busy.items()})
    for s in slots:
        for r in s.crew:
            busy[r].append(Busy(s.start, s.start, s.end, jobs[s.job_id].place))
    return [replace(s, travel=tuple(_drive_to(world, busy[r], jobs[s.job_id], s.start) for r in s.crew)) for s in slots]


def driving(jobs: dict[int, Job], slots: list[Slot], world: World) -> int:
    """Total driving minutes, counting one vehicle for each team (the operator rides along)."""
    return sum(s.travel[0] for s in with_travel(jobs, slots, world))


def make_plan(jobs: list[Job], world: World, seconds: float = 2.0) -> dict:
    lookup = {j.id: j for j in jobs}
    fair, unplaced = fair_queue(jobs, world)
    final = with_travel(lookup, less_driving(lookup, fair, world, seconds), world)
    problems = check(lookup, final, world)
    if problems:                                            # never trust the optimiser blindly
        final = with_travel(lookup, fair, world)
    return {"slots": final, "unplaced": unplaced, "driving_fair": driving(lookup, fair, world), "driving": driving(lookup, final, world)}


def check(jobs: dict[int, Job], slots: list[Slot], world: World) -> list[str]:
    """Independent check of a finished plan. An empty list means the plan is good."""
    bad, blocks = [], defaultdict(list)
    for r, taken in world.busy.items():
        blocks[r] += [(b.block_start, b.end, "busy") for b in taken]
    for s in slots:
        job, day = jobs[s.job_id], s.start // DAY
        if len(set(s.crew)) != len(job.kinds) or any(r not in world.resources[k] for r, k in zip(s.crew, job.kinds)):
            bad.append(f"job {s.job_id}: wrong crew")
        if s.start < max(world.now, day * DAY + world.day_start) or s.end > day * DAY + world.day_end or day < job.first_day:
            bad.append(f"job {s.job_id}: outside working hours")
        if job.slot and not job.slot[0] <= s.start - day * DAY <= job.slot[1]:
            bad.append(f"job {s.job_id}: not in the part of the day the farmer chose")
        if day != s.fair_start // DAY or s.start > s.fair_start + world.max_shift:
            bad.append(f"job {s.job_id}: breaks the promise to the farmer")
        for r, t in zip(s.crew, s.travel):
            blocks[r].append((s.start - t, s.end, f"job {s.job_id}"))
    for r, items in blocks.items():
        items.sort()
        bad += [f"resource {r}: {a[2]} overlaps {b[2]}" for a, b in zip(items, items[1:]) if b[0] < a[1]]
    return bad
