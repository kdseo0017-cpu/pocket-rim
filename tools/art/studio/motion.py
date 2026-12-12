"""
길 B 2차 · 3차 실험 (실험 단계) — pure motion math for the rigged Tripo otter (character_b2.py, character_b3.py). No
bpy: numpy only, so the rules are unit-tested (tests/test_character_b2.py, tests/test_character_b3.py).

Conventions (armature space of the Tripo / Mixamo rig, = the studio's model space before the shot yaw):
  +z up, the otter faces -y, its LEFT side is +x. Angles in degrees. A gait phase runs 0..1 per full cycle
  (left step + right step); phase 0 = the LEFT foot is planted in front (left heel strike), 0.5 = the right one.

  - remove_horizontal_drift: Tripo's walk / swagger exports are not in place (the Hips travel forward). The straight
    line through the Hips' horizontal track is removed, the sway around it is kept.
  - gait_cycle: one clean loop (start frame, period) in a baked walk, so 4 game frames sample a full cycle.
  - waddle_pose: the procedural "penguin waddle" (config.WADDLE): per-phase bone angles.
  - run_overlay / arm_dirs (3rd): the run A' put on the in-place swagger (config.RUN): arm angles, lean, bounce, tail.
  - arm_ik (3rd): two-bone arm onto a point (the rifle's grip / handguard) with the cartoon stretch.
  - stride_per_cycle / frame_ms (3rd): how far one cycle carries the body, the picture time for a speed.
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


# ---------------------------------------------------------------------------------------------------------------
# 길 B 3차: run (A') overlay on the in-place swagger, arm IK with a cartoon stretch, stride per cycle
# ---------------------------------------------------------------------------------------------------------------


def run_overlay(phase: float, cfg: dict) -> dict:
    """
    What the run (A') puts on top of the in-place swagger at `phase` (0..1, phase 0 = LEFT foot planted in front, as
    the swagger's cycle start), from config.RUN. Same axis conventions as waddle_pose:
      armPitch (left, right) : upper arm swing (degrees, positive = BACK). Opposite to the legs: the left arm is back
                               when the left leg is forward (phase 0), around a constant forward offset armForwardDeg
      armOut                 : upper arm out from hanging straight down (degrees, both arms; see arm_dirs)
      elbow (left, right)    : elbow bend (degrees, 0 = straight; the forearm bends forward), more bent while the arm
                               swings forward
      handIn                 : forearms turned toward the body's midline (degrees, both)
      shoulderKeep           : share of the swagger's own Shoulder (clavicle) rotation kept (0 = held still)
      lean / headCounter     : extra forward lean of the chest (spread over the spine) / the head's counter-tilt
      bob                    : extra lift of the whole body (model units) on top of ground contact, up between contacts
      tailYaw (per bone)     : side swing, opposite to the body's sway, lagging (like the waddle)
      tailPitch              : tail lift (degrees, positive = up): drops while the body rises, flicks up on landing
    """
    w = 2.0 * math.pi * phase
    swing = cfg['armSwingDeg'] * math.cos(w)
    fwd_l = max(0.0, -math.cos(w))  # 1 when the left arm is fully forward (phase 0.5)
    fwd_r = max(0.0, math.cos(w))
    lag = 2.0 * math.pi * (phase - cfg['tailLagFrac'])
    tail = cfg['tailWagDeg'] * math.sin(lag)
    return {
        'armPitch': (swing - cfg['armForwardDeg'], -swing - cfg['armForwardDeg']),
        'armOut': cfg['armOutDeg'],
        'elbow': (cfg['elbowDeg'] + cfg['elbowSwingDeg'] * fwd_l, cfg['elbowDeg'] + cfg['elbowSwingDeg'] * fwd_r),
        'handIn': cfg['handInDeg'],
        'shoulderKeep': cfg['shoulderKeep'],
        'lean': cfg['leanDeg'],
        'headCounter': -cfg['headCounterFrac'] * cfg['leanDeg'],
        'bob': cfg['bobHeight'] * 0.5 * (1.0 - math.cos(2.0 * w)),
        'tailYaw': [tail * f for f in cfg['tailBoneShare']],
        'tailPitch': cfg['tailLiftDeg'] + cfg['tailBounceDeg'] * math.cos(2.0 * lag),
    }


def arm_dirs(out_deg: float, pitch_deg: float, bend_deg: float, hand_in_deg: float, side: float):
    """
    Upper arm and forearm directions (unit vectors in the otter's own frame: it faces -y, its LEFT is +x, +z up) of
    an arm given as angles: `out_deg` out from hanging straight down (toward the arm's side, side = +1 left / -1
    right), then swung by `pitch_deg` about x (positive = back); the forearm bent by `bend_deg` from the upper arm's
    line toward the front (0 = straight), then turned by `hand_in_deg` toward the body's midline. Returns (upper, fore).
    """
    a, p = math.radians(out_deg), math.radians(pitch_deg)
    up = np.array([side * math.sin(a), math.cos(a) * math.sin(p), -math.cos(a) * math.cos(p)])
    fwd = np.array([0.0, -1.0, 0.0])
    pf = fwd - (fwd @ up) * up
    pf /= max(float(np.linalg.norm(pf)), 1e-12)
    b = math.radians(bend_deg)
    fore = math.cos(b) * up + math.sin(b) * pf
    mid = np.array([-side, 0.0, 0.0])
    mp = mid - (mid @ fore) * fore
    n = float(np.linalg.norm(mp))
    if n > 1e-9:
        h = math.radians(hand_in_deg)
        fore = math.cos(h) * fore + math.sin(h) * mp / n
    return up, fore / float(np.linalg.norm(fore))


def arm_ik(joint, target, l1: float, l2: float, pole, max_stretch: float = 1.0, min_bend_deg: float = 0.0) -> dict:
    """
    Two-bone arm toward `target` (all points in one space): shoulder joint -> elbow -> wrist, the elbow bent toward
    `pole` (a direction). Cartoon stretch: when the target is beyond the reach of the arm bent by `min_bend_deg`, both
    segments lengthen by the same factor s <= max_stretch; past that the wrist stops short on the line to the target.
    Returns {'elbow', 'wrist', 'stretch', 'gap' (wrist-to-target distance), 'bendDeg' (0 = straight)}; inputs are not
    modified.
    """
    j = np.asarray(joint, dtype=np.float64)
    t = np.asarray(target, dtype=np.float64)
    d = t - j
    dist = float(np.linalg.norm(d))
    u = d / max(dist, 1e-12)
    cb = math.cos(math.radians(min_bend_deg))
    reach = math.sqrt(l1 * l1 + l2 * l2 + 2.0 * l1 * l2 * cb)  # joint-wrist distance with the elbow bent min_bend
    s = 1.0 if dist <= reach else min(max_stretch, dist / reach)
    a, b = l1 * s, l2 * s
    r = min(dist, s * reach)
    wrist = j + u * r
    p = np.asarray(pole, dtype=np.float64)
    v = p - u * float(p @ u)
    if float(np.linalg.norm(v)) < 1e-9:  # pole along the arm: any perpendicular
        v = np.cross(u, [1.0, 0.0, 0.0] if abs(u[0]) < 0.9 else [0.0, 1.0, 0.0])
    v = v / np.linalg.norm(v)
    ca = max(-1.0, min(1.0, (a * a + r * r - b * b) / (2.0 * a * max(r, 1e-12))))
    alpha = math.acos(ca)
    elbow = j + a * (math.cos(alpha) * u + math.sin(alpha) * v)
    ce = max(-1.0, min(1.0, (a * a + b * b - r * r) / (2.0 * a * b)))
    return {'elbow': elbow, 'wrist': wrist, 'stretch': s, 'gap': float(np.linalg.norm(t - wrist)),
            'bendDeg': 180.0 - math.degrees(math.acos(ce))}


def stride_per_cycle(fwd: np.ndarray) -> dict:
    """
    Ground distance one walk cycle covers if the planted foot never slides. fwd: (S, F) forward coordinate of each
    foot (+ = the travel direction, body-relative: an in-place cycle) at S evenly spaced samples of one closed cycle
    (sample S wraps to 0). On each step k -> k + 1 the planted foot is the one moving BACK the most (a swing foot moves
    forward; heights are not used: Tripo's swing toes dip below the floor); the body moves forward by what it moves
    back. Returns {'stride': the sum, 'backSlip': the sum over steps where even that foot moved forward (0 for a clean
    gait), 'switches': planted-foot changes per cycle}.
    """
    f = np.asarray(fwd, dtype=np.float64)
    n = len(f)
    back = f - np.roll(f, -1, axis=0)  # (S, F) backward motion of each foot over step k -> k + 1
    foot = np.argmax(back, axis=1)
    adv = back[np.arange(n), foot]
    return {'stride': float(adv.sum()), 'backSlip': float(-adv[adv < 0].sum()),
            'switches': int((foot != np.roll(foot, -1)).sum())}


def frame_ms(stride: float, speed: float, frames: int) -> float:
    """Milliseconds per picture so `frames` pictures (one cycle) cover `stride` tiles at `speed` tiles per second."""
    return 1000.0 * stride / speed / frames
