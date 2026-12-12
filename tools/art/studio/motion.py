"""
길 B 2차 실험 (실험 단계) — pure motion math for the rigged Tripo otter (character_b2.py). No bpy: numpy only, so the
rules are unit-tested (tests/test_character_b2.py).

Conventions (armature space of the Tripo / Mixamo rig, = the studio's model space before the shot yaw):
  +z up, the otter faces -y, its LEFT side is +x. Angles in degrees. A gait phase runs 0..1 per full cycle
  (left step + right step); phase 0 = the LEFT foot is planted in front (left heel strike), 0.5 = the right one.

  - remove_horizontal_drift: Tripo's walk / swagger exports are not in place (the Hips travel forward). The straight
    line through the Hips' horizontal track is removed, the sway around it is kept.
  - gait_cycle: one clean loop (start frame, period) in a baked walk, so 4 game frames sample a full cycle.
  - waddle_pose: the procedural "penguin waddle" (config.WADDLE): per-phase bone angles.
"""

from __future__ import annotations

import math

import numpy as np


# ---------------------------------------------------------------------------------------------------------------
# in place
# ---------------------------------------------------------------------------------------------------------------


def remove_horizontal_drift(pos: np.ndarray, t: np.ndarray, rest_xy=None, fit: np.ndarray | None = None) -> np.ndarray:
    """
    Horizontal correction (N, 2) that puts a travelling root track in place.

    pos: (N, 3) root (Hips) positions, t: (N,) times. A least-squares line a + b t is fitted to x and to y over the
    `fit` samples (default: all); correction_i = rest_xy - (a + b t_i). Adding it to pos[:, :2] leaves only the sway
    around the line, centred on rest_xy (default: the fitted line's value at the mean time, i.e. no net shift). The
    vertical axis is never touched; the inputs are not modified.
    """
    pos = np.asarray(pos, dtype=np.float64)
    t = np.asarray(t, dtype=np.float64)
    m = np.ones(len(t), dtype=bool) if fit is None else np.asarray(fit, dtype=bool)
    A = np.column_stack([np.ones(int(m.sum())), t[m]])
    coef, *_ = np.linalg.lstsq(A, pos[m, :2], rcond=None)  # (2, 2): rows a, b
    line = coef[0][None, :] + t[:, None] * coef[1][None, :]
    centre = coef[0] + coef[1] * t[m].mean() if rest_xy is None else np.asarray(rest_xy, dtype=np.float64)
    return centre[None, :] - line


# ---------------------------------------------------------------------------------------------------------------
# gait cycle in a baked walk
# ---------------------------------------------------------------------------------------------------------------


def gait_period(feats: np.ndarray, pmin: int, pmax: int) -> tuple[int, float]:
    """
    The loop length (frames) of a baked walk: the lag P in [pmin, pmax] whose pose difference |f(t) - f(t + P)|^2,
    averaged over every t, is smallest. feats: (N, D) per-frame pose features (e.g. every bone's local quaternion).
    Returns (P, mean cost). Ties: the shorter lag.
    """
    f = np.asarray(feats, dtype=np.float64)
    n = len(f)
    best = (pmin, math.inf)
    for p in range(pmin, min(pmax, n - 2) + 1):
        c = float(np.mean(np.sum((f[p:] - f[:n - p]) ** 2, axis=1)))
        if c < best[1] - 1e-12:
            best = (p, c)
    return best


def left_contact_frame(stride: np.ndarray, period: int) -> int:
    """
    Phase-0 frame of the cycle nearest the middle of the clip: the frame where the left foot is furthest in front of
    the right one (stride = left-foot forwardness minus right-foot forwardness), searched in the period-long window
    centred on the clip (start-up / stop transients sit at the ends of Tripo clips). Ties: the earlier frame.
    """
    s = np.asarray(stride, dtype=np.float64)
    n = len(s)
    lo = max(0, (n - period) // 2)
    hi = min(n - period, lo + period) if n > period else n
    hi = max(hi, lo + 1)
    return int(lo + np.argmax(s[lo:hi]))


def cycle_times(t0: float, period: float, frames: int) -> list[float]:
    """`frames` evenly spaced sample times over one cycle starting at t0 (the last sample stops one step short of
    t0 + period, so the loop closes)."""
    return [t0 + period * k / frames for k in range(frames)]


# ---------------------------------------------------------------------------------------------------------------
# procedural penguin waddle
# ---------------------------------------------------------------------------------------------------------------


def waddle_pose(phase: float, cfg: dict) -> dict:
    """
    Bone angles (degrees) of the penguin waddle at `phase` (0..1), from config.WADDLE. Rotation axes are armature axes
    (character_b2 turns them into each bone's own frame):
      hipsRoll / spineRoll / headRoll : about +y (positive = lean toward +x, the otter's LEFT)
      thigh / knee / armPitch          : about +x (negative = the limb swings FORWARD, -y)
      armAbduct (left arm; the right arm mirrors it): about +y, negative = the left arm opens outward
      tailYaw (per tail bone)          : about +z (positive = the tail tip swings toward -x, the otter's right)
      shoulder                         : the clavicle (Shoulder) bones — held still
    bob = extra height of the whole body (model units, height 1.0) on top of ground contact.
    """
    w = 2.0 * math.pi * phase
    sway = cfg['swayDeg'] * math.sin(w)  # left foot planted (phase 0..0.5) -> lean over it (left, +)
    bob = cfg['bobHeight'] * 0.5 * (1.0 - math.cos(2.0 * w))  # up at both mid-stances (0.25, 0.75), down at contacts
    stride = cfg['strideDeg'] * math.cos(w)  # left thigh forward at phase 0
    knee_l = cfg['kneeLiftDeg'] * max(0.0, -math.sin(w))  # left leg swings forward during 0.5..1
    knee_r = cfg['kneeLiftDeg'] * max(0.0, math.sin(w))
    flap = cfg['armFlapDeg'] * 0.5 * (1.0 - math.cos(2.0 * w))  # both flippers open at each mid-stance
    arm_swing = cfg['armSwingDeg'] * math.cos(w)  # opposite to the legs: left arm back when the left leg is forward
    lag = 2.0 * math.pi * (phase - cfg['tailLagFrac'])
    tail = cfg['tailWagDeg'] * math.sin(lag)  # body leans left -> tail swings right (toward -x): positive yaw
    return {
        'hipsRoll': sway,
        'spineRoll': -cfg['spineCounterFrac'] * sway,
        'headRoll': -cfg['headCounterFrac'] * sway,
        'bob': bob,
        'thigh': (-stride, stride),
        'knee': (knee_l, knee_r),
        'armAbduct': -(cfg['armRestOpenDeg'] + flap),
        'armPitch': (arm_swing, -arm_swing),
        'tailYaw': [tail * f for f in cfg['tailBoneShare']],
        'tailLift': cfg['tailLiftDeg'],
        'shoulder': cfg['shoulderDeg'],
    }
