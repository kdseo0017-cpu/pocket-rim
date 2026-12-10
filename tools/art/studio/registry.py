"""
Sprite registry: every sprite the studio photographs, as data (id, view mode, builder). Asset modules are imported
lazily so this file loads without bpy (tests, contact sheet).

Ids: unit/<individual>/<action><frame>_<r|l>, kit/<kind>/m<mask:02d>[_<side><kind>], building/battery/r<rot>_f<fill%>,
prop/rocks/v<n>.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

UNIT_ACTIONS_COLONIST = (('idle', 1), ('walk', 4), ('aim', 2))
UNIT_ACTIONS_CASUAL = (('idle', 1), ('walk', 4))
UNIT_ACTIONS_RAIDER = (('idle', 1), ('walk', 4), ('aim', 1))

COLONISTS = ('otterA', 'otterB', 'otterC', 'otterD')
CASUALS = ('otterAcasual', 'otterBcasual')
RAIDERS = ('weaselShooter', 'raccoonCommander', 'raccoonSupport', 'hyenaAssault')

#: Cross-kit junctions the WLD-140 defence line needs (sandbag <-> barricade connect as one defence family).
KIT_JUNCTIONS = (
    ('sandbag', 5, {4: 'barricade'}),
    ('sandbag', 5, {1: 'barricade'}),
    ('barricade', 1, {1: 'sandbag'}),
    ('barricade', 4, {4: 'sandbag'}),
)

BATTERY_VARIANTS = tuple((0, f) for f in (0.0, 0.25, 0.5, 0.75, 1.0)) + ((1, 1.0), (2, 1.0), (3, 1.0))


@dataclass(frozen=True)
class SpriteJob:
    id: str
    category: str            # unit / kit / building / prop
    mode: str                # 'ortho' (units) / 'oblique' (environment)
    outline: bool            # baked environment outline (units: display-time outline instead)
    partition: bool          # kit pieces: own / stub partition
    build: Callable = field(compare=False, repr=False)
    breakdown: bool = False  # keep a pass breakdown strip for the contact sheet


def _unit_job(key: str, action: str, frame: int, side: str, breakdown: bool = False) -> SpriteJob:
    def build(st, theta):
        from .assets import critter
        built = critter.build(st, critter.INDIVIDUALS[key], action, frame, 1 if side == 'r' else -1, theta)
        return {'individual': key, 'action': action, 'frame': frame, 'facing': side}, built.sockets

    return SpriteJob(f'unit/{key}/{action}{frame}_{side}', 'unit', 'ortho', False, False, build, breakdown)


def _kit_job(kind: str, mask: int, neighbours: dict[int, str] | None = None, breakdown: bool = False) -> SpriteJob:
    suffix = ''
    if neighbours:
        names = {1: 'N', 2: 'E', 4: 'S', 8: 'W'}
        suffix = '_' + '_'.join(f'{names[b]}{k}' for b, k in sorted(neighbours.items()))

    def build(st, theta):
        from .assets import kit
        return kit.build(st, kind, mask, neighbours), {}

    return SpriteJob(f'kit/{kind}/m{mask:02d}{suffix}', 'kit', 'oblique', True, True, build, breakdown)


def _battery_job(rotation: int, fill: float, breakdown: bool = False) -> SpriteJob:
    def build(st, theta):
        from .assets import battery
        return battery.build(st, rotation, fill), {}

    return SpriteJob(f'building/battery/r{rotation}_f{int(round(fill * 100)):03d}', 'building', 'oblique', True,
                     False, build, breakdown)


def _rock_job(variant: int) -> SpriteJob:
    def build(st, theta):
        from .assets import prop
        return prop.build_rocks(st, variant), {}

    return SpriteJob(f'prop/rocks/v{variant}', 'prop', 'oblique', True, False, build)


def all_jobs() -> list[SpriteJob]:
    jobs: list[SpriteJob] = []
    for key in COLONISTS:
        for action, n in UNIT_ACTIONS_COLONIST:
            for f in range(n):
                for side in ('r', 'l'):
                    jobs.append(_unit_job(key, action, f, side, breakdown=(key == 'otterA' and action == 'aim'
                                                                             and f == 0 and side == 'r')))
    for key in CASUALS:
        for action, n in UNIT_ACTIONS_CASUAL:
            for f in range(n):
                for side in ('r', 'l'):
                    jobs.append(_unit_job(key, action, f, side))
    for key in RAIDERS:
        for action, n in UNIT_ACTIONS_RAIDER:
            for f in range(n):
                for side in ('r', 'l'):
                    jobs.append(_unit_job(key, action, f, side))
    for kind in ('wall', 'sandbag', 'barricade', 'firingPlatform'):
        for mask in range(16):
            jobs.append(_kit_job(kind, mask, breakdown=(kind == 'sandbag' and mask == 5)))
    for kind, mask, nb in KIT_JUNCTIONS:
        jobs.append(_kit_job(kind, mask, nb))
    for rotation, fill in BATTERY_VARIANTS:
        jobs.append(_battery_job(rotation, fill, breakdown=(rotation == 0 and fill == 1.0)))
    for v in range(2):
        jobs.append(_rock_job(v))
    return jobs
