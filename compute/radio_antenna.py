"""Antenna model ported from AirTwin_Platform_Initial/core/antenna_config.py.
No global scene paths or source-environment dependencies are imported.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Iterable, Protocol

import numpy as np


class SectorArrayConfig(Protocol):
    mimo_mode: str
    tx_ports: int
    electrical_downtilt: float
    antenna_model: str
    vertical_elements: int | None
    horizontal_elements: int | None
    vertical_beamwidth_deg: float | None
    horizontal_beamwidth_deg: float | None
    vertical_spacing_lambda: float | None
    horizontal_spacing_lambda: float | None


@dataclass(frozen=True)
class AntennaArrayConfig:
    """Physical panel approximation used by Sionna RT.

    ``tx_ports`` is kept as engineering metadata. ``num_rows`` and
    ``num_cols`` describe representative radiating elements and are therefore
    deliberately not inferred as ``tx_ports / polarization``.
    """

    model_name: str
    mimo_mode: str
    tx_ports: int
    num_rows: int
    num_cols: int
    polarization: str
    vertical_beamwidth_deg: float
    horizontal_beamwidth_deg: float
    vertical_spacing: float = 0.5
    horizontal_spacing: float = 0.5
    pattern: str = "airtwin_panel"
    element_vertical_beamwidth_deg: float = 65.0
    max_attenuation_db: float = 30.0
    element_gain_dbi: float = 8.0

    @property
    def physical_elements(self) -> int:
        return self.num_rows * self.num_cols

    @property
    def description(self) -> str:
        polarization = "双极化" if self.polarization == "VH" else "单极化"
        return (
            f"{self.model_name} · {self.num_rows}×{self.num_cols} {polarization} · "
            f"V/H HPBW {self.vertical_beamwidth_deg:g}°/{self.horizontal_beamwidth_deg:g}°"
        )

    @property
    def simulation_key(self) -> tuple:
        """Fields that must be common for a single Sionna scene."""
        return (
            self.num_rows,
            self.num_cols,
            self.polarization,
            self.vertical_spacing,
            self.horizontal_spacing,
            self.pattern,
            self.element_vertical_beamwidth_deg,
            self.horizontal_beamwidth_deg,
            self.max_attenuation_db,
            self.element_gain_dbi,
        )


# Engineering defaults used only when the imported table has no antenna-model
# columns. They represent macro-panel apertures, rather than the old mapping of
# one RF port to one physical vertical element.
_MODE_DEFAULTS = {
    1: ("MACRO-1T-1V65", 1, 1, "V", 65.0, 65.0),
    2: ("MACRO-2T-2V40", 2, 1, "VH", 40.0, 65.0),
    4: ("MACRO-4T-4V20", 4, 1, "VH", 20.0, 65.0),
    8: ("MACRO-8T-8V10", 8, 1, "VH", 10.0, 65.0),
    16: ("MACRO-16T-8V8", 8, 2, "VH", 8.0, 65.0),
    32: ("AAU-32T-8V4H", 8, 4, "VH", 8.0, 25.0),
    64: ("AAU-64T-8V8H", 8, 8, "VH", 8.0, 12.0),
}


def parse_tx_ports(mimo_mode: object, default: int = 1) -> int:
    match = re.search(r"(\d+)\s*T", str(mimo_mode or ""), flags=re.IGNORECASE)
    return max(int(match.group(1)), 1) if match else max(int(default), 1)


def _default_profile(tx_ports: int) -> tuple[str, int, int, str, float, float]:
    if tx_ports in _MODE_DEFAULTS:
        return _MODE_DEFAULTS[tx_ports]
    rows = min(max(tx_ports // 2, 1), 8)
    cols = max(int(math.ceil(tx_ports / max(2 * rows, 1))), 1)
    vertical_bw = max(8.0, 50.8 / max(rows * 0.5, 1.0))
    return (f"MACRO-{tx_ports}T-{rows}V{cols}H", rows, cols, "VH", vertical_bw, 65.0)


def _spacing_for_target_hpbw(element_count: int, target_hpbw_deg: float, fallback: float = 0.5) -> float:
    """Approximate ULA spacing producing the requested composite HPBW.

    The standard broadside approximation HPBW ~= 50.8/(N*d) is sufficient
    for selecting an aperture. Explicit spacings from the engineering table
    always take precedence.
    """
    if element_count <= 1 or target_hpbw_deg <= 0:
        return fallback
    return float(np.clip(50.8 / (element_count * target_hpbw_deg), 0.25, 1.0))


def array_config_for_mode(mimo_mode: object) -> AntennaArrayConfig:
    mode = str(mimo_mode or "1T").strip().upper()
    tx_ports = parse_tx_ports(mode)
    model, rows, cols, polarization, v_bw, h_bw = _default_profile(tx_ports)
    return AntennaArrayConfig(
        model_name=model,
        mimo_mode=mode,
        tx_ports=tx_ports,
        num_rows=rows,
        num_cols=cols,
        polarization=polarization,
        vertical_beamwidth_deg=v_bw,
        horizontal_beamwidth_deg=h_bw,
        vertical_spacing=_spacing_for_target_hpbw(rows, v_bw),
        horizontal_spacing=_spacing_for_target_hpbw(cols, h_bw),
    )


def array_config_for_sector(sector: SectorArrayConfig) -> AntennaArrayConfig:
    base = array_config_for_mode(sector.mimo_mode)
    rows = int(sector.vertical_elements or base.num_rows)
    cols = int(sector.horizontal_elements or base.num_cols)
    v_bw = float(sector.vertical_beamwidth_deg or base.vertical_beamwidth_deg)
    h_bw = float(sector.horizontal_beamwidth_deg or base.horizontal_beamwidth_deg)
    if rows < 1 or cols < 1:
        raise ValueError("Antenna vertical/horizontal element counts must be positive")
    if not (0.1 <= v_bw <= 180.0 and 0.1 <= h_bw <= 360.0):
        raise ValueError("Antenna half-power beamwidth is outside the supported range")
    v_spacing = (
        float(sector.vertical_spacing_lambda)
        if sector.vertical_spacing_lambda is not None
        else _spacing_for_target_hpbw(rows, v_bw, base.vertical_spacing)
    )
    h_spacing = (
        float(sector.horizontal_spacing_lambda)
        if sector.horizontal_spacing_lambda is not None
        else _spacing_for_target_hpbw(cols, h_bw, base.horizontal_spacing)
    )
    if not (0.05 <= v_spacing <= 2.0 and 0.05 <= h_spacing <= 2.0):
        raise ValueError("Antenna element spacing must be between 0.05 and 2 wavelengths")
    return AntennaArrayConfig(
        model_name=str(sector.antenna_model or base.model_name).strip(),
        mimo_mode=sector.mimo_mode,
        tx_ports=sector.tx_ports,
        num_rows=rows,
        num_cols=cols,
        polarization=base.polarization,
        vertical_beamwidth_deg=v_bw,
        horizontal_beamwidth_deg=h_bw,
        vertical_spacing=v_spacing,
        horizontal_spacing=h_spacing,
    )


def common_array_config(sectors: Iterable[SectorArrayConfig]) -> AntennaArrayConfig:
    configs = [array_config_for_sector(sector) for sector in sectors]
    if not configs:
        return array_config_for_mode("1T")
    first = configs[0]
    if any(config.simulation_key != first.simulation_key for config in configs[1:]):
        models = ", ".join(sorted({config.model_name for config in configs}))
        raise ValueError(
            "A single Sionna radio-map run currently requires a common antenna "
            f"panel configuration; imported models/configurations are: {models}"
        )
    return first


_PANEL_PATTERN_REGISTERED = False


def _register_panel_pattern() -> None:
    global _PANEL_PATTERN_REGISTERED
    if _PANEL_PATTERN_REGISTERED:
        return
    import drjit as dr
    import mitsuba as mi
    from sionna.rt import PolarizedAntennaPattern, register_antenna_pattern

    def factory(
        *,
        polarization: str,
        polarization_model: str = "tr38901_2",
        vertical_beamwidth_deg: float = 65.0,
        horizontal_beamwidth_deg: float = 65.0,
        max_attenuation_db: float = 30.0,
        element_gain_dbi: float = 8.0,
    ):
        theta_3db = float(vertical_beamwidth_deg) / 180.0 * math.pi
        phi_3db = float(horizontal_beamwidth_deg) / 180.0 * math.pi

        def vertical_pattern(theta, phi):
            phi = phi + dr.pi
            phi -= dr.floor(phi / (2.0 * dr.pi)) * 2.0 * dr.pi
            phi -= dr.pi
            a_v = -dr.min([12.0 * ((theta - dr.pi / 2.0) / theta_3db) ** 2, max_attenuation_db])
            a_h = -dr.min([12.0 * (phi / phi_3db) ** 2, max_attenuation_db])
            a_db = -dr.min([-(a_v + a_h), max_attenuation_db]) + element_gain_dbi
            return mi.Complex2f(dr.sqrt(dr.power(10.0, a_db / 10.0)), 0)

        return PolarizedAntennaPattern(
            v_pattern=vertical_pattern,
            polarization=polarization,
            polarization_model=polarization_model,
        )

    register_antenna_pattern("airtwin_panel", factory)
    _PANEL_PATTERN_REGISTERED = True


def create_planar_array(config: AntennaArrayConfig):
    from sionna.rt import PlanarArray

    _register_panel_pattern()
    return PlanarArray(
        num_rows=config.num_rows,
        num_cols=config.num_cols,
        vertical_spacing=config.vertical_spacing,
        horizontal_spacing=config.horizontal_spacing,
        pattern=config.pattern,
        polarization=config.polarization,
        vertical_beamwidth_deg=config.element_vertical_beamwidth_deg,
        horizontal_beamwidth_deg=config.horizontal_beamwidth_deg,
        max_attenuation_db=config.max_attenuation_db,
        element_gain_dbi=config.element_gain_dbi,
    )


def electrical_tilt_weights(config: AntennaArrayConfig, tilt_deg: float) -> np.ndarray:
    """Return unit-norm fixed-beam weights for positive RET downtilt."""
    row_indices = np.arange(config.num_rows, dtype=float)
    z_positions = (
        -config.vertical_spacing * row_indices
        + (config.num_rows - 1.0) * config.vertical_spacing / 2.0
    )
    phase = 2.0 * math.pi * z_positions * math.sin(math.radians(float(tilt_deg)))
    physical = np.repeat(np.exp(1j * phase), config.num_cols)
    pattern_count = 2 if config.polarization == "VH" else 1
    weights = np.tile(physical, pattern_count).astype(np.complex64)
    weights /= np.linalg.norm(weights)
    return weights


def radio_map_precoding(sectors: Iterable[SectorArrayConfig], config: AntennaArrayConfig):
    """Build Sionna RT's (real, imaginary) per-transmitter RET weights."""
    import mitsuba as mi

    rows = [electrical_tilt_weights(config, sector.electrical_downtilt) for sector in sectors]
    if not rows:
        return None
    matrix = np.stack(rows, axis=0)
    return (
        mi.TensorXf(np.asarray(matrix.real, dtype=np.float32)),
        mi.TensorXf(np.asarray(matrix.imag, dtype=np.float32)),
    )
