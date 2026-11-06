"""Bounded Sionna RT adapter. No shared input files or cached radio maps."""
import math
from dataclasses import replace
from types import SimpleNamespace
import numpy as np
from radio_limits import LIMITS
from radio_antenna import array_config_for_mode, create_planar_array, radio_map_precoding
from radio_scene import export_scene


def finite(value, name, low, high):
    if isinstance(value, bool) or not isinstance(value, (int,float)) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{name} must be finite in [{low}, {high}]")
    return float(value)


def configuration(document, options):
    allowed = {"heightsM", "gridResolutionM", "samplesPerTx", "maxDepth", "seed",
               "inputCoordinates", "heightField", "dbfEncoding", "includeSectorPower"}
    if set(options)-allowed:
        raise ValueError("Unsupported radio options: " + ", ".join(sorted(set(options)-allowed)))
    heights = options.get("heightsM")
    if not isinstance(heights,list) or not 1 <= len(heights) <= 5:
        raise ValueError("heightsM must contain 1 to 5 explicit heights")
    heights = [finite(h,"height",0.1,document["bounds"]["maxAltitudeM"]) for h in heights]
    if len(set(heights)) != len(heights):
        raise ValueError("Duplicate radio map height")
    grid = finite(options.get("gridResolutionM",10),"gridResolutionM",1,1000)
    cells = math.ceil(document["bounds"]["widthM"]/grid)*math.ceil(document["bounds"]["lengthM"]/grid)
    if cells*len(heights) > LIMITS["maxCells"]:
        raise ValueError(f"Radio map exceeds {LIMITS['maxCells']} total cells; increase grid resolution")
    values = {}
    for name, default, low, high in (("samplesPerTx",20000,1000,200000),("maxDepth",2,0,3),("seed",41,0,2147483647)):
        value = finite(options.get(name,default),name,low,high)
        if not value.is_integer():
            raise ValueError(f"{name} must be an integer")
        values[name] = int(value)
    sectors = []
    for station in document["baseStations"]:
        for sector in station["sectors"]:
            sectors.append({**sector,"stationId":station["id"],"position":[station["xM"],station["yM"],station["heightM"]]})
    if not 1 <= len(sectors) <= 32:
        raise ValueError("Radio solver requires 1 to 32 sectors")
    include_power = options.get("includeSectorPower", False)
    if not isinstance(include_power, bool):
        raise ValueError("includeSectorPower must be a boolean")
    if include_power and cells*len(heights)*len(sectors) > LIMITS["maxSectorValues"]:
        raise ValueError(f"Sector power exceeds {LIMITS['maxSectorValues']} values; increase grid resolution")
    values["includeSectorPower"] = include_power
    # One scene has one array and carrier. Reject unsupported mixtures instead of ignoring data.
    common = {(s["frequencyMhz"],s["bandwidthMhz"],s["pattern"],s["txPorts"]) for s in sectors}
    if len(common) != 1:
        raise ValueError("This radio adapter requires common frequency, bandwidth, pattern and txPorts")
    if sectors[0]["pattern"] not in ("OMNI","SECTOR"):
        raise ValueError("Unknown antenna pattern")
    if sectors[0]["pattern"] == "SECTOR" and sectors[0]["txPorts"] not in (1,2,4,8,16,32,64):
        raise ValueError("Directional antenna requires a supported explicit port profile")
    if sectors[0]["pattern"] == "OMNI" and any(s["azimuthDeg"] or s["mechanicalTiltDeg"] or s["electricalTiltDeg"] for s in sectors):
        raise ValueError("OMNI requires zero azimuth and tilt")
    if sectors[0]["pattern"] == "SECTOR" and sectors[0]["txPorts"] == 1 and any(s["electricalTiltDeg"] for s in sectors):
        raise ValueError("A one-element profile cannot implement electrical tilt")
    return sectors, heights, grid, values


def mechanical_target(sector):
    azimuth, tilt = map(math.radians,(sector["azimuthDeg"],sector["mechanicalTiltDeg"]))
    x,y,z = sector["position"]
    return [x+100*math.cos(tilt)*math.sin(azimuth),y+100*math.cos(tilt)*math.cos(azimuth),z-100*math.sin(tilt)]


def solve_radio_map(document, buildings, options, folder, progress=lambda p: None):
    sectors, heights, grid, settings = configuration(document,options)
    # Explicit CPU variant avoids silently selecting CUDA on hosts without a GPU.
    import mitsuba as mi
    mi.set_variant("llvm_ad_mono_polarized")
    from sionna.rt import PlanarArray, RadioMapSolver, Transmitter, load_scene
    path = export_scene(folder, buildings, document["bounds"])
    scene = load_scene(str(path), merge_shapes=False)
    scene.frequency = sectors[0]["frequencyMhz"]*1e6
    scene.bandwidth = sectors[0]["bandwidthMhz"]*1e6
    omni = sectors[0]["pattern"] == "OMNI"
    config = None if omni else replace(array_config_for_mode(f'{sectors[0]["txPorts"]}T'), element_gain_dbi=0.0)
    scene.tx_array = (PlanarArray(num_rows=1,num_cols=1,vertical_spacing=.5,horizontal_spacing=.5,pattern="iso",polarization="V")
                      if omni else create_planar_array(config))
    scene.rx_array = PlanarArray(num_rows=1,num_cols=1,vertical_spacing=.5,horizontal_spacing=.5,pattern="iso",polarization="V")
    metadata = []
    for i, sector in enumerate(sectors):
        # Unit-norm weights give N-fold broadside power gain for an N-element panel.
        # Adjust common zero-dBi element model to the declared peak panel gain;
        # physical tx power is preserved in metadata, not mislabeled as adjusted ERP.
        adjustment = sector["antennaGainDbi"] - (0 if omni else 10*math.log10(config.physical_elements))
        power = sector["txPowerDbm"] + adjustment
        scene.add(Transmitter(name=f"tx_{i}",position=sector["position"],look_at=mechanical_target(sector),power_dbm=power))
        metadata.append({"stationId":sector["stationId"],"sectorId":sector["id"],"txPowerDbm":sector["txPowerDbm"],
                         "antennaGainDbi":sector["antennaGainDbi"],"simulatorPowerDbm":power,
                         "azimuthDeg":sector["azimuthDeg"],"mechanicalTiltDeg":sector["mechanicalTiltDeg"],"electricalTiltDeg":sector["electricalTiltDeg"]})
    weights = None if omni else radio_map_precoding([SimpleNamespace(electrical_downtilt=s["electricalTiltDeg"]) for s in sectors],config)
    solver = RadioMapSolver()
    bounds = document["bounds"]
    layers = []
    for index,height in enumerate(heights):
        progress(20+int(65*index/len(heights)))
        radio = solver(scene=scene,center=[bounds["widthM"]/2,bounds["lengthM"]/2,height],orientation=[0,0,0],
                       size=[bounds["widthM"],bounds["lengthM"]],cell_size=[grid,grid],precoding_vec=weights,
                       samples_per_tx=settings["samplesPerTx"],max_depth=settings["maxDepth"],los=True,
                       specular_reflection=True,diffuse_reflection=False,refraction=True,diffraction=False,seed=settings["seed"])
        rss = np.asarray(radio.rss,dtype=float)
        sinr = np.asarray(radio.sinr,dtype=float)
        association = np.argmax(rss,axis=0)
        best = np.take_along_axis(rss,association[None,...],axis=0)[0]
        best_sinr = np.take_along_axis(sinr,association[None,...],axis=0)[0]
        valid = np.isfinite(best) & (best>0) & np.isfinite(best_sinr) & (best_sinr>0)
        centers = np.asarray(radio.cell_centers,dtype=float)
        if not np.all(np.isfinite(centers)):
            raise ValueError("Radio solver returned invalid cell coordinates")
        layers.append({"heightM":height,"shape":list(best.shape),"cellCenters":centers.reshape(-1,3).tolist(),
                       "rssDbm":[float(10*np.log10(x)+30) if ok else None for x,ok in zip(best.flat,valid.flat)],
                       "sinrDb":[float(10*np.log10(x)) if ok else None for x,ok in zip(best_sinr.flat,valid.flat)],
                       "servingSector":[int(x) if ok else None for x,ok in zip(association.flat,valid.flat)]})
        if settings["includeSectorPower"]:
            if rss.shape[0] != len(sectors) or not np.all(np.isfinite(rss)) or np.any(rss < 0):
                raise ValueError("Radio solver returned invalid per-sector power")
            # Sector-major rows share cellCenters order. Zero means no sampled
            # received power, not a measured guarantee of physical zero signal.
            layers[-1]["sectorPowerW"] = rss.reshape(len(sectors), -1).tolist()
    return {"engine":"sionna-rt-2.0.1-cpu","layers":layers,"sectors":metadata,"gridResolutionM":grid,
            "thermalNoisePowerW":float(np.asarray(scene.thermal_noise_power).reshape(-1)[0]),
            "bandwidthHz":float(sectors[0]["bandwidthMhz"]*1e6),
            "settings":settings,"antennaModel":"isotropic" if omni else config.model_name,
            "limitations":["RSS is received channel power, not standardized per-reference-element RSRP",
                           "Homogeneous carrier/bandwidth and antenna port profile only",
                           "Port-based panel aperture is an engineering approximation, not a measured antenna pattern",
                           "Flat concrete ground and concrete buildings; no terrain, foliage or material calibration",
                           "No diffuse reflection or diffraction; Monte Carlo cells without samples are null"]}
