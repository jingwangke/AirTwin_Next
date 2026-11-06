"""Explicit fixed downlink interference scenario, not a dynamic traffic model."""
import math
from radio_limits import LIMITS


def scenario_sinr(result, layer, activity):
    sectors=result.get("sectors",[])
    if not isinstance(activity,list) or not 1<=len(activity)<=32 or len(activity)!=len(sectors):
        raise ValueError("sectorActivityFactors must match source sectors order and count")
    if any(isinstance(x,bool) or not isinstance(x,(int,float)) or not math.isfinite(x) or not 0<=x<=1 for x in activity):
        raise ValueError("Sector activity factors must be finite in [0, 1]")
    noise=result.get("thermalNoisePowerW")
    if isinstance(noise,bool) or not isinstance(noise,(int,float)) or not math.isfinite(noise) or noise<=0:
        raise ValueError("Activity scenario requires source thermalNoisePowerW")
    power=layer.get("sectorPowerW")
    cells=len(layer.get("cellCenters",[]))
    if not isinstance(power,list) or len(power)!=len(activity) or cells*len(power)>LIMITS["maxSectorValues"]:
        raise ValueError("Activity scenario requires bounded source sectorPowerW")
    for row in power:
        if not isinstance(row,list) or len(row)!=cells or any(isinstance(x,bool) or not isinstance(x,(int,float)) or not math.isfinite(x) or x<0 for x in row):
            raise ValueError("Invalid source sectorPowerW matrix")
    values=[]
    for i in range(cells):
        # Fixed association to strongest received power among enabled sectors.
        enabled=[s for s,factor in enumerate(activity) if factor>0 and power[s][i]>0]
        if not enabled:
            values.append(None)
            continue
        serving=max(enabled,key=lambda s:power[s][i])
        interference=math.fsum(activity[s]*power[s][i] for s in range(len(activity)) if s!=serving)
        # Serving power is conditional on its active transmission, not scaled
        # by its duty cycle. This is NOT average throughput or availability.
        values.append(10*(math.log10(power[serving][i])-math.log10(noise+interference)))
    return values
